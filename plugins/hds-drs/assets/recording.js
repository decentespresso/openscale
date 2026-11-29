const DrsPhase = Object.freeze({ idle: 0, waiting: 1, brewing: 2, finished: 3 });
const maxDrsSamples = 4096;

function drsUint32(value) {
  return Number.isInteger(value) && value >= 0 && value <= 0xffffffff;
}

function drsElapsed(now, start) {
  return (now - start) >>> 0;
}

function drsTimerElapsed(timestamp, timing) {
  if (!drsUint32(timing.timer_start_ms)) return null;
  const elapsed = drsElapsed(timestamp, timing.origin_ms);
  return elapsed < 0x80000000 && elapsed >= timing.timer_start_ms ? elapsed - timing.timer_start_ms : null;
}

function readDrsPosition(id, phase) {
  return drsUint32(id) && Number.isInteger(phase) && phase >= DrsPhase.idle && phase <= DrsPhase.finished &&
    (id === 0) === (phase === DrsPhase.idle) ? { id, phase } : null;
}

function sameDrsPosition(left, right) {
  return left?.id === right.id && left.phase === right.phase;
}

function readDrsShot(raw) {
  const position = readDrsPosition(raw?.id, raw?.phase);
  if (!position || position.phase === DrsPhase.idle) return position;
  const { mode, dose_g, origin_ms, timer_start_ms, first_drop_ms, target_g, target_min_g, result } = raw;
  if ((mode !== 0 && mode !== 1) || !Number.isFinite(dose_g) || !drsUint32(origin_ms) ||
      (timer_start_ms !== null && !drsUint32(timer_start_ms)) ||
      (first_drop_ms !== null && !drsUint32(first_drop_ms))) return null;
  const precision = raw.precision === 2 ? 2 : 1;
  const hasTarget = mode === 1 && Number.isFinite(target_g) && target_g > 0 &&
    Number.isFinite(target_min_g) && target_min_g <= target_g;
  const targetOff = mode === 1 && target_g === null && target_min_g === null;
  const metadata = { ...position, mode, dose_g, origin_ms, timer_start_ms, first_drop_ms, precision,
    target_g: hasTarget ? target_g : targetOff ? null : undefined,
    target_min_g: hasTarget ? target_min_g : undefined };
  if (position.phase !== DrsPhase.finished) return { ...metadata, result: null };
  const fields = ['weight_g', 'timer_seconds', 'ratio', 'average_flow_g_s', 'peak_flow_g_s'];
  if (!fields.every(key => Number.isFinite(result?.[key])) || !drsUint32(result.timer_seconds)) return null;
  return { ...metadata, result: Object.fromEntries(fields.map(key => [key, result[key]])) };
}

function drsCapture(position, partial) {
  return { ...position, samples: [], partial, gap: false };
}

function attachDrsMetadata(capture, meta, interval) {
  const samples = capture.samples.flatMap(sample => {
    const timer_elapsed_ms = drsTimerElapsed(sample.timestamp, meta);
    return timer_elapsed_ms === null ? [] : [{ ...sample, timer_elapsed_ms }];
  });
  const partial = capture.partial || (samples[0]?.timer_elapsed_ms ?? 0) > interval * 3;
  return { ...capture, ...meta, samples, partial };
}

function appendDrsSample(capture, drs, interval) {
  const timestamp = drs.sample_ms;
  if (!drsUint32(timestamp) || !Number.isFinite(drs.weight) || !Number.isFinite(drs.flow)) return capture;
  const prev = capture.samples.at(-1);
  const delta = prev ? drsElapsed(timestamp, prev.timestamp) : 0;
  if (prev && (!delta || delta >= 0x80000000)) return capture;
  const timer_elapsed_ms = drsTimerElapsed(timestamp, capture);
  if (drsUint32(capture.timer_start_ms) && timer_elapsed_ms === null) return capture;
  if (capture.samples.length === maxDrsSamples) return capture.partial ? capture : { ...capture, partial: true };
  const gap = capture.gap || delta > interval * 3;
  const segment = prev ? prev.segment + Number(gap) : 0;
  const sample = { timestamp, timer_elapsed_ms, weight_g: drs.weight, flow_g_s: drs.flow, segment };
  const partial = capture.partial || gap || (!prev && (timer_elapsed_ms ?? 0) > interval * 3);
  return { ...capture, samples: [...capture.samples, sample], gap: false, partial };
}

