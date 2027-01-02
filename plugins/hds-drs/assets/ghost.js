function drsGhostName(name) {
  return String(name ?? '').normalize('NFKD').replace(/\p{M}/gu, '')
    .replace(/[^\x20-\x7e]/g, '').trim().slice(0, 16).trimEnd() || 'Reference';
}

function drsReferenceTitle(entry) {
  return entry.name || `Pour over | ${entry.weight.toFixed(entry.precision)} g`;
}

function drsSamplesContinuous(left, right) {
  const gap = right.timer_elapsed_ms - left.timer_elapsed_ms;
  return left.segment === right.segment && gap > 0 && gap <= 1500;
}

function drsReferenceWeight(samples, time) {
  if (!Number.isFinite(time)) return null;
  let low = 0;
  let high = samples.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (samples[middle].timer_elapsed_ms < time) low = middle + 1;
    else high = middle;
  }
  const right = samples[low];
  if (right?.timer_elapsed_ms === time) return right.weight_g;
  const left = samples[low - 1];
  if (!left || !right || !drsSamplesContinuous(left, right)) return null;
  const fraction = (time - left.timer_elapsed_ms) / (right.timer_elapsed_ms - left.timer_elapsed_ms);
  return left.weight_g + (right.weight_g - left.weight_g) * fraction;
}

function drsGhostPacket(shot, name) {
  if (shot?.mode !== 0 || !shot.result || shot.partial || !Number.isInteger(shot.timer_start_ms)) return null;
  const samples = shot.samples;
  if (samples.length < 2) return null;
  if (samples.some((point, index) => {
    return !Number.isInteger(point.timer_elapsed_ms) || point.timer_elapsed_ms < 0 ||
      !Number.isFinite(point.weight_g) || point.weight_g < -5 || point.weight_g > 3000 ||
      (index > 0 && !drsSamplesContinuous(samples[index - 1], point));
  })) return null;
  const start_s = Math.ceil(samples[0].timer_elapsed_ms / 1000);
  const endMs = samples.at(-1).timer_elapsed_ms;
  const end = Math.floor(endMs / 1000);
  if (!Number.isInteger(start_s) || start_s < 0 || endMs > 600000 || !(end > start_s)) return null;
  const weights_dg = Array.from({ length: end - start_s + 1 }, (_, index) =>
    Math.round(10 * drsReferenceWeight(samples, 1000 * (index + start_s))));
  return { version: 2, mode: 'ghost', ghost: { name: drsGhostName(name), start_s, weights_dg } };
}
