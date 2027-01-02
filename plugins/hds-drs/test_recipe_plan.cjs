const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

const read = name => readFileSync(join(__dirname, 'assets', name), 'utf8');
const nodes = new Map();
const frames = [];
const get = id => {
  if (!nodes.has(id)) nodes.set(id, {
    clientWidth: 400,
    clientHeight: 132,
    attributes: new Map(),
    replaceChildren(...children) { this.children = children; },
    querySelector(selector) { return get(`${id} ${selector}`); },
    closest(selector) { return get(`${id} ${selector}`); },
    setAttribute(name, value) { this.attributes.set(name, value); },
    getAttribute(name) { return this.attributes.get(name); },
  });
  return nodes.get(id);
};
let resize;
class ResizeObserver {
  constructor(callback) { resize = callback; }
  observe() {}
}
const window = { requestAnimationFrame(callback) { frames.push(callback); } };
const { drsBuildRecipePlan, drsRecipeStepPace, drsRecipePresets } = runInNewContext(
  `${read('recipes.js')}\n${read('ghost.js')}\n${read('chart.js')}\n({ drsBuildRecipePlan, drsRecipeStepPace, drsRecipePresets })`, {
    document: { getElementById: get, createElementNS: () => ({ setAttribute() {} }) }, window, ResizeObserver,
  });

const fromDevice = ({ name, dose_dg, steps }) => ({ name, dose_dg,
  steps: steps.map(step => ({ target_dg: step.target_dg, seconds: step.seconds, pace_s: drsRecipeStepPace(step) })) });
const recipe = steps => ({ name: 'Plan sample', dose_dg: 160, steps });
const step = (target_dg, seconds, pace_s) => ({ target_dg, seconds, pace_s });
const asObject = result => JSON.parse(JSON.stringify(result));

const hoffmann = drsBuildRecipePlan(fromDevice(drsRecipePresets[0]));
assert.equal(hoffmann.durationMs, 120000);
assert.deepEqual(asObject(hoffmann.weight.slice(0, 4)), [[0, 0], [10000, 50], [45000, 50], [60000, 100]]);
assert.deepEqual(asObject(hoffmann.flow.slice(0, 4)), [[0, 5], [10000, 5], [10000, 0], [45000, 0]]);
assert.deepEqual(asObject(hoffmann.weight.at(-1)), [120000, 250]);

const mixed = drsBuildRecipePlan(recipe([step(500, 10, 4), step(0, 5, 0), step(800, 5, 0),
  step(0, 2, 0), step(1200, 0, 8), step(1500, 0, 0), step(0, 10, 0)]));
assert.deepEqual(asObject(mixed), {
  durationMs: 30000,
  weight: [[0, 0], [4000, 50], [10000, 50], [15000, 50], [20000, 80], [22000, 80], [30000, 120]],
  flow: [[0, 12.5], [4000, 12.5], [4000, 0], [10000, 0], [10000, 0], [15000, 0], null,
    [20000, 0], [22000, 0], [22000, 5], [30000, 5]],
});

const kasuya = drsBuildRecipePlan(fromDevice(drsRecipePresets[1]));
assert.equal(kasuya.durationMs, 210000);
assert.deepEqual(asObject(kasuya.weight.slice(0, 3)), [[0, 0], [45000, 50], [90000, 120]]);
assert.equal(kasuya.flow.length, 0);
for (const invalid of [null, recipe([]), recipe([step(500, 0, 0), step(0, 10, 0)]),
  recipe([step(0, 10, 0)]), recipe([step(500, 10, 11)]), recipe([step(500, 10)]),
  recipe([step(500, 10, 0), step(400, 0, 4)]), recipe(Array(17).fill(step(500, 1, 0)))]) {
  assert.equal(drsBuildRecipePlan(invalid), null);
}

