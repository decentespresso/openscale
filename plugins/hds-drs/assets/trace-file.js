const drsTraceFileLimit = 2 * 1024 * 1024;
const drsTraceIdPattern = /^(?:[0-9a-f]{32}|legacy-[0-9a-f]{16})$/;
const drsCsvFields = ['id', 'mode', 'dose_g', 'timer_start_ms', 'first_drop_ms', 'precision', 'partial'];
const drsCsvResultFields = ['weight_g', 'timer_seconds', 'ratio', 'average_flow_g_s', 'peak_flow_g_s'];
const drsCsvSampleFields = ['timer_elapsed_ms', 'weight_g', 'flow_g_s', 'segment'];
const drsCsvHeader = [...drsCsvFields, ...drsCsvResultFields.map(key => `final_${key}`), ...drsCsvSampleFields].join(',');

function drsTraceHex(word) {
  return (word >>> 0).toString(16).padStart(8, '0');
}

function drsTraceHash(data) {
  const contents = JSON.stringify(data);
  let high = 0x811c9dc5;
  let low = 0x9e3779b9;
  for (let i = 0; i < contents.length; i++) {
    const code = contents.charCodeAt(i);
    high = Math.imul(high ^ code, 0x01000193);
    low = Math.imul(low + code, 0x5bd1e995);
  }
  return drsTraceHex(high) + drsTraceHex(low);
}

function makeDrsTraceId(shot) {
  const hash = drsTraceHash({ ...drsExportData(shot), target_g: shot.target_g, target_min_g: shot.target_min_g });
  return drsTraceHex(shot.id) + drsTraceHex(shot.origin_ms) + hash;
}

function drsTraceNumber(value) {
  return Number.isFinite(value) && Math.abs(value) <= 1e6;
}

function drsCsvNumber(value) {
  return /^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(value) ? Number(value) : NaN;
}

function drsCsvMetadata(value, field) {
  if (field === 'mode') return value;
  if (field === 'partial') return value === 'true' ? true : value === 'false' ? false : undefined;
  if (field === 'first_drop_ms' && value === '') return null;
  return drsCsvNumber(value);
}

function readDrsCsvFields(fields, row, offset, decode = drsCsvNumber) {
  return Object.fromEntries(fields.map((field, index) => [field, decode(row[offset + index], field)]));
}

function readDrsTraceCsv(text) {
  const [header, ...lines] = text.split(/\r?\n/, maxDrsSamples + 2);
  const hasTraceId = header === `${drsCsvHeader},trace_id`;
  if ((!hasTraceId && header !== drsCsvHeader) || !lines.length || lines.length > maxDrsSamples) {
    throw new Error('Invalid shot CSV');
  }
  const sampleOffset = drsCsvFields.length + drsCsvResultFields.length;
  const width = sampleOffset + drsCsvSampleFields.length + Number(hasTraceId);
  const first = lines[0].split(',', width + 1);
  const traceId = hasTraceId ? first.at(-1) : undefined;
  const metadata = first.slice(0, sampleOffset).join(',');
  const samples = lines.map(line => {
    const row = line.split(',', width + 1);
    if (row.length !== width || row.slice(0, sampleOffset).join(',') !== metadata ||
        (hasTraceId && row.at(-1) !== traceId)) throw new Error('Inconsistent shot CSV');
    return readDrsCsvFields(drsCsvSampleFields, row, sampleOffset);
  });
  return {
    format: 'openscale.drs-shot/v2',
    ...readDrsCsvFields(drsCsvFields, first, 0, drsCsvMetadata),
    result: readDrsCsvFields(drsCsvResultFields, first, drsCsvFields.length),
    samples,
    trace_id: traceId,
  };
}

