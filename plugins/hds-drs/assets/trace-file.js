const drsTraceFileLimit = 1024 * 1024;
const drsTraceIdPattern = /^(?:[0-9a-f]{32}|legacy-[0-9a-f]{16})$/;

function makeDrsTraceId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)),
    byte => byte.toString(16).padStart(2, '0')).join('');
}

function legacyDrsTraceId(shot) {
  const contents = JSON.stringify(drsExportData(shot));
  let high = 0x811c9dc5;
  let low = 0x9e3779b9;
  for (let i = 0; i < contents.length; i++) {
    const code = contents.charCodeAt(i);
    high = Math.imul(high ^ code, 0x01000193);
    low = Math.imul(low + code, 0x5bd1e995);
  }
  const hex = word => (word >>> 0).toString(16).padStart(8, '0');
  return `legacy-${hex(high)}${hex(low)}`;
}

function drsTraceNumber(value) {
  return Number.isFinite(value) && Math.abs(value) <= 1e6;
}

function readDrsTraceFile(text) {
  const data = JSON.parse(text);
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
  if (target !== undefined && target !== null &&
      (!drsTraceNumber(target.grams) || target.grams <= 0 ||
        !drsTraceNumber(target.min_g) || target.min_g > target.grams)) {
    throw new Error('Invalid shot target');
  }
  const shot = {
    id: data.id, phase: DrsPhase.finished, mode: data.mode === 'espresso' ? 1 : 0,
    dose_g: data.dose_g, timer_start_ms: data.timer_start_ms, first_drop_ms: data.first_drop_ms,
    precision: data.precision, partial: data.partial, result, samples,
    target_g: target === null ? null : target?.grams, target_min_g: target?.min_g,
  };
  return { shot, traceId: data.trace_id ?? legacyDrsTraceId(shot), name: data.name?.trim() ?? '' };
}

function drsTraceJson(shot, metadata) {
  return {
    ...drsExportData(shot),
    trace_id: metadata.traceId,
    ...(metadata.name ? { name: metadata.name } : {}),
    ...(shot.target_g === undefined ? {} : {
      target: shot.target_g === null ? null : { grams: shot.target_g, min_g: shot.target_min_g },
    }),
  };
}
