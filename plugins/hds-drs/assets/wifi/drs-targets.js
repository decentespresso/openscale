const drsTargetsKey = 'openscale.drs-targets/v1';
const drsMaxTargetDg = 15000;
const drsPracticeRanges = { target: [2, 20], tolerance: [1, 10] };
const drsWeightRatioPresets = [
  Array.from({ length: 25 }, (_, i) => 10 + i / 2),
  Array.from({ length: 31 }, (_, i) => (10 + i) / 10),
];
const drsTolerancePresets = [0, 0.5, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 7, 8, 9, 10];
const drsDefaultEspressoTarget = drsCheckedWeightTarget({ enabled: false, ratio: 2, below: 2, above: 2 });
const drsDefaultTargets = drsCheckedTargets({
  pour: { enabled: false, ratio: 15, below: 2, above: 2 },
  flow: { enabled: false, target: 5, tolerance: 1 },
});

function drsTargetNumber(value, min, max) {
  return Number.isFinite(value) && value >= min && value <= max && Number.isInteger(value * 10);
}

function drsWeightTargetValid(target) {
  return drsTargetNumber(target.ratio, 0.1, 50) && drsTargetNumber(target.below, 0, 100) &&
    drsTargetNumber(target.above, 0, 100);
}

function drsPracticeValueValid(field, value) {
  const [min, max] = drsPracticeRanges[field];
  return Number.isInteger(value) && value >= min && value <= max;
}

function drsCheckedWeightTarget(target) {
  if (typeof target?.enabled !== 'boolean' || !drsWeightTargetValid(target)) {
    throw new Error('Enter a ratio from 0.1 to 50 and a tolerance from 0 to 100 g.');
  }
  const { enabled, ratio, below, above } = target;
  return Object.freeze({ enabled, ratio, below, above });
}

function drsCheckedTargets(value) {
  const { pour, espresso, flow } = value ?? {};
  const checkedPour = drsCheckedWeightTarget(pour);
  const checkedEspresso = espresso == null ? null : drsCheckedWeightTarget(espresso);
  if (typeof flow?.enabled !== 'boolean' || !drsPracticeValueValid('target', flow.target) ||
      !drsPracticeValueValid('tolerance', flow.tolerance)) {
    throw new Error('Choose a flow target from 2 to 20 and tolerance from 1 to 10 g/s.');
  }
  return Object.freeze({
    pour: checkedPour,
    espresso: checkedEspresso,
    flow: Object.freeze({ enabled: flow.enabled, target: flow.target, tolerance: flow.tolerance }),
  });
}

function drsSavedTargets(value) {
  const normalize = field => {
    const [min, max] = drsPracticeRanges[field];
    const saved = value?.flow?.[field];
    return Number.isFinite(saved) ? Math.min(max, Math.max(min, Math.round(saved))) : drsDefaultTargets.flow[field];
  };
  return drsCheckedTargets({ ...value, flow: {
    enabled: value?.flow?.enabled === true, target: normalize('target'), tolerance: normalize('tolerance'),
  } });
}

function drsWeightTarget(settings, dose) {
  if (settings?.enabled !== true || !drsWeightTargetValid(settings) || !Number.isFinite(dose)) return null;
  const raw = dose * settings.ratio * 10;
  const target = Math.round(raw);
  if (target <= 0 || raw > drsMaxTargetDg) return null;
  return {
    target_g: target / 10,
    target_min_g: Math.max(0, target - settings.below * 10) / 10,
    target_max_g: Math.min(drsMaxTargetDg, target + settings.above * 10) / 10,
  };
}