const trace = grams => ({ timer_start_ms: 0, samples: [0, grams].map((weight_g, index) => ({
  timer_elapsed_ms: index * 1000, weight_g, flow_g_s: weight_g, segment: 0,
})) });
const flush = () => {
  assert.equal(frames.length, 1);
  frames.shift()();
};
const render = (...args) => {
  window.renderDrsCharts(...args);
  flush();
};
const graph = id => get(`${id}-chart`);
const value = (id, selector) => graph(id).querySelector(selector).getAttribute('d');
const legend = id => graph(id).closest('figure').querySelector('.chart-plan-label');
const labels = id => graph(id).querySelector('.chart-scales').children.map(node => node.textContent);

render(trace(8), trace(11), null, hoffmann);
for (const field of ['weight', 'flow']) {
  const paths = ['.chart-trace', '.chart-ghost', '.chart-plan'].map(selector => value(field, selector));
  assert.ok(paths.every(path => path.includes('L')) && new Set(paths).size === 3);
  assert.equal(legend(field).hidden, false);
  assert.ok(labels(field).includes('150 s'));
}
assert.equal(labels('weight')[0], '500');
render(null, null, null, mixed);
assert.equal(value('flow', '.chart-plan').match(/M/g).length, 2);
assert.equal(labels('flow')[0], '20');
render(null, null, null, kasuya);
assert.ok(value('weight', '.chart-plan'));
assert.equal(value('flow', '.chart-plan'), '');
assert.equal(legend('flow').hidden, true);
render(trace(8), trace(11), 7);
assert.ok(value('flow', '.chart-flow-target'));
for (const field of ['weight', 'flow']) {
  assert.equal(value(field, '.chart-plan'), '');
  assert.equal(legend(field).hidden, true);
  assert.ok(value(field, '.chart-ghost'));
  assert.ok(value(field, '.chart-trace'));
}

const actual = trace(8);
const ghost = trace(11);
window.renderDrsCharts(actual, null, null, mixed);
render(actual, ghost, 7, hoffmann);
assert.ok(value('weight', '.chart-ghost'));
assert.ok(value('flow', '.chart-flow-target'));
assert.ok(labels('weight').includes('150 s'));
window.renderDrsCharts(actual, ghost, 7, hoffmann);
assert.equal(frames.length, 0);

graph('weight').clientWidth = 480;
resize();
flush();
assert.equal(graph('weight').getAttribute('viewBox'), '0 0 480 132');
render(actual, null, 7, hoffmann);
assert.equal(value('weight', '.chart-ghost'), '');
render(actual, null, NaN, hoffmann);
assert.equal(value('flow', '.chart-flow-target'), '');
render(actual, null, null);
assert.equal(value('weight', '.chart-plan'), '');
assert.ok(value('weight', '.chart-trace'));
window.renderDrsCharts(actual, undefined, -1, undefined);
assert.equal(frames.length, 0);

assert.equal([...read('index.html').matchAll(/class="chart-plan-label" hidden>Recipe plan/g)].length, 2);
assert.match(read('style.css'), /\.chart-plan\s*\{[^}]*--target-below[^}]*stroke-dasharray:\s*6 3/);