function makeDrsRecorder() {
  let position = null;
  let active = null;
  let held = null;
  let completed = null;
  let interval = 500;
  let primed = false;
  let timerRunning = false;
  let requestedAt = null;

  function arrive({ id, phase }) {
    const next = { id, phase };
    if (next.phase === DrsPhase.idle) primed = true;
    if (position?.id !== next.id) timerRunning = false;
    if (active?.id !== next.id) active = null;
    if (held?.id !== next.id) held = null;
    if (next.phase === DrsPhase.waiting || next.phase === DrsPhase.brewing) {
      active = active ? { ...active, ...next } : drsCapture(next, !primed);
    } else if (active) {
      active = { ...active, ...next };
    }
    position = next;
  }

  return {
    weight(drs, now) {
      const next = readDrsPosition(drs.shot_id, drs.phase);
      if (!next || (position?.id === next.id && position.phase > next.phase)) return false;
      const changed = !sameDrsPosition(position, next);
      if (changed) arrive(next);
      const capturing = active && next.phase !== DrsPhase.finished;
      const started = capturing && drs.trun === 1;
      const needsTimer = started && !timerRunning && !drsUint32(active.timer_start_ms);
      if (started) {
        timerRunning = true;
        active = appendDrsSample(active, drs, interval);
      } else if (capturing && next.phase === DrsPhase.waiting && !timerRunning && !active.samples.length) {
        primed = true;
        if (active.partial) active = { ...active, partial: false };
      }
      if (changed || needsTimer) {
        requestedAt = drsUint32(now) ? now : null;
        return true;
      }
      if (requestedAt === null || !drsUint32(now)) return false;
      const elapsed = drsElapsed(now, requestedAt);
      if (elapsed < Math.max(750, interval * 2) || elapsed >= 0x80000000) return false;
      requestedAt = null;
      return true;
    },
    status(raw, cadence) {
      const meta = readDrsShot(raw);
      if (!meta || (position && (position.id !== meta.id || position.phase > meta.phase))) return;
      if (timerRunning && position?.id === meta.id &&
          meta.phase === DrsPhase.waiting && meta.timer_start_ms === null) return;
      requestedAt = null;
      if ([100, 200, 500].includes(cadence)) interval = cadence;
      if (!sameDrsPosition(position, meta)) arrive(meta);
      if (active?.id === meta.id) {
        const prior = active.origin_ms !== undefined && active.origin_ms !== meta.origin_ms;
        if (meta.timer_start_ms === null && meta.phase === DrsPhase.waiting) {
          primed = true;
          active = attachDrsMetadata({ ...active, partial: false, gap: false }, meta, interval);
        } else {
          timerRunning = drsUint32(meta.timer_start_ms);
          active = attachDrsMetadata(prior ? drsCapture(meta, true) : active, meta, interval);
        }
      }
      if (meta.phase !== DrsPhase.finished) return;
      held = { ...meta, samples: [] };
      if (active?.samples.length) completed = active;
      if (completed?.id === meta.id && completed.origin_ms === meta.origin_ms) held = completed;
      active = null;
    },
    disconnect() {
      position = null;
      primed = false;
      requestedAt = null;
      if (active && (timerRunning || drsUint32(active.timer_start_ms))) {
        active = { ...active, gap: true, partial: true };
      }
      timerRunning = false;
    },
    disable() {
      position = null;
      active = null;
      held = null;
      primed = false;
      timerRunning = false;
      requestedAt = null;
    },
    visible() {
      return active ?? held ?? completed;
    },
  };
}

function drsExportData(shot) {
  return {
    format: 'openscale.drs-shot/v2',
    id: shot.id,
    mode: shot.mode === 1 ? 'espresso' : 'pour_over',
    dose_g: shot.dose_g,
    timer_start_ms: shot.timer_start_ms,
    first_drop_ms: shot.first_drop_ms,
    precision: shot.precision,
    partial: shot.partial,
    result: shot.result,
    samples: shot.samples.map(({ timer_elapsed_ms, weight_g, flow_g_s, segment }) => ({
      timer_elapsed_ms, weight_g, flow_g_s, segment,
    })),
  };
}

function drsExportCsv(data) {
  const fields = ['id', 'mode', 'dose_g', 'timer_start_ms', 'first_drop_ms', 'precision', 'partial'];
  const result = ['weight_g', 'timer_seconds', 'ratio', 'average_flow_g_s', 'peak_flow_g_s'];
  const columns = ['timer_elapsed_ms', 'weight_g', 'flow_g_s', 'segment'];
  const header = [...fields, ...result.map(key => `final_${key}`), ...columns].join(',');
  const meta = [...fields.map(key => data[key]), ...result.map(key => data.result[key])];
  return [header, ...data.samples.map(sample => [...meta, ...columns.map(key => sample[key])].join(',')), '']
    .join('\r\n');
}
