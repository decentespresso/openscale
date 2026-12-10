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

function mountWeightControls() {
  const elements = {};
  const document = {
    createElement(tag) {
      const el = { classList: { toggle() {} }, addEventListener(event, fn) { this[event] = fn; },
        setAttribute(name, value) { this[name] = value; }, removeAttribute(name) { delete this[name]; },
        focus() { document.activeElement = this; }, select() {} };
      if (tag === 'select') {
        el.options = [];
        el.append = option => el.options.push(option);
        el.replaceChildren = () => { el.options = []; };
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
  for (const [, tag, id] of html.matchAll(/<(\w+)\b[^>]*?\bid="([^"]+)"[^>]*>/g)) {
    elements[id] = Object.assign(document.createElement(tag), { id });
  }
  const makeControls = runInNewContext(readAsset('drs-targets.js') + '\nmakeDrsTargets', {
    Option: function Option(text, value) { Object.assign(this, { textContent: text, value }); },
    document, window: { localStorage: { getItem: id => storage.get(id), setItem: (id, value) => storage.set(id, value) } },
  });
  let mode = 0;
  const controls = makeControls(() => 16, () => controls.showWeight(mode));
  const show = value => { mode = value; controls.showWeight(mode); };
  show(mode);
  return { document, elements, controls, show };
}

function choose(el, value) {
  assert.ok(el.options.some(option => option.value === value), 'missing option: ' + value);
  el.value = value;
  el.change();
}

let page = mountWeightControls();
const ratioSelect = page.elements['free-target-ratio'];
const toleranceSelect = page.elements['free-target-tolerance'];
assert.equal(ratioSelect.value, '17.3');
assert.equal(toleranceSelect.value, '');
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
const espressoRatio = page.elements['pour-target-ratio'];
const espressoTolerance = page.elements['pour-target-tolerance'];
assert.equal(page.elements['free-target-ratio'].hidden, true);
assert.equal(page.elements['free-target-tolerance'].hidden, true);
assert.equal(espressoTolerance.value, '');
assert.match(page.elements['legacy-target-tolerance'].textContent, /2\/\+0 g/);
espressoRatio.change();
assert.deepEqual(saved().espresso, original.espresso);
page.elements['follow-espresso-target'].click();
assert.equal(saved().espresso, null);
assert.equal(espressoTolerance.value, '2');
assert.equal(page.elements['legacy-target-tolerance'].hidden, true);
assert.equal(page.elements['pour-target-enabled'].checked, false);
assert.equal(page.elements['espresso-target-source'].hidden, false);
espressoRatio.value = '2.5';
espressoRatio.change();
assert.equal(saved().espresso, null);
page.elements['pour-target-enabled'].checked = true;
page.elements['pour-target-enabled'].change();
assert.deepEqual(saved().espresso, { enabled: true, ratio: 2.5, below: 2, above: 2 });
assert.equal(page.elements['espresso-target-source'].hidden, true);
assert.deepEqual(saved().flow, original.flow);
page.show(0);
assert.equal(page.elements['free-target-tolerance'].value, '8.7');

console.log('Free selectors preserve saved targets and espresso follows the scale or freezes its own override');
