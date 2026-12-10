const drsTargetsKey = 'openscale.drs-targets/v1';
const drsMaxTargetDg = 15000;
const drsPracticeRanges = { target: [2, 20], tolerance: [1, 10] };
const drsPourPresets = {
  ratio: Array.from({ length: 25 }, (_, i) => 10 + i / 2),
  tolerance: [0, 0.5, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 7, 8, 9, 10],
};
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

function drsSelectOption(value, label) {
  const option = document.createElement('option');
  option.value = String(value);
  option.textContent = label;
  return option;
}

function makeDrsTargets(currentDose, onChange) {
  const byId = id => document.getElementById(id);
  const weightControls = byId('weight-target-controls');
  const weightStatus = byId('drs-targets-status');
  const weightName = byId('weight-target-name');
  const weightPreview = byId('pour-target-preview');
  const legacyTolerance = byId('legacy-target-tolerance');
  const espressoSource = byId('espresso-target-source');
  const followScale = byId('follow-espresso-target');
  const practiceControls = byId('practice-target-controls');
  const practiceStatus = byId('practice-target-status');
  const practice = {
    enabled: byId('practice-target-enabled'), target: byId('practice-target-value'),
    tolerance: byId('practice-target-tolerance'),
  };
  const weightFields = {
    enabled: byId('pour-target-enabled'), ratio: byId('pour-target-ratio'),
    tolerance: byId('pour-target-tolerance'),
  };
  let settings = drsDefaultTargets;
  let weightMode = null;
  let practiceReady = true;
  try { settings = drsSavedTargets(JSON.parse(window.localStorage.getItem(drsTargetsKey))); } catch {}
  const syncPourPickers = Object.entries(drsPourPresets).map(bindPourPicker);

  function bindPourPicker([field, presets]) {
    const picker = byId('free-target-' + field);
    const entry = byId('weight-' + field + '-entry');
    const caption = byId('weight-' + field + '-label');
    const input = weightFields[field];
    const editing = () => weightMode === 0 && !weightControls.hidden && !entry.hidden;
    input.addEventListener('blur', () => {
      if (editing() && !weightStatus.textContent) syncWeightFields();
    });
    input.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || !editing()) return;
      event.preventDefault();
      updateWeight(true);
      if (!weightStatus.textContent) picker.focus();
    });
    picker.addEventListener('change', () => {
      if (weightControls.hidden || weightMode !== 0) return;
      const custom = picker.value === 'other';
      entry.hidden = !custom;
      picker.classList.toggle('custom-value', custom);
      if (custom) {
        input.focus();
        input.select();
      } else {
        input.value = picker.value;
        updateWeight(true);
        if (!weightStatus.textContent) syncWeightFields();
      }
    });
    return () => {
      const pour = weightMode === 0;
      picker.hidden = !pour;
      entry.hidden = pour;
      caption.htmlFor = pour ? picker.id : input.id;
      picker.classList.toggle('custom-value', false);
      if (!pour) return;
      const saved = input.value;
      const values = saved && !presets.includes(Number(saved))
        ? [...presets, Number(saved)].sort((a, b) => a - b) : presets;
      picker.replaceChildren();
      if (!saved) picker.append(drsSelectOption('', 'Saved band'));
      for (const value of values) {
        picker.append(drsSelectOption(value, field === 'ratio' ? '1:' + value : '\u00b1' + value + ' g'));
      }
      picker.append(drsSelectOption('other', 'Other\u2026'));
      picker.value = saved;
    };
  }

  function readFields(inputs) {
    return Object.fromEntries(Object.entries(inputs).map(([field, input]) => [field, field === 'enabled' ? input.checked :
      /^(?:\d+(?:\.\d)?|\.\d)$/.test(input.value) ? Number(input.value) : NaN]));
  }

  function setFields(inputs, values) {
    for (const [field, input] of Object.entries(inputs)) {
      if (field === 'enabled') input.checked = values[field];
      else input.value = String(values[field]);
    }
  }

  function configuredWeight() {
    return weightMode === 1 ? settings.espresso ?? drsDefaultEspressoTarget : settings.pour;
  }

  function readWeight() {
    const { enabled, ratio, tolerance } = readFields(weightFields);
    const { below, above } = configuredWeight();
    const preserveLegacy = below !== above && weightFields.tolerance.value === '' && !weightFields.tolerance.validity?.badInput;
    return preserveLegacy ? { enabled, ratio, below, above } : { enabled, ratio, below: tolerance, above: tolerance };
  }

  function storeTargets(next) {
    try { window.localStorage.setItem(drsTargetsKey, JSON.stringify(next)); } catch {
      throw new Error('Could not save targets in this browser.');
    }
    settings = next;
  }

  function updatePracticeStatus(flow, message = '') {
    practiceReady = !message;
    practiceStatus.textContent = message;
    for (const field of Object.keys(drsPracticeRanges)) {
      const input = practice[field];
      if (drsPracticeValueValid(field, flow[field])) input.removeAttribute('aria-invalid');
      else input.setAttribute('aria-invalid', 'true');
    }
  }

  function updateWeightPreview() {
    const target = readWeight();
    const espresso = weightMode === 1;
    const inherited = espresso && !settings.espresso;
    followScale.hidden = !espresso || inherited;
    espressoSource.hidden = !inherited;
    legacyTolerance.hidden = !drsWeightTargetValid(target) || target.below === target.above;
    const legacy = legacyTolerance.hidden ? '' : `Saved tolerance: \u2212${target.below}/+${target.above} g`;
    if (legacyTolerance.textContent !== legacy) legacyTolerance.textContent = legacy;
    const liveDose = currentDose(weightMode);
    const hasDose = Number.isFinite(liveDose) && liveDose > 0;
    const dose = hasDose ? liveDose : espresso ? 18 : 16;
    const weight = drsWeightTarget(target, dose);
    const preview = !target.enabled ? '' : weight
      ? `${hasDose ? '' : 'Example: '}${weight.target_g} g target \u00b7 ${weight.target_min_g}\u2013${weight.target_max_g} g at ${dose} g dose`
      : drsWeightTargetValid(target) ? `No weight target at ${dose} g dose` : '';
    if (weightPreview.textContent !== preview) weightPreview.textContent = preview;
  }

  function syncWeightFields() {
    const weight = configuredWeight();
    setFields(weightFields, { ...weight, tolerance: weight.below === weight.above ? weight.below : '' });
    for (const sync of syncPourPickers) sync();
    updateWeightStatus('');
  }

  function showWeight(mode) {
    const visible = mode === 0 || mode === 1;
    weightControls.hidden = !visible;
    if (!visible) return;
    if (mode !== weightMode) {
      weightMode = mode;
      weightName.textContent = mode === 1 ? 'Espresso yield' : 'Water added';
      syncWeightFields();
    }
    updateWeightPreview();
  }

  function updateWeightStatus(message) {
    if (weightStatus.textContent !== message) weightStatus.textContent = message;
    const { ratio, below, above } = readWeight();
    for (const [input, valid] of [[weightFields.ratio, drsTargetNumber(ratio, 0.1, 50)],
      [weightFields.tolerance, drsTargetNumber(below, 0, 100) && drsTargetNumber(above, 0, 100)]]) {
      if (valid) input.removeAttribute('aria-invalid');
      else input.setAttribute('aria-invalid', 'true');
    }
  }

  function updateWeight(commit, switchChanged = false) {
    if (weightControls.hidden) return;
    const mode = weightMode === 1 ? 'espresso' : 'pour';
    const draft = readWeight();
    let message = '';
    try {
      const restore = switchChanged && !draft.enabled && !drsWeightTargetValid(draft);
      const weight = drsCheckedWeightTarget(restore ? { ...configuredWeight(), enabled: false } : draft);
      if (commit && (mode === 'pour' || settings.espresso || weight.enabled) &&
          Object.keys(weight).some(field => weight[field] !== settings[mode]?.[field])) {
        storeTargets(drsCheckedTargets({ ...settings, [mode]: weight }));
      }
      if (restore) syncWeightFields();
    } catch (error) { message = error.message; }
    updateWeightStatus(message);
    onChange?.();
  }

  espressoSource.textContent = 'Following scale target';
  for (const input of [weightFields.ratio, weightFields.tolerance]) {
    input.addEventListener('input', () => updateWeight(false));
    input.addEventListener('change', () => updateWeight(true));
  }
  weightFields.enabled.addEventListener('change', () => updateWeight(true, true));
  followScale.addEventListener('click', () => {
    if (weightControls.hidden || weightMode !== 1 || !settings.espresso) return;
    try {
      storeTargets(drsCheckedTargets({ ...settings, espresso: null }));
      syncWeightFields();
      weightFields.enabled.focus();
    } catch (error) { updateWeightStatus(error.message); }
    onChange?.();
  });

  practiceControls.addEventListener('input', () => {
    const flow = readFields(practice);
    let message = '';
    try {
      const current = settings.flow;
      const next = drsCheckedTargets({ ...settings, flow });
      if (current.enabled !== flow.enabled || current.target !== flow.target || current.tolerance !== flow.tolerance) {
        storeTargets(next);
      }
    } catch (error) { message = error.message; }
    updatePracticeStatus(flow, message);
    onChange?.();
  });
  for (const [field, [min, max]] of Object.entries(drsPracticeRanges)) {
    for (let value = min; value <= max; ++value) {
      practice[field].append(drsSelectOption(value, `${field === 'tolerance' ? '\u00b1' : ''}${value} g/s`));
    }
  }
  setFields(practice, settings.flow);
  updatePracticeStatus(settings.flow);

  return {
    settings: () => settings,
    practiceReady: () => practiceReady,
    showWeight,
    weightReady: () => weightControls.hidden || !weightStatus.textContent,
  };
}
