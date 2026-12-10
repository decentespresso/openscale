const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

const readAsset = name => readFileSync(join(__dirname, 'assets', name), 'utf8');
const assets = ['recording.js', 'drs-targets.js', 'brew-tools.js'].map(readAsset);
const { DrsPhase, drsCaptureKey, drsDefaultTargets, drsCheckedTargets, makeDrsBrewTools } = runInNewContext(
  [...assets, '({ DrsPhase, drsCaptureKey, drsDefaultTargets, drsCheckedTargets, makeDrsBrewTools })'].join('\n'));

const oldSettings = drsCheckedTargets({ pour: { enabled: true, ratio: 16, below: 2, above: 3 }, flow: drsDefaultTargets.flow });
assert.equal(oldSettings.espresso, null);
assert.equal(oldSettings.pour.ratio, 16);
let settings = oldSettings;
let position;
let shot;
const recorder = { position: () => position, visible: () => shot };
const tools = makeDrsBrewTools(recorder, () => settings, () => {});

function receive(phase, startPhase, capture, dose = 18) {
  position = { phase, id: phase === DrsPhase.idle ? 0 : 1 };
  shot = capture ? { [drsCaptureKey]: capture, dose_g: dose, target_g: 36, target_min_g: 34 } : null;
  tools.observe({ enabled: true, mode: 1, startPhase, timerRunning: phase === DrsPhase.brewing });
}

const espresso = { enabled: true, ratio: 2.5, below: 3, above: 1 };
const first = Symbol();
receive(DrsPhase.idle, 'idle');
receive(DrsPhase.waiting, 'awaiting_drop', first);
assert.equal(tools.targetFor(shot), null);
settings = drsCheckedTargets({ ...settings, espresso });
receive(DrsPhase.brewing, 'idle', first);
assert.equal(tools.targetFor(shot), null);

const second = Symbol();
receive(DrsPhase.idle, 'taring');
settings = drsCheckedTargets({ ...settings, espresso: { ...espresso, ratio: 3 } });
receive(DrsPhase.waiting, 'awaiting_drop', second, NaN);
assert.equal(tools.targetFor(shot), undefined);
receive(DrsPhase.brewing, 'idle', second);
assert.deepEqual(structuredClone(tools.targetFor(shot)), { target_g: 45, target_min_g: 42, target_max_g: 46 });
receive(DrsPhase.finished, 'idle', second);
assert.equal(tools.targetFor(shot).target_g, 45);
assert.equal(shot.target_g, 36);

settings = drsCheckedTargets({ ...settings, espresso: { ...espresso, enabled: false } });
const third = Symbol();
receive(DrsPhase.idle, 'idle');
receive(DrsPhase.waiting, 'awaiting_drop', third);
assert.equal(tools.targetFor(shot).target_g, null);
tools.disconnect();
receive(DrsPhase.brewing, 'idle', Symbol());
assert.equal(tools.targetFor(shot), null);

const html = readAsset('index.html');
const key = 'openscale.drs-targets/v1';
const original = {
  pour: { enabled: true, ratio: 17.3, below: 1, above: 3 },
  espresso: { enabled: true, ratio: 2, below: 2, above: 0 },
  flow: { enabled: true, target: 5, tolerance: 1 },
};
const storage = new Map([[key, JSON.stringify(original)]]);
const saved = () => JSON.parse(storage.get(key));

function mountWeightControls({ modern = false, currentDose = () => 16, ...device } = {}) {
  const elements = {};
  const document = {
    body: {},
    createElement(tag) {
      const el = { classList: { toggle() {} }, addEventListener(event, fn) { this[event] = fn; },
        setAttribute(name, value) { this[name] = value; }, removeAttribute(name) { delete this[name]; },
        toggleAttribute(name, enabled) { if (enabled) this.setAttribute(name, ''); else this.removeAttribute(name); },
        focus() {
          const previous = document.activeElement;
          if (previous === this) return;
          document.activeElement = this;
          previous?.blur?.();
        },
        select() {} };
      if (tag === 'select') {
        el.options = [];
        el.append = option => el.options.push(option);
        el.replaceChildren = (...options) => { el.options = options; };
        let selected = '';
        Object.defineProperty(el, 'value', {
          set(value) { selected = el.options.some(option => option.value === value) ? value : ''; },
          get() { return selected; },
        });
      }
      return el;
    },
    getElementById(id) { return elements[id]; },
  };
  for (const [markup, tag, id] of html.matchAll(/<(\w+)\b[^>]*?\bid="([^"]+)"[^>]*>/g)) {
    elements[id] = Object.assign(document.createElement(tag), { id, hidden: /\shidden(?:[\s=>])/.test(markup) });
  }
  const makeControls = runInNewContext(readAsset('drs-targets.js') + '\nmakeDrsTargets', {
    Option: function Option(text, value) { Object.assign(this, { textContent: text, value }); },
    document, window: { localStorage: { getItem: id => storage.get(id), setItem: (id, value) => storage.set(id, value) } },
    drsDefaultDoseState: () => null,
    drsDoseInRange: value => Number.isInteger(value) && value >= 10 && value <= 1000,
    drsDeviceCanApply: () => true,
    ...device,
  });
  let mode = 0;
  const controls = makeControls(currentDose, () => controls.showWeight(mode, modern));
  const show = value => { mode = value; controls.showWeight(mode, modern); };
  show(mode);
  return { document, elements, controls, show };
}

