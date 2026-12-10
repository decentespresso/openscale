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

function makeDrsDoseControl(onChange) {
  const readout = document.getElementById('dose');
  const controls = document.getElementById('drs-default-dose-controls');
  const picker = document.getElementById('drs-default-dose-select');
  const customEntry = document.getElementById('drs-default-dose-entry');
  const custom = document.getElementById('drs-default-dose-custom');
  const save = document.getElementById('drs-default-dose-save');
  const status = document.getElementById('drs-default-dose-status');
  let current = null;
  let saving = false;
  let notice = '';
  let failed = false;

  const grams = decigrams => String(decigrams / 10);
  const sameSource = (a, b) => a && b && a.scale === b.scale && a.method === b.method;
  const editedDose = () => customEntry.hidden ? Number(picker.value) :
    /^\d+(?:\.\d)?$/.test(custom.value) ? Math.round(Number(custom.value) * 10) : NaN;

  function update() {
    const dose = editedDose();
    const valid = dose === current.decigrams || (drsDoseInRange(dose) && dose % 5 === 0);
    save.hidden = !saving && dose === current.decigrams;
    save.disabled = saving || controls.inert || !valid || dose === current.decigrams || !drsDeviceCanApply();
    picker.disabled = custom.disabled = saving || controls.inert;
    if (valid) custom.removeAttribute('aria-invalid');
    else custom.setAttribute('aria-invalid', 'true');
    const text = saving ? 'Saving default dose...' : !valid ? 'Enter 1 to 100 g in 0.5 g steps.' : notice;
    if (status.textContent !== text) status.textContent = text;
    status.toggleAttribute('data-error', !saving && (!valid || failed));
  }

  function show(mode, locked) {
    const next = mode === null ? null : drsDefaultDoseState(mode);
    controls.inert = locked;
    status.hidden = controls.hidden = !next;
    readout.hidden = Boolean(next);
    if (!next) return;
    if (!sameSource(current, next)) { notice = ''; failed = false; }
    if (!sameSource(current, next) || current.decigrams !== next.decigrams) {
      const start = next.method === 'espresso' ? 140 : 100;
      const end = next.method === 'espresso' ? 220 : 300;
      const values = Array.from({ length: (end - start) / 5 + 1 }, (_, index) => start + index * 5);
      if (!values.includes(next.decigrams)) values.push(next.decigrams);
      values.sort((a, b) => a - b);
      picker.replaceChildren(...values.map(value => new Option(`${grams(value)} g`, String(value))),
        new Option('Other\u2026', 'other'));
      picker.value = String(next.decigrams);
      custom.value = grams(next.decigrams);
      customEntry.hidden = true;
      picker.classList.toggle('custom-value', false);
    }
    current = next;
    update();
  }

  function edited() {
    notice = '';
    failed = false;
    update();
  }

  picker.addEventListener('change', () => {
    if (controls.hidden || controls.inert || saving) return;
    const input = picker.value === 'other';
    customEntry.hidden = !input;
    picker.classList.toggle('custom-value', input);
    if (input) {
      custom.focus();
      custom.select();
    } else custom.value = grams(Number(picker.value));
    edited();
  });
  custom.addEventListener('input', () => { if (!controls.hidden && !controls.inert && !saving) edited(); });
  custom.addEventListener('keydown', event => {
    if (controls.hidden || controls.inert || saving) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      save.click();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      picker.value = String(current.decigrams);
      custom.value = grams(current.decigrams);
      customEntry.hidden = true;
      picker.classList.toggle('custom-value', false);
      edited();
      picker.focus();
    }
  });
  save.addEventListener('click', async () => {
    if (save.disabled || controls.hidden || saving) return;
    const requested = current;
    const dose = editedDose();
    const focused = document.activeElement;
    saving = true;
    onChange();
    try {
      await drsTransfer({ version: 2, mode: 'default_dose', method: requested.method, dose_dg: dose });
      if (sameSource(current, requested)) { notice = 'Default dose saved on the scale.'; failed = false; }
    } catch (error) {
      if (sameSource(current, requested)) { notice = error.message || 'Default dose could not be saved.'; failed = true; }
    } finally {
      saving = false;
      onChange();
      if (!controls.hidden && sameSource(current, requested) && document.activeElement === document.body &&
          (focused === save || focused === custom)) (focused === custom && !customEntry.hidden ? custom : picker).focus();
    }
  });

  return { show, saving: () => saving, confirmed: () => controls.hidden ? null : current.decigrams / 10 };
}

