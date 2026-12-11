function drsFlowBounds(target, tolerance) {
  if (!Number.isFinite(target) || target <= 0 || !Number.isFinite(tolerance) || tolerance < 0) return null;
  const goal = Math.round(target * 10);
  const margin = Math.round(tolerance * 10);
  return { lower: Math.max(0, goal - margin) / 10, upper: (goal + margin) / 10 };
}

function makeDrsFlowPractice({ target, tolerance } = {}) {
  const bounds = drsFlowBounds(target, tolerance);
  let processed = [];
  let previous, segment, segmentStart, latest, gain, scoredMs, mean, dispersion, inBandMs;

  function reset() {
    previous = null;
    segment = -1;
    segmentStart = 0;
    latest = -1;
    gain = scoredMs = mean = dispersion = inBandMs = 0;
  }

  function score(sample) {
    const time = sample?.timer_elapsed_ms;
    if (!Number.isFinite(time) || time < 0 || !Number.isInteger(sample.segment) || sample.segment < 0 ||
        !Number.isFinite(sample.flow_g_s) || sample.flow_g_s < 0 || !Number.isFinite(sample.weight_g)) {
      previous = null;
      return;
    }
    if (time <= latest) return;
    latest = time;
    if (sample.segment !== segment) {
      segment = sample.segment;
      segmentStart = time;
      previous = null;
    }
    const start = previous;
    previous = sample;
    if (!start) return;
    gain += sample.weight_g - start.weight_g;

    const from = Math.max(start.timer_elapsed_ms, segmentStart + 700);
    if (time <= from) return;
    const duration = time - from;
    const endFlow = sample.flow_g_s;
    const startFlow = endFlow + (start.flow_g_s - endFlow) * (duration / (time - start.timer_elapsed_ms));
    const middle = (startFlow + endFlow) / 2;
    const delta = middle - mean;
    scoredMs += duration;
    mean += delta * (duration / scoredMs);
    dispersion += duration * ((endFlow - startFlow) ** 2 / 12 + delta * (middle - mean));
    if (bounds) {
      const lower = Math.min(startFlow, endFlow), upper = Math.max(startFlow, endFlow);
      const { lower: fromGoal, upper: toGoal } = bounds;
      const fraction = lower === upper ? Number(lower >= fromGoal && lower <= toGoal) :
        Math.max(0, Math.min(upper, toGoal) - Math.max(lower, fromGoal)) / (upper - lower);
      inBandMs += duration * fraction;
    }
  }

  reset();
  return {
    update(samples) {
      let index = processed.length;
      if (samples.length < index || (index && (samples[0] !== processed[0] || samples[index - 1] !== processed.at(-1)))) {
        reset();
        index = 0;
      }
      for (; index < samples.length; ++index) score(samples[index]);
      processed = samples;
      if (scoredMs < 3000 || gain < 3 || !Number.isFinite(dispersion)) return null;
      return {
        deviation: Math.sqrt(Math.max(0, dispersion / scoredMs)),
        seconds: scoredMs / 1000,
        inBand: bounds ? Math.min(100, 100 * (inBandMs / scoredMs)) : null,
      };
    },
  };
}