function choose(el, value) {
  assert.ok(el.options.some(option => option.value === value), 'missing option: ' + value);
  el.value = value;
  el.change();
}

function pressEnter(input) {
  let prevented = false;
  input.keydown({ key: 'Enter', preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
}

let page = mountWeightControls();
const ratioSelect = page.elements['free-target-ratio'];
const toleranceSelect = page.elements['free-target-tolerance'];
const optionValues = input => input.options.map(option => option.value);
const freeRatios = Array.from({ length: 25 }, (_, i) => String(10 + i / 2));
const sharedTolerance = ['0', '0.5', '1', '1.5', '2', '2.5', '3', '4', '5', '6', '7', '8', '9', '10', 'other'];
assert.equal(ratioSelect.value, '17.3');
assert.equal(toleranceSelect.value, '');
assert.deepEqual(optionValues(ratioSelect).filter(value => value !== '17.3'), [...freeRatios, 'other']);
assert.deepEqual(optionValues(toleranceSelect), ['', ...sharedTolerance]);
const custom = page.elements['pour-target-tolerance'];
assert.equal(page.elements['legacy-target-tolerance'].hidden, false);
assert.match(page.elements['legacy-target-tolerance'].textContent, /1\/\+3 g/);
choose(toleranceSelect, 'other');
assert.equal(page.document.activeElement, custom);
custom.validity = { badInput: true };
custom.input();
custom.change();
assert.equal(page.controls.weightReady(), false);
assert.deepEqual(saved(), original);
custom.validity = { badInput: false };
choose(ratioSelect, '16.5');
assert.deepEqual(saved().pour, { ...original.pour, ratio: 16.5 });
choose(toleranceSelect, '1.5');
assert.deepEqual(saved().pour, { enabled: true, ratio: 16.5, below: 1.5, above: 1.5 });
assert.equal(page.elements['legacy-target-tolerance'].hidden, true);
assert.deepEqual(saved().espresso, original.espresso);
choose(toleranceSelect, 'other');
custom.value = '-1';
custom.input();
custom.change();
assert.equal(page.controls.weightReady(), false);
assert.equal(custom['aria-invalid'], 'true');
assert.equal(saved().pour.below, 1.5);
const customEntry = page.elements['weight-tolerance-entry'];
custom.value = '8.6';
custom.change();
assert.equal(saved().pour.below, 8.6);
assert.equal(customEntry.hidden, false);
custom.value = '8.7';
custom.input();
assert.equal(saved().pour.below, 8.6);
custom.change();
assert.equal(custom['aria-invalid'], undefined);
assert.deepEqual(saved().pour, { enabled: true, ratio: 16.5, below: 8.7, above: 8.7 });
assert.equal(customEntry.hidden, false);
assert.equal(toleranceSelect.value, 'other');
custom.blur();
assert.equal(customEntry.hidden, true);
assert.equal(toleranceSelect.value, '8.7');

page = mountWeightControls();
assert.equal(page.elements['free-target-ratio'].value, '16.5');
assert.equal(page.elements['free-target-tolerance'].value, '8.7');
page.show(1);
const espressoRatio = page.elements['free-target-ratio'];
const espressoTolerance = page.elements['free-target-tolerance'];
const ratioInput = page.elements['pour-target-ratio'];
const toleranceInput = page.elements['pour-target-tolerance'];
const followScale = page.elements['follow-espresso-target'];
const preview = page.elements['pour-target-preview'];
const enabled = page.elements['pour-target-enabled'];
const espressoRatios = Array.from({ length: 31 }, (_, i) => String((10 + i) / 10));
assert.equal(espressoRatio.hidden, false);
assert.equal(espressoTolerance.hidden, false);
assert.deepEqual(optionValues(espressoRatio), [...espressoRatios, 'other']);
assert.deepEqual(espressoRatio.options.slice(0, -1).map(option => option.textContent), espressoRatios.map(value => '1:' + value));
assert.deepEqual(optionValues(espressoTolerance), ['', ...sharedTolerance]);
assert.equal(espressoTolerance.options[0].textContent, 'Saved band');
assert.equal(espressoTolerance.value, '');
assert.match(page.elements['legacy-target-tolerance'].textContent, /2\/\+0 g/);
choose(espressoRatio, '2.5');
assert.deepEqual(saved().espresso, { ...original.espresso, ratio: 2.5 });
assert.equal(espressoTolerance.value, '');

followScale.click();
assert.equal(saved().espresso, null);
assert.equal(espressoRatio.value, '2');
assert.equal(espressoTolerance.value, '2');
assert.equal(page.elements['legacy-target-tolerance'].hidden, true);
assert.equal(enabled.checked, false);
assert.equal(page.document.activeElement, enabled);
assert.equal(page.elements['espresso-target-source'].hidden, false);
assert.equal(followScale.hidden, true);
choose(espressoRatio, '2.5');
choose(espressoTolerance, '1.5');
choose(espressoRatio, 'other');
assert.equal(page.document.activeElement, ratioInput);
assert.equal(page.elements['weight-ratio-entry'].hidden, false);
ratioInput.value = '0';
pressEnter(ratioInput);
assert.equal(page.controls.weightReady(), false);
assert.equal(page.document.activeElement, ratioInput);
assert.equal(ratioInput['aria-invalid'], 'true');
ratioInput.value = '4.7';
pressEnter(ratioInput);
assert.equal(page.controls.weightReady(), true);
assert.equal(page.document.activeElement, espressoRatio);
assert.equal(page.elements['weight-ratio-entry'].hidden, true);
assert.equal(espressoRatio.value, '4.7');
choose(espressoTolerance, 'other');
assert.equal(page.document.activeElement, toleranceInput);
toleranceInput.value = '2.7';
pressEnter(toleranceInput);
assert.equal(page.document.activeElement, espressoTolerance);
assert.equal(espressoTolerance.value, '2.7');
assert.equal(saved().espresso, null);
assert.equal(page.controls.settings().espresso, null);
assert.equal(preview.textContent, '');
assert.equal(page.elements['espresso-target-source'].hidden, false);

page.show(null);
page.show(1);
assert.equal(espressoRatio.value, '4.7');
assert.equal(espressoTolerance.value, '2.7');
page.show(0);
assert.deepEqual(optionValues(espressoRatio), [...freeRatios, 'other']);
assert.equal(espressoTolerance.value, '8.7');
page.show(1);
assert.equal(espressoRatio.value, '4.7');
assert.equal(espressoTolerance.value, '2.7');

const draftReload = mountWeightControls();
draftReload.show(1);
assert.equal(draftReload.elements['free-target-ratio'].value, '2');
assert.equal(draftReload.elements['free-target-tolerance'].value, '2');
enabled.checked = true;
enabled.change();
assert.deepEqual(saved().espresso, { enabled: true, ratio: 4.7, below: 2.7, above: 2.7 });
assert.equal(page.elements['espresso-target-source'].hidden, true);
assert.match(preview.textContent, /75\.2 g target/);

page = mountWeightControls();
page.show(1);
assert.equal(page.elements['free-target-ratio'].value, '4.7');
assert.equal(page.elements['free-target-tolerance'].value, '2.7');
assert.equal(page.elements['pour-target-enabled'].checked, true);
page.elements['follow-espresso-target'].click();
assert.equal(saved().espresso, null);
assert.equal(page.elements['free-target-ratio'].value, '2');
assert.equal(page.elements['free-target-tolerance'].value, '2');
assert.equal(page.elements['pour-target-preview'].textContent, '');
assert.deepEqual(saved().pour, { enabled: true, ratio: 16.5, below: 8.7, above: 8.7 });
assert.deepEqual(saved().flow, original.flow);
page.show(0);
assert.equal(page.elements['free-target-tolerance'].value, '8.7');

async function checkDefaultDose() {
  storage.set(key, JSON.stringify(original));
  let liveDose = null;
  let available = true;
  let writable = true;
  let resolveSave;
  let rejectSave;
  const defaults = [182, 170];
  const writes = [];
  const device = {
    currentDose: () => liveDose,
    drsDefaultDoseState: mode => available ? { method: mode === 1 ? 'espresso' : 'pour', decigrams: defaults[mode], scale: 'A:1' } : null,
    drsDeviceCanApply: () => writable,
    drsTransfer: choice => new Promise((resolve, reject) => {
      writes.push(structuredClone(choice));
      resolveSave = resolve;
      rejectSave = reject;
    }),
  };
  const dosePanel = 'drs-default-dose-controls';
  const legacy = mountWeightControls(device).elements;
  assert.equal(legacy[dosePanel].hidden, true);
  assert.equal(legacy.dose.hidden, false);
  const { document, elements, controls, show } = mountWeightControls({ modern: true, ...device });
  const picker = elements['drs-default-dose-select'];
  const custom = elements['drs-default-dose-custom'];
  const save = elements['drs-default-dose-save'];
  const notice = elements['drs-default-dose-status'];
  const preview = elements['pour-target-preview'];
  assert.equal(elements[dosePanel].hidden, false);
  assert.equal(elements.dose.hidden, true);
  assert.equal(picker.value, '182');
  assert.equal(picker.options.find(option => option.value === '182').textContent, '18.2 g');
  assert.equal(save.disabled, true);
  assert.equal(save.hidden, true);
  assert.equal(custom['aria-invalid'], undefined);

  available = false;
  show(0);
  assert.equal(elements[dosePanel].hidden, true);
  assert.equal(elements.dose.hidden, false);
  assert.equal(notice.hidden, true);
  assert.match(preview.textContent, /^Example:/);
  available = true;
  show(1);
  assert.equal(picker.value, '170');
  assert.ok(picker.options.some(option => option.value === '220'));
  assert.ok(picker.options.every(option => option.value !== '300'));
  const options = picker.options;
  show(1);
  assert.equal(picker.options, options);
  choose(picker, 'other');
  assert.equal(document.activeElement, custom);
  custom.value = '19.7';
  custom.input();
  assert.equal(save.disabled, true);
  assert.equal(custom['aria-invalid'], 'true');
  custom.keydown({ key: 'Escape', preventDefault() {} });
  assert.equal(picker.value, '170');
  assert.equal(elements['drs-default-dose-entry'].hidden, true);
  assert.equal(document.activeElement, picker);
  assert.equal(writes.length, 0);
  choose(picker, 'other');
  custom.value = '19.5';
  custom.input();
  assert.equal(save.disabled, false);
  assert.equal(save.hidden, false);
  assert.match(preview.textContent, /^Default: 34 g target/);
  controls.showWeight(1, true, true);
  assert.equal(elements['weight-target-controls'].hidden, false);
  assert.equal(elements['weight-target-controls'].inert, true);
  assert.equal(elements[dosePanel].hidden, false);
  assert.equal(elements[dosePanel].inert, true);
  assert.equal(save.disabled, true);
  await save.click();
  assert.equal(writes.length, 0);
  show(1);
  assert.equal(elements['weight-target-controls'].inert, false);
  assert.equal(save.disabled, false);
  assert.equal(custom.value, '19.5');
  writable = false;
  show(1);
  assert.equal(save.disabled, true);
  writable = true;
  show(1);
  const click = save.click;
  let pending;
  save.click = () => { pending = click(); };
  pressEnter(custom);
  assert.equal(controls.doseSaving(), true);
  assert.equal(picker.disabled, true);
  assert.match(notice.textContent, /Saving default dose/);
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0], { version: 2, mode: 'default_dose', method: 'espresso', dose_dg: 195 });
  document.activeElement = document.body;
  defaults[1] = 195;
  resolveSave();
  await pending;
  assert.equal(document.activeElement, picker);
  assert.equal(controls.doseSaving(), false);
  assert.equal(picker.value, '195');
  assert.equal(save.hidden, true);
  assert.equal(elements.dose.hidden, true);
  assert.match(notice.textContent, /saved on the scale/);
  assert.match(preview.textContent, /^Default: 39 g target.*at 19\.5 g dose/);
  liveDose = 15;
  show(1);
  assert.match(preview.textContent, /^30 g target.*at 15 g dose/);
  liveDose = null;

  choose(picker, '200');
  save.focus();
  save.click();
  document.activeElement = preview;
  rejectSave(new Error('The scale rejected the default dose.'));
  await pending;
  assert.equal(document.activeElement, preview);
  assert.match(notice.textContent, /rejected the default dose/);
  assert.match(preview.textContent, /^Default: 39 g target/);
  show(null);
  assert.equal(elements[dosePanel].hidden, true);
  assert.equal(elements.dose.hidden, false);
  show(0);
  assert.equal(picker.value, '182');
  assert.equal(notice.textContent, '');
  assert.deepEqual(saved(), original);
}

checkDefaultDose().then(() => console.log('Free and Espresso selectors preserve targets and preview only confirmed default doses.')).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