async function checkScaleGuideChanges() {
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) {
      const attributes = new Map();
      const style = new Map();
      elements.set(id, Object.assign(new EventTarget(), {
        classList: { toggle() {} },
        style: { setProperty: (name, value) => style.set(name, value), getPropertyValue: name => style.get(name) },
        getAttribute: name => attributes.get(name) ?? null,
        setAttribute: (name, value) => attributes.set(name, value),
        removeAttribute: name => attributes.delete(name),
        append(child) { child.parentElement = this; },
      }));
    }
    return elements.get(id);
  };
  element('recipe-action').parentElement = element('recipe-guide');
  element('timer-action').dataset = {};
  let socket;
  class WebSocket extends EventTarget {
    static OPEN = 1;
    readyState = WebSocket.OPEN;
    sent = [];
    constructor() { super(); socket = this; }
    send(command) { this.sent.push(command); }
  }

  const recipe = fromDevice(drsRecipePresets[0]);
  const guide = { name: recipe.name, phase: 'setup', count: recipe.steps.length, dose_g: recipe.dose_dg / 10 };
  const settle = () => new Promise(resolve => setImmediate(resolve));
  let deviceMode = 'recipe';
  let deviceRecipe = recipe;
  let requests = 0;
  let holdNext;
  let holdTransfer;
  let rejectTransfer = false;
  let transferId = 0;
  let practiceSelected = false;
  let practiceOwned;
  let chartPlan;
  let chartShot;
  let weightDose;
  let weightPanel;
  let captureTimers = false;
  const workflowTimers = new Map();
  const saved = new Map();
  const noop = () => {};
  runInNewContext(['recording.js', 'device-transfer.js', 'recipes.js', 'recipe-guide.js', 'app.js'].map(read).join('\n'), {
    document: Object.assign(new EventTarget(), {
      getElementById: element, querySelectorAll: () => [element('timer-action')],
    }),
    window: { localStorage: { getItem: () => null }, renderDrsCharts(shot, ghost, target, plan) {
      chartShot = shot;
      chartPlan = plan;
    } },
    location: { protocol: 'http:', host: 'hds.local' },
    Event, CustomEvent, WebSocket, AbortSignal, performance,
    setTimeout(callback, delay) {
      if (delay !== 2500 || (!captureTimers && element('workflow-mode').getAttribute('aria-busy') !== 'true')) return setTimeout(callback, delay);
      const handle = Symbol();
      workflowTimers.set(handle, callback);
      return handle;
    },
    clearTimeout(handle) {
      if (typeof handle === 'symbol') workflowTimers.delete(handle);
      else clearTimeout(handle);
    },
    makeDrsTargets(dose) {
      weightDose = dose;
      return { settings: noop, showWeight: (mode, _, locked) => { weightPanel = { mode, locked }; },
        weightReady: () => true, practiceReady: () => true, doseSaving: () => false };
    },
    makeDrsBrewTools: () => ({
      selected: () => practiceSelected, select: value => { practiceSelected = value; }, practice: () => ({ status: 'Ready' }),
      observe(_state, ownRun) { practiceOwned = ownRun; }, targetFor: noop, clearPractice: noop,
    }),
    makeDrsHistoryPanel: () => ({
      record(shot) { if (shot?.result && shot.samples.length) saved.set(shot.id, shot); },
      isArchived: () => false, displayed: shot => shot, reference: noop, updateMode: noop,
    }),
    async fetch(url, options) {
      if (options.method === 'POST') {
        assert.deepEqual(JSON.parse(options.body), { version: 2, mode: 'free' });
        await holdTransfer;
        if (rejectTransfer) return { status: 409 };
        deviceMode = 'free';
        const id = ++transferId;
        return { status: 202, json: async () => ({ id }) };
      }
      requests++;
      const mode = deviceMode;
      const readRecipe = deviceRecipe;
      const held = holdNext;
      holdNext = null;
      await held;
      return { ok: true, status: 200, json: async () => ({ version: 2, device_id: 'scale', boot_id: 1,
        id: transferId, ready: true, state: transferId ? 'applied' : 'idle', mode,
        name: mode === 'recipe' ? readRecipe.name : mode === 'ghost' ? 'Other brew' : null,
        custom_recipe: null, recipe_plan: mode === 'recipe' ? readRecipe : null }) };
    },
  });
  const frame = data => socket.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(data) }));
  const status = guide => frame({ type: 'status', drs_enabled: true, drs_start: 'idle', drs_mode: 0,
    drs_extraction: false, timer_running: false, drs_shot: { id: 0, phase: 0 }, drs_guide: guide });
  const weight = guide => frame({ grams: 0, drs: { enabled: 1, extract: 0, mode: 0, trun: 0,
    shot_id: 0, phase: 0, start: 'idle', guide } });

  socket.dispatchEvent(new Event('open'));
  captureTimers = true;
  frame({ type: 'status', drs_enabled: true, drs_mode: 0, drs_extraction: false, drs_guide: guide });
  const espressoButton = element('mode-espresso');
  const legacyStart = element('recipe-action');
  const beforeLegacySwitch = socket.sent.length;
  espressoButton.dispatchEvent(new Event('click'));
  assert.equal(legacyStart.disabled, true);
  legacyStart.dispatchEvent(new Event('click'));
  assert.deepEqual(socket.sent.slice(beforeLegacySwitch), ['drs espresso']);
  assert.equal(workflowTimers.size, 1);
  workflowTimers.values().next().value();
  assert.equal(legacyStart.disabled, false);
  assert.equal(workflowTimers.size, 0);
  captureTimers = false;
  status(guide);
  await settle();
  assert.equal(requests, 1);
  assert.equal(chartPlan.durationMs, 120000);
  weight({ ...guide, phase: 'ready' });
  assert.equal(requests, 1);
  assert.equal(chartPlan.durationMs, 120000);

  deviceMode = 'free';
  weight(null);
  await settle();
  assert.equal(requests, 2);
  assert.equal(chartPlan, null);
  assert.equal(element('open-recipes').getAttribute('aria-pressed'), 'false');
  assert.equal(element('drs-use-free').getAttribute('aria-pressed'), 'true');
  assert.equal(element('drs-brew-status').textContent, '');
  status(null);
  weight(null);
  assert.equal(requests, 2);

  deviceMode = 'recipe';
  status(guide);
  await settle();
  assert.equal(requests, 3);
  let release;
  holdNext = new Promise(resolve => { release = resolve; });
  element('drs-settings').dispatchEvent(new Event('drs-menu-open'));
  deviceMode = 'ghost';
  status(null);
  assert.equal(requests, 4);
  release();
  await settle();
  assert.equal(requests, 5);
  assert.equal(chartPlan, null);
  assert.equal(element('open-recipes').getAttribute('aria-pressed'), 'false');
  assert.equal(element('drs-brew-status').textContent, 'Ghost: Other brew');
  status(null);
  weight(null);
  assert.equal(requests, 5);

  const action = element('timer-action');
  const idle = { id: 0, phase: 0 };
  const setup = { ...guide, phase: 'setup' };
  const result = { weight_g: 26, timer_seconds: 1, ratio: 1.6, average_flow_g_s: 2, peak_flow_g_s: 4 };
  const snapshot = ({ mode = 0, phase = 'idle', shot = idle, running = false, details = null, ms = 1000, revision, dose }) =>
    frame({ type: 'status', status: 'ok', ms, interval_ms: 500, drs_enabled: true, drs_extraction: true,
      drs_mode: mode, drs_start: phase, drs_shot: shot, drs_guide: details, timer_running: running,
      drs_guide_revision: revision, drs_dose: dose });
  const sample = ({ mode = 0, phase = 2, startPhase = 'idle', id, ms, grams, details = null, running = true }) =>
    frame({ grams, ms, drs: { enabled: 1, extract: 1, mode, weight: grams, flow: 2, shot_id: id, phase,
      sample_ms: running ? ms : null, trun: Number(running), guide: details, start: startPhase } });
  const start = () => {
    assert.equal(action.textContent, 'Tare & start');
    assert.equal(action.disabled, false);
    action.dispatchEvent(new Event('click'));
    assert.equal(socket.sent.at(-1), 'drs brew start');
  };
  const newShot = (id, mode, origin) => ({ id, phase: 2, mode, dose_g: mode === 1 ? 18 : 15,
    origin_ms: origin, timer_start_ms: 0, first_drop_ms: null, precision: 1, result: null });

  deviceMode = 'recipe';
  snapshot({ details: setup });
  await settle();
  start();
  snapshot({ phase: 'taring', details: { ...setup, phase: 'taring' } });
  snapshot({ phase: 'awaiting_water', details: { ...setup, phase: 'awaiting_water', step: 1, target_g: 50 } });
  assert.equal(action.textContent, 'Stop');
  assert.equal(element('recipe-guide-action').textContent, 'Waiting for first pour');
  assert.equal(chartShot, null);
  snapshot({ phase: 'tare_failed', details: { ...setup, phase: 'tare_failed' } });
  assert.equal(element('recipe-guide-action').textContent, 'Tare did not complete. Try again.');
  assert.equal(saved.size, 0);
  assert.equal(chartShot, null);
  start();
  snapshot({ phase: 'awaiting_water', details: { ...setup, phase: 'awaiting_water', step: 1, target_g: 50 } });
  const pour = { ...setup, phase: 'pour', step: 3, target_g: 100, pace_g: 50, pace_g_s: 5, pace_state: 'in-range' };
  const freshPour = newShot(21, 0, 2000);
  sample({ id: 21, ms: 2000, grams: 50, details: pour });
  snapshot({ shot: freshPour, running: true, details: pour, ms: 2080 });
  assert.equal(element('recipe-pace-state').textContent, 'In range');
  assert.equal(element('recipe-pace-meter').getAttribute('data-target'), 'in-range');
  assert.equal(element('recipe-pace-meter').style.getPropertyValue('--pace-position'), '50%');
  assert.match(element('recipe-pace-target').textContent, /Now 50/);
  sample({ id: 21, ms: 2500, grams: 50, details: { ...pour, pace_g: 58, pace_state: 'below' } });
  assert.equal(element('recipe-pace-state').textContent, 'Below');
  assert.equal(element('recipe-pace-meter').getAttribute('data-target'), 'below');
  assert.equal(element('recipe-pace-meter').style.getPropertyValue('--pace-position'), '0%');
  snapshot({ shot: freshPour, running: true, details: { ...pour, pace_g: 62, pace_state: null }, ms: 2600 });
  assert.equal(element('recipe-pace-state').textContent, 'No fresh weight');
  assert.equal(element('recipe-pace-meter').getAttribute('data-target'), null);
  snapshot({ shot: { ...freshPour, phase: 3, result }, details: { ...setup, phase: 'finished' }, ms: 2600 });
  assert.deepEqual(Array.from(saved.get(21).samples, sample => sample.timestamp), [2000, 2500]);

  deviceMode = 'free';
  sample({ id: 0, phase: 0, startPhase: 'idle', mode: 1, running: false, ms: 3000, grams: 0 });
  snapshot({ mode: 1, ms: 3000, dose: 17 });
  assert.equal(weightDose(1), 17);
  start();
  const waiting = { ...newShot(22, 1, 3200), phase: 1, timer_start_ms: null };
  sample({ id: 22, phase: 1, startPhase: 'awaiting_drop', mode: 1, running: false, ms: 3200, grams: 7 });
  snapshot({ mode: 1, phase: 'awaiting_drop', shot: waiting, ms: 3200 });
  assert.equal(element('recipe-start-status').textContent, 'Waiting for first drops');
  assert.equal(chartShot.samples.length, 0);
  assert.equal(action.textContent, 'Stop');
  snapshot({ mode: 1, ms: 3100 });
  assert.equal(element('shot-status').textContent, 'Waiting for first drop');
  assert.equal(chartShot.id, 22);
  snapshot({ mode: 1, phase: 'tare_failed', ms: 3400 });
  assert.equal(element('recipe-start-status').textContent, 'Tare did not complete. Try again.');
  assert.equal(element('export-json').disabled, true);
  assert.equal(element('shot-status').textContent, 'No recorded shot');
  assert.equal(chartShot, null);
  assert.deepEqual([...saved.keys()], [21]);
  assert.deepEqual(Array.from(saved.get(21).samples, sample => sample.timestamp), [2000, 2500]);
  start();

  const resumed = { ...newShot(23, 1, 3600), timer_start_ms: 200, first_drop_ms: 200 };
  sample({ id: 23, mode: 1, phase: 1, startPhase: 'awaiting_drop', running: false, ms: 3600, grams: 9 });
  snapshot({ mode: 1, phase: 'awaiting_drop', shot: { ...resumed, phase: 1, timer_start_ms: null, first_drop_ms: null }, ms: 3600 });
  sample({ id: 23, mode: 1, ms: 3800, grams: 1 });
  snapshot({ mode: 1, shot: resumed, running: true, ms: 3800 });
  sample({ id: 23, mode: 1, ms: 4300, grams: 6 });
  snapshot({ mode: 1, shot: { ...resumed, phase: 3, result }, ms: 4400, dose: 18 });
  assert.equal(weightDose(1), null);
  assert.equal(element('dose').textContent, '18.0 g');
  assert.deepEqual([...saved.keys()], [21, 23]);
  const samples = saved.get(23).samples;
  assert.deepEqual(Array.from(samples, sample => [sample.timer_elapsed_ms, sample.weight_g]), [[0, 1], [500, 6]]);

  const workflow = element('workflow-mode');
  const workflowStatus = element('workflow-status');
  const practice = element('view-practice');
  const free = element('drs-use-free');
  const openRecipe = async () => {
    await settle();
    deviceMode = 'recipe';
    deviceRecipe = recipe;
    snapshot({ details: setup });
    await settle();
  };
  const expectPending = button => {
    assert.equal(workflow.getAttribute('aria-busy'), 'true');
    assert.equal(workflow.getAttribute('data-mode'), 'recipe');
    assert.equal(button.getAttribute('aria-disabled'), 'true');
    assert.equal(button.disabled, false);
    assert.equal(action.disabled, true);
    assert.equal(action.parentElement, element('recipe-guide'));
    assert.equal(element('recipe-guide').hidden, false);
    assert.equal(chartPlan.durationMs, 120000);
    assert.equal(practiceSelected, false);
  };
  await openRecipe();
  practice.dispatchEvent(new Event('click'));
  await settle();
  expectPending(practice);
  assert.equal(socket.sent.at(-1), 'status');
  assert.equal(workflowStatus.textContent, 'Switching to Practice...');
  const firstTransfer = transferId;
  practice.dispatchEvent(new Event('click'));
  await settle();
  assert.equal(transferId, firstTransfer);
  snapshot({ details: null });
  assert.equal(workflow.getAttribute('data-mode'), 'practice');
  assert.equal(workflow.getAttribute('aria-busy'), null);
  assert.equal(practice.getAttribute('aria-disabled'), null);
  assert.equal(workflowTimers.size, 0);
  assert.equal(element('shot-status').textContent, 'Ready');

  await openRecipe();
  holdTransfer = new Promise(resolve => { release = resolve; });
  free.dispatchEvent(new Event('click'));
  await settle();
  snapshot({ details: null });
  await settle();
  expectPending(free);
  const sentBeforeAck = socket.sent.length;
  release();
  await settle();
  holdTransfer = null;
  assert.equal(socket.sent.length, sentBeforeAck);
  assert.equal(workflow.getAttribute('data-mode'), 'free');
  assert.equal(action.parentElement, element('brew-actions'));
  assert.equal(chartPlan, null);

  await openRecipe();
  holdTransfer = new Promise(resolve => { release = resolve; });
  free.dispatchEvent(new Event('click'));
  await settle();
  deviceMode = 'free';
  snapshot({ details: null });
  await settle();
  expectPending(free);
  rejectTransfer = true;
  release();
  await settle();
  holdTransfer = null;
  rejectTransfer = false;
  assert.equal(workflow.getAttribute('aria-busy'), null);
  assert.equal(workflow.getAttribute('data-mode'), 'free');
  assert.match(workflowStatus.textContent, /scale is busy/i);

  await openRecipe();
  rejectTransfer = true;
  practice.dispatchEvent(new Event('click'));
  await settle();
  assert.equal(workflow.getAttribute('aria-busy'), null);
  assert.equal(workflow.getAttribute('data-mode'), 'recipe');
  assert.match(workflowStatus.textContent, /scale is busy/i);
  rejectTransfer = false;
  practice.dispatchEvent(new Event('click'));
  await settle();
  expectPending(practice);
  assert.equal(workflowTimers.size, 1);
  workflowTimers.values().next().value();
  assert.match(workflowStatus.textContent, /did not confirm/);
  assert.equal(workflow.getAttribute('aria-busy'), null);
  assert.equal(action.disabled, true);
  snapshot({ phase: 'awaiting_water', details: { ...setup, phase: 'awaiting_water', step: 1, target_g: 50 } });
  assert.equal(action.textContent, 'Stop');
  assert.equal(action.disabled, false);
  action.dispatchEvent(new Event('click'));
  assert.equal(socket.sent.at(-1), 'drs timer stop');
  snapshot({ details: setup });
  assert.equal(action.disabled, true);
  snapshot({ details: null });
  assert.equal(workflow.getAttribute('data-mode'), 'free');
  assert.equal(practiceSelected, false);
  assert.equal(action.disabled, false);

  await openRecipe();
  practice.dispatchEvent(new Event('click'));
  await settle();
  workflowTimers.values().next().value();
  assert.equal(action.disabled, true);
  snapshot({ details: { ...setup, name: 'Another recipe' } });
  assert.equal(action.disabled, false);
  await settle();

  await openRecipe();
  practice.dispatchEvent(new Event('click'));
  await settle();
  expectPending(practice);
  assert.equal(workflowTimers.size, 1);
  deviceMode = 'recipe';
  deviceRecipe = { ...recipe, name: 'Concurrent recipe' };
  snapshot({ details: { ...setup, name: deviceRecipe.name } });
  await settle();
  assert.equal(workflow.getAttribute('aria-busy'), null);
  assert.equal(workflowTimers.size, 0);
  assert.equal(element('recipe-guide-name').textContent, deviceRecipe.name);
  assert.equal(action.disabled, false);
  assert.equal(practiceSelected, false);

  await openRecipe();
  holdTransfer = new Promise(resolve => { release = resolve; });
  practice.dispatchEvent(new Event('click'));
  await settle();
  snapshot({ phase: 'awaiting_water', details: { ...setup, phase: 'awaiting_water', step: 1, target_g: 50 } });
  assert.equal(workflow.getAttribute('aria-busy'), null);
  assert.equal(action.textContent, 'Stop');
  assert.equal(action.disabled, false);
  action.dispatchEvent(new Event('click'));
  assert.equal(socket.sent.at(-1), 'drs timer stop');
  await settle();
  release();
  await settle();
  snapshot({ details: null });
  assert.equal(practiceSelected, false);
  await settle();

  const beforeLegacyGhost = transferId;
  holdNext = new Promise(resolve => { release = resolve; });
  element('drs-settings').dispatchEvent(new Event('drs-menu-open'));
  deviceMode = 'ghost';
  snapshot({ details: null });
  free.dispatchEvent(new Event('click'));
  assert.equal(action.disabled, true);
  release();
  await settle();
  assert.equal(transferId, beforeLegacyGhost + 1);
  assert.equal(deviceMode, 'free');
  assert.equal(action.disabled, false);
  const beforeLegacyFree = requests;
  free.dispatchEvent(new Event('click'));
  await settle();
  assert.equal(requests, beforeLegacyFree + 1);
  assert.equal(transferId, beforeLegacyGhost + 1);

  const beforeLegacyPractice = requests;
  practice.dispatchEvent(new Event('click'));
  await settle();
  assert.equal(requests, beforeLegacyPractice + 1);
  assert.equal(practiceSelected, true);
  start();
  snapshot({ phase: 'awaiting_water', ms: 4600 });
  const practiceShot = newShot(24, 0, 4700);
  sample({ id: 24, ms: 4700, grams: 1 });
  snapshot({ shot: practiceShot, running: true, ms: 4700 });
  assert.equal(practiceOwned, true);
  sample({ id: 24, ms: 4800, grams: 5 });
  snapshot({ shot: { ...practiceShot, phase: 3, result }, ms: 4800 });
  assert.equal(practiceOwned, true);
  assert.equal(saved.has(24), false);
  free.dispatchEvent(new Event('click'));
  await settle();
  espressoButton.dispatchEvent(new Event('click'));
  assert.deepEqual(weightPanel, { mode: 0, locked: true });
  snapshot({ mode: 1 });
  assert.deepEqual(weightPanel, { mode: 1, locked: false });

  deviceMode = 'recipe';
  deviceRecipe = recipe;
  snapshot({ details: setup, revision: 1 });
  await settle();
  assert.equal(chartPlan.durationMs, 120000);
  const beforeRevision = requests;
  holdNext = new Promise(resolve => { release = resolve; });
  element('drs-settings').dispatchEvent(new Event('drs-menu-open'));
  deviceRecipe = { ...recipe, steps: recipe.steps.map((step, index) => index ? step : { ...step, seconds: step.seconds + 2 }) };
  for (let i = 0; i < 2; i++) frame({ grams: 0, drs: { enabled: 1, extract: 0, mode: 0, trun: 0,
    shot_id: 0, phase: 0, start: 'idle', guide: setup, guide_revision: 2 } });
  assert.equal(chartPlan, null);
  assert.equal(action.disabled, true);
  assert.equal(requests, beforeRevision + 1);
  release();
  await settle();
  assert.equal(requests, beforeRevision + 2);
  assert.equal(chartPlan.durationMs, 122000);
  assert.equal(action.disabled, false);

  captureTimers = true;
  const beforeMethodSwitch = socket.sent.length;
  espressoButton.dispatchEvent(new Event('click'));
  snapshot({ details: setup, revision: 2 });
  assert.equal(action.disabled, true);
  action.dispatchEvent(new Event('click'));
  assert.deepEqual(socket.sent.slice(beforeMethodSwitch), ['drs espresso']);
  snapshot({ details: setup, revision: 2, phase: 'awaiting_water' });
  assert.equal(action.textContent, 'Stop');
  assert.equal(action.disabled, false);
  action.dispatchEvent(new Event('click'));
  assert.equal(socket.sent.at(-1), 'drs timer stop');
  snapshot({ details: setup, revision: 2 });
  assert.equal(action.disabled, true);
  snapshot({ mode: 1, revision: 2 });
  assert.equal(action.textContent, 'Tare & start');
  assert.equal(action.disabled, false);
  assert.equal(workflowTimers.size, 0);
  captureTimers = false;

  deviceMode = 'free';
  snapshot({ revision: 3 });
  await settle();
  const beforeModernFree = requests;
  free.dispatchEvent(new Event('click'));
  assert.equal(requests, beforeModernFree);
  deviceMode = 'ghost';
  snapshot({ revision: 4 });
  await settle();
  assert.equal(requests, beforeModernFree + 1);
  assert.equal(free.getAttribute('aria-pressed'), 'false');
  assert.equal(element('drs-brew-status').textContent, 'Ghost: Other brew');
  free.dispatchEvent(new Event('click'));
  await settle();
  assert.equal(deviceMode, 'free');
  assert.equal(free.getAttribute('aria-pressed'), 'true');
}

checkScaleGuideChanges().then(() => console.log('DRS dashboard follows guidance, failure, and pace status'), error => {
  console.error(error);
  process.exitCode = 1;
});