function readDrsTraceFile(text) {
  const contents = text.trim();
  const data = contents.startsWith('{') ? JSON.parse(contents) : readDrsTraceCsv(contents);
  if (data?.format !== 'openscale.drs-shot/v2' || !drsUint32(data.id) || !data.id ||
      !['espresso', 'pour_over'].includes(data.mode) || !drsTraceNumber(data.dose_g) ||
      ![1, 2].includes(data.precision) || typeof data.partial !== 'boolean' ||
      !drsUint32(data.timer_start_ms) ||
      (data.first_drop_ms !== null && !drsUint32(data.first_drop_ms)) ||
      !Array.isArray(data.samples) || !data.samples.length || data.samples.length > maxDrsSamples ||
      (data.trace_id !== undefined &&
        (typeof data.trace_id !== 'string' || !drsTraceIdPattern.test(data.trace_id))) ||
      (data.name !== undefined && (typeof data.name !== 'string' || data.name.length > 60))) {
    throw new Error('Invalid shot trace');
  }
  const values = ['weight_g', 'ratio', 'average_flow_g_s', 'peak_flow_g_s'];
  if (!values.every(key => drsTraceNumber(data.result?.[key])) || !drsUint32(data.result?.timer_seconds)) {
    throw new Error('Invalid shot result');
  }
  const result = Object.fromEntries([...values, 'timer_seconds'].map(key => [key, data.result[key]]));
  const samples = data.samples.map((sample, index) => {
    const { timer_elapsed_ms, weight_g, flow_g_s, segment } = sample ?? {};
    if (!drsUint32(timer_elapsed_ms) || !drsTraceNumber(weight_g) || !drsTraceNumber(flow_g_s) ||
        !drsUint32(segment) || (index > 0 && (timer_elapsed_ms <= data.samples[index - 1].timer_elapsed_ms ||
          segment < data.samples[index - 1].segment))) throw new Error('Invalid shot samples');
    return { timer_elapsed_ms, weight_g, flow_g_s, segment };
  });
  const target = data.target;
  if (data.recipe !== undefined && data.mode !== 'pour_over') throw new Error('Invalid shot recipe');
  if (target !== undefined && target !== null &&
      (!drsTraceNumber(target.grams) || target.grams <= 0 ||
        !drsTraceNumber(target.min_g) || target.min_g > target.grams)) {
    throw new Error('Invalid shot target');
  }
  const shot = {
    id: data.id, phase: DrsPhase.finished, mode: data.mode === 'espresso' ? 1 : 0,
    dose_g: data.dose_g, timer_start_ms: data.timer_start_ms, first_drop_ms: data.first_drop_ms,
    precision: data.precision, partial: data.partial, result, samples,
    ...(data.recipe === undefined ? {} : { recipe: drsRecipeForScale(data.recipe) }),
    target_g: target === null ? null : target?.grams, target_min_g: target?.min_g,
  };
  return { shot, traceId: data.trace_id ?? `legacy-${drsTraceHash(drsExportData(shot))}`, name: data.name?.trim() ?? '' };
}

function drsTraceJson(shot, metadata) {
  return {
    ...drsExportData(shot),
    trace_id: metadata.traceId,
    ...(shot.mode === 0 && shot.recipe ? { recipe: drsRecipeForScale(shot.recipe) } : {}),
    ...(metadata.name ? { name: metadata.name } : {}),
    ...(shot.target_g === undefined ? {} : {
      target: shot.target_g === null ? null : { grams: shot.target_g, min_g: shot.target_min_g },
    }),
  };
}

function drsExportCsv(data) {
  const traceId = data.trace_id;
  const hasTraceId = traceId !== undefined;
  if (hasTraceId && (typeof traceId !== 'string' || !drsTraceIdPattern.test(traceId))) {
    throw new Error('Invalid shot trace ID');
  }
  const header = hasTraceId ? `${drsCsvHeader},trace_id` : drsCsvHeader;
  const trailer = hasTraceId ? [traceId] : [];
  const meta = [...drsCsvFields.map(key => data[key]), ...drsCsvResultFields.map(key => data.result[key])];
  return [header, ...data.samples.map(sample => [...meta, ...drsCsvSampleFields.map(key => sample[key]), ...trailer].join(',')), '']
    .join('\r\n');
}