function makeDrsTargets(currentDose, onChange) {
  const doseControl = makeDrsDoseControl(onChange);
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
  let espressoDraft = drsDefaultEspressoTarget;
  let weightMode = null;
  let practiceReady = true;
  try { settings = drsSavedTargets(JSON.parse(window.localStorage.getItem(drsTargetsKey))); } catch {}
  const syncWeightPickers = ['ratio', 'tolerance'].map(bindWeightPicker);

  function bindWeightPicker(field) {
    const picker = byId('free-target-' + field);
    const entry = byId('weight-' + field + '-entry');
    const input = weightFields[field];
    const editing = () => !weightControls.hidden && !entry.hidden;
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
      if (weightControls.hidden) return;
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
      entry.hidden = true;
      picker.classList.toggle('custom-value', false);
      const presets = field === 'ratio' ? drsWeightRatioPresets[weightMode] : drsTolerancePresets;
      const saved = input.value;
      const values = saved && !presets.includes(Number(saved))
        ? [...presets, Number(saved)].sort((a, b) => a - b) : presets;
      picker.replaceChildren();
      if (!saved) picker.append(new Option('Saved band', ''));
      for (const value of values) {
        picker.append(new Option(field === 'ratio' ? '1:' + value : '\u00b1' + value + ' g', String(value)));
      }
      picker.append(new Option('Other\u2026', 'other'));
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
    return weightMode === 1 ? settings.espresso ?? espressoDraft : settings.pour;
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
    const defaultDose = doseControl.confirmed();
    const dose = hasDose ? liveDose : defaultDose ?? (espresso ? 18 : 16);
    const context = hasDose ? '' : defaultDose === null ? 'Example: ' : 'Default: ';
    const weight = drsWeightTarget(target, dose);
    const preview = !target.enabled ? '' : weight
      ? `${context}${weight.target_g} g target \u00b7 ${weight.target_min_g}\u2013${weight.target_max_g} g at ${dose} g dose`
      : drsWeightTargetValid(target) ? `No weight target at ${dose} g dose` : '';
    if (weightPreview.textContent !== preview) weightPreview.textContent = preview;
  }

  function syncWeightFields() {
    const weight = configuredWeight();
    setFields(weightFields, { ...weight, tolerance: weight.below === weight.above ? weight.below : '' });
    for (const sync of syncWeightPickers) sync();
    updateWeightStatus('');
  }

  function showWeight(mode, modern = false, locked = false) {
    doseControl.show(modern ? mode : null, locked);
    const visible = mode === 0 || mode === 1;
    weightControls.hidden = !visible;
    weightControls.inert = locked;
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
      if (commit) {
        if (mode === 'espresso' && !settings.espresso && !weight.enabled) espressoDraft = weight;
        else if (Object.keys(weight).some(field => weight[field] !== settings[mode]?.[field])) {
          storeTargets(drsCheckedTargets({ ...settings, [mode]: weight }));
        }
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
      espressoDraft = drsDefaultEspressoTarget;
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
      practice[field].append(new Option(`${field === 'tolerance' ? '\u00b1' : ''}${value} g/s`, String(value)));
    }
  }
  setFields(practice, settings.flow);
  updatePracticeStatus(settings.flow);

  return {
    settings: () => settings,
    doseSaving: doseControl.saving,
    practiceReady: () => practiceReady,
    showWeight,
    weightReady: () => weightControls.hidden || !weightStatus.textContent,
  };
}
