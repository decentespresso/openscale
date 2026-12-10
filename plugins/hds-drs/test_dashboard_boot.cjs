const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

const read = name => readFileSync(join(__dirname, 'assets', name), 'utf8');
const html = read('index.html');
const boot = html.match(/<script>([\s\S]+?)<\/script>/)[1];

async function checkBoot(recover) {
  const attempts = [];
  const status = {};
  let start;
  let active = false;
  runInNewContext(boot, {
    window: { addEventListener(event, action) { assert.equal(event, 'load'); start = action; } },
    document: {
      createElement() { return { remove() {} }; },
      getElementById() { return status; },
      head: { append(script) {
        assert.equal(active, false);
        active = true;
        const fail = script.src === './history-panel.js' && (!recover || !attempts.includes(script.src));
        attempts.push(script.src);
        queueMicrotask(() => { active = false; (fail ? script.onerror : script.onload)(); });
      } },
    },
    setTimeout: queueMicrotask,
  });
  await start();
  assert.equal(attempts.filter(path => path === './history-panel.js').length, recover ? 2 : 3);
  assert.equal(attempts.at(-1), recover ? './app.js' : './history-panel.js');
  assert.equal(Boolean(status.textContent), !recover);
}

function openDashboard(localStorage) {
  const nodes = new Map();
  const timers = new Map();
  const noop = () => {};
  const get = id => {
    if (!nodes.has(id)) {
      const attributes = new Map();
      nodes.set(id, Object.assign(new EventTarget(), {
        dataset: {}, inert: false, textContent: '', classList: { toggle: noop },
        getAttribute: name => attributes.get(name) ?? null,
        setAttribute: (name, value) => attributes.set(name, value),
        removeAttribute: name => attributes.delete(name),
        contains: () => false, focus: noop,
        append(child) { child.parentElement = this; },
      }));
    }
    return nodes.get(id);
  };
  const controls = [['extraction', 'drs toggle'], ['drs-tare', 'drs tare'], ['timer-action', 'drs timer start']]
    .map(([id, command]) => Object.assign(get(id), { dataset: { command } }));
  get('recipe-action').parentElement = get('recipe-guide');
  let socket;
  let practice = false;
  let targetMode;
  const idleDoses = [];
  class WebSocket extends EventTarget {
    static OPEN = 1;
    readyState = 0;
    sent = [];
    constructor() { super(); socket = this; }
    send(command) { this.sent.push(command); }
  }
  runInNewContext(['recording.js', 'recipe-guide.js', 'app.js'].map(read).join('\n'), {
    document: Object.assign(new EventTarget(), { getElementById: get, querySelectorAll: () => controls }),
    window: { localStorage, renderDrsCharts: noop },
    location: { protocol: 'http:', host: 'hds.local' },
    Event, CustomEvent, WebSocket,
    setTimeout(callback, delay) { const handle = Symbol(); timers.set(handle, { callback, delay }); return handle; },
    clearTimeout(handle) { timers.delete(handle); },
    makeDrsTargets: () => ({ settings: noop, showWeight: mode => { targetMode = mode; },
      weightReady: () => true, practiceReady: () => true, doseSaving: () => false }),
    makeDrsMethodSwitch: send => ({ pending: () => false, permits: () => true, observe: noop, submit: (_mode, command) => send(command) }),
    makeDrsRecipePlanSync: () => ({ pending: () => false, refresh: noop, reset: noop }),
    makeDrsBrewTools: () => ({
      selected: () => practice, select: value => { practice = value; }, practice: () => ({ status: 'Ready' }),
      observe: noop, targetFor: noop, clearPractice: noop, disconnect: noop,
    }),
    makeDrsHistoryPanel: () => ({ record: noop, isArchived: () => false, displayed: shot => shot,
      reference: noop, updateMode: noop }),
    drsProbeOnConnect: noop, drsProbeOnClose: noop, drsGuidanceLabel: () => '', drsDeviceCanApply: () => false,
    drsScaleGuideMode: () => 'free', drsSelectedRecipeName: () => null,
    drsCachedFreeConfirmed: () => true, drsPracticeGuidanceFree: () => true, drsGuideStatusStale: () => false, drsHasGuideRevision: () => false, drsCurrentBoot: () => null,
    drsObserveGuideRevision: () => false, drsObserveDefaultDose: (...dose) => idleDoses.push(dose),
  });
  return {
    get, controls, idleDoses, targetMode: () => targetMode, socket: () => socket,
    open() { socket.readyState = WebSocket.OPEN; socket.dispatchEvent(new Event('open')); },
    close() { socket.readyState = 3; socket.dispatchEvent(new Event('close')); },
    reconnect() {
      const [handle, task] = [...timers].find(([, timer]) => timer.delay === 2000);
      timers.delete(handle);
      task.callback();
      this.open();
    },
    frame(value, recipient = socket) {
      recipient.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(value) }));
    },
  };
}

function assertMethod(dashboard, mode, canOperate) {
  const { get, controls, targetMode } = dashboard;
  const method = mode === 0 ? 'pour-over' : mode === 1 ? 'espresso' : '';
  assert.equal(get('brew-method').getAttribute('data-mode'), method);
  assert.equal(get('mode-pour').getAttribute('aria-pressed'), String(mode === 0));
  assert.equal(get('mode-espresso').getAttribute('aria-pressed'), String(mode === 1));
  assert.equal(get('mode-pour').disabled, !canOperate);
  assert.equal(get('mode-espresso').disabled, !canOperate);
  assert.equal(get('workflow-region').inert, !canOperate || mode !== 0);
  assert.equal(get('workflow-region').getAttribute('aria-hidden'), String(!canOperate || mode !== 0));
  if (!canOperate) {
    assert.ok(controls.every(button => button.disabled));
    assert.equal(get('recipe-action').disabled, true);
    assert.equal(get('drs-restore-ghost').disabled, true);
    assert.equal(targetMode(), null);
    for (const id of ['drs-use-free', 'open-recipes', 'view-practice']) {
      assert.equal(get(id).getAttribute('aria-pressed'), 'false');
    }
    for (const id of ['mode-pour', 'mode-espresso', 'timer-action']) get(id).dispatchEvent(new Event('click'));
  }
}

function checkBrewMethodStartup() {
  assert.match(html, /id="brew-method"[^>]*data-mode=""/);
  assert.match(html, /id="mode-pour"[^>]*aria-pressed="false"/);
  const key = 'openscale.drs-brew-method/v1';
  const values = new Map();
  const writes = [];
  const storage = {
    getItem: name => values.get(name) ?? null,
    setItem(name, value) { writes.push([name, value]); values.set(name, value); },
  };
  const status = (mode, extra = {}) => ({ type: 'status', drs_enabled: true, drs_mode: mode,
    drs_shot: { id: 0, phase: 0 }, drs_start: 'idle', drs_guide: null, ...extra });
  const dashboard = openDashboard(storage);
  assertMethod(dashboard, null, false);
  assert.deepEqual(dashboard.socket().sent, []);
  dashboard.open();
  for (const bad of [status('1'), status(2), status(), status(1, { drs_enabled: false }),
    { grams: 0, drs: { enabled: 1, mode: '0' } }]) dashboard.frame(bad);
  assertMethod(dashboard, null, false);
  assert.deepEqual(dashboard.socket().sent, ['status']);
  assert.deepEqual(writes, []);

  dashboard.frame(status(1));
  assertMethod(dashboard, 1, true);
  dashboard.frame(status(1, { drs_extraction: true, drs_dose: 4 }));
  dashboard.frame(status(1, { drs_extraction: false, drs_dose: 19.5 }));
  dashboard.frame({ grams: 0, drs: { enabled: 1, mode: 1, extract: 1, dose: 5 } });
  dashboard.frame({ grams: 0, drs: { enabled: 1, mode: 1, extract: 0, dose: 19.5 } });
  assert.deepEqual(dashboard.idleDoses, [[1, 19.5], [1, 19.5]]);
  dashboard.frame(status(1));
  dashboard.frame(status(2, { timer_running: true }));
  assertMethod(dashboard, 1, true);
  assert.equal(dashboard.get('timer-action').textContent, 'Tare & start');
  const cachedEspresso = openDashboard(storage);
  assertMethod(cachedEspresso, 1, false);
  assert.deepEqual(cachedEspresso.socket().sent, []);
  assert.deepEqual(writes, [[key, '1']]);
  dashboard.get('mode-pour').dispatchEvent(new Event('click'));
  assert.deepEqual(dashboard.socket().sent, ['status', 'drs pour']);
  assert.equal(values.get(key), '1');
  const previous = dashboard.socket();
  dashboard.close();
  assertMethod(dashboard, 1, false);
  dashboard.reconnect();
  dashboard.frame(status(0), previous);
  assertMethod(dashboard, 1, false);
  assert.deepEqual(dashboard.socket().sent, ['status']);

  dashboard.frame({ grams: 15, ms: 500, drs: { enabled: 1, mode: 0, extract: 0, start: 'idle', shot_id: 0, phase: 0 } });
  assertMethod(dashboard, 0, true);
  assert.deepEqual(writes, [[key, '1'], [key, '0']]);
  assert.ok(dashboard.socket().sent.every(command => command === 'status'));
  dashboard.get('view-practice').dispatchEvent(new Event('click'));
  assert.equal(dashboard.get('view-practice').getAttribute('aria-pressed'), 'true');
  dashboard.frame(status(0, { drs_start: 'awaiting_water', timer_seconds: 24 }));
  assert.equal(dashboard.get('timer-action').textContent, 'Stop');
  assert.deepEqual(writes, [[key, '1'], [key, '0']]);
  const reloaded = openDashboard(storage);
  assertMethod(reloaded, 0, false);
  assert.equal(reloaded.get('practice-target-controls').hidden, true);
  assert.equal(reloaded.get('recipe-guide').hidden, true);
  assert.notEqual(reloaded.get('timer-action').textContent, 'Stop');
  assert.deepEqual(reloaded.socket().sent, []);
  reloaded.open();
  assertMethod(reloaded, 0, false);
  reloaded.frame(status(1));
  assertMethod(reloaded, 1, true);
  assert.deepEqual(reloaded.socket().sent, ['status']);
  assert.deepEqual(writes, [[key, '1'], [key, '0'], [key, '1']]);

  for (const cached of ['2', '"1"']) {
    values.set(key, cached);
    assertMethod(openDashboard(storage), null, false);
  }
  const denied = openDashboard({
    getItem() { throw new Error('Storage unavailable'); },
    setItem() { throw new Error('Storage unavailable'); },
  });
  assertMethod(denied, null, false);
  denied.open();
  denied.frame(status(0));
  assertMethod(denied, 0, true);
  denied.close();
  assertMethod(denied, 0, false);
  assert.deepEqual(denied.socket().sent, ['status']);
}

checkBoot(true).then(() => checkBoot(false)).then(checkBrewMethodStartup).then(() => {
  console.log('SofronioDRS dashboard startup checks passed');
}, error => { console.error(error); process.exitCode = 1; });
