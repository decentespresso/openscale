const assert = require('node:assert/strict');
const { webcrypto } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

const readAsset = name => readFileSync(join(__dirname, 'assets', name), 'utf8');
const html = readAsset('index.html');
assert.match(html, /id="brewing-modes"[\s\S]+id="drs-readout"/);
assert.doesNotMatch(html, /id="(?:shot-history-live|shot-detail)"/);
assert.doesNotMatch(html, /id="flow-target-(?:settings|enabled|value|tolerance|preview)"/);
assert.doesNotMatch(html, /id="pour-target-(?:below|above)"/);
assert.doesNotMatch(html, /id="(?:drs-targets|drs-targets-form|open-drs-targets)"/);
assert.match(html, /<fieldset id="weight-target-controls"/);
assert.match(html, /id="shot-back-live" hidden>Back to live/);
const scriptList = html.match(/const scripts = \[([^\]]+)\]/)[1];
assert.deepEqual([...scriptList.matchAll(/'([^']+\.js)'/g)].map(([, name]) => name),
  ['chart.js', 'recording.js', 'confirmation.js', 'history.js', 'trace-file.js', 'history-panel.js', 'device-transfer.js',
    'ghost.js', 'recipes.js', 'recipe-panel.js', 'drs-targets.js', 'flow-practice.js', 'brew-tools.js', 'recipe-guide.js', 'app.js']);
assert.match(html, /<script src="\.\/theme\.js"><\/script>\s*<link rel="stylesheet"/);
assert.doesNotMatch(html, /(?:src|href)="[^"]*\/shared\//);
assert.match(html, /<button type="button" id="theme-toggle"/);
assert.doesNotMatch(html, /id="(?:drs-use-saved-recipe|recipe-use-saved|recipe-send|recipe-go-to-brew)"/);
assert.match(html, /id="recipe-use"[^>]+disabled>Use recipe</);
assert.match(html, /id="recipe-save"[^>]+hidden>Save in browser</);
const elements = Object.fromEntries(Array.from(html.matchAll(/id="([^"]+)"/g),
  ([, id]) => [id, {
    classList: { toggle() {} },
    style: { setProperty() {} },
    attributes: new Map(),
    setAttribute(name, value) { this.attributes.set(name, value); },
    removeAttribute(name) { this.attributes.delete(name); },
    getAttribute(name) { return this.attributes.get(name) ?? null; },
    addEventListener(type, handler) { this[type] = handler; },
    hidePopover() {},
    showPopover() {},
    showModal() { this.open = true; },
    close() { this.open = false; },
    append(child) {
      child.parentElement = this;
      if (child.tagName === 'OPTION') this.options = [...(this.options ?? []), child];
    },
    focus() {},
  }]));
elements['recipe-action'].parentElement = elements['recipe-guide'];
const buttons = Array.from(html.matchAll(/<button[^>]*data-command="([^"]+)"[^>]*id="([^"]+)"/g),
  ([, command, id]) => Object.assign(elements[id], { dataset: { command } }));
const timerAction = elements['timer-action'];

let socket;
let chart;
let probeCalls = 0;
let brewMode = 'free';
let selectedRecipe = null;
let supportsIdleRecipeSwitch = false;
let guideChange;
let modeChecks = 0;
const scheduled = [];
const downloads = [];
const historyWrites = [];
const targetSettings = new Map();
let file;
class WebSocket {
  static OPEN = 1;
  readyState = WebSocket.OPEN;
  handlers = {};
  sent = [];
  constructor(url) { this.url = url; socket = this; }
  addEventListener(type, handler) { this.handlers[type] = handler; }
  send(command) { this.sent.push(command); }
}

const document = {
  getElementById(id) { return elements[id]; },
  addEventListener() {},
  dispatchEvent() {},
  querySelectorAll() { return buttons; },
  body: { append() {} },
  createElement(tag) {
    if (tag === 'option') return { tagName: 'OPTION' };
    assert.equal(tag, 'a');
    return { click() { downloads.push({ name: this.download, ...file }); }, remove() {} };
  },
};
const sources = ['recording.js', 'trace-file.js', 'history-panel.js', 'recipes.js', 'drs-targets.js', 'flow-practice.js',
  'brew-tools.js', 'recipe-guide.js', 'app.js'].map(readAsset);
let deviceSteps = null;
const traceFile = runInNewContext([...sources, '({ readDrsTraceFile, drsExportCsv, drsSavedTargets, makeDrsTargets })'].join('\n'), {
  document,
  Event,
  CustomEvent,
  crypto: webcrypto,
  makeDrsHistory() {
    return {
      async save(shot, traceId) {
        historyWrites.push({ shot: structuredClone(shot), traceId });
        return { traceId };
      },
    };
  },
  window: { renderDrsCharts(shot) { chart = shot; }, localStorage: {
    getItem: key => targetSettings.get(key) ?? null,
    setItem: (key, value) => targetSettings.set(key, value),
  } },
  drsProbeOnConnect() { probeCalls++; },
  drsProbeOnClose() {},
  drsSelectedRecipeName: () => selectedRecipe,
  drsConfirmedRecipe: () => null,
  drsSelectedRecipeSteps: () => deviceSteps,
  drsSelectedRecipePlan: () => null,
  drsRefreshDevice: async () => null,
  drsScaleGuideMode: () => selectedRecipe ? 'recipe' : 'free',
  drsDeviceCanApply: () => true,
  drsDeviceSupportsIdleRecipeSwitch: () => supportsIdleRecipeSwitch,
  drsTransfer: choice => guideChange(choice),
  async drsReadBrewMode() { modeChecks++; return brewMode; },
  location: { protocol: 'http:', host: 'hds.local' },
  WebSocket,
  setTimeout(callback, delay) { scheduled.push({ callback, delay }); return scheduled.length; },
  clearTimeout(handle) { if (handle) scheduled[handle - 1].callback = () => {}; },
  Blob: class { constructor(parts, { type }) { this.body = parts.join(''); this.type = type; } },
  URL: { createObjectURL(blob) { file = blob; return 'blob:test'; }, revokeObjectURL() {} },
});

const frame = value => socket.handlers.message({ data: JSON.stringify(value) });
const pourButton = elements['mode-pour'];
const espressoButton = elements['mode-espresso'];
const workflowRegion = elements['workflow-region'];
assert.equal(socket.url, 'ws://hds.local/snapshot');
socket.handlers.open();
assert.equal(probeCalls, 1);
frame({ type: 'status', drs_enabled: false, grams: 10, drs_weight: 99 });
assert.ok(buttons.every(button => button.disabled));
assert.equal(elements['shot-back-live'].hidden, true);
assert.equal(elements.extraction.textContent, 'DRS unavailable');
assert.equal(elements['weight-value'].textContent, '10.0');
assert.equal(chart, null);
assert.equal(elements['export-json'].disabled, true);
buttons.forEach(button => button.click());
assert.equal(espressoButton.disabled, true);
espressoButton.click();
assert.deepEqual(socket.sent, ['status']);

frame({ type: 'status', drs_enabled: true, drs_weight: 38, grams: 32 });
assert.equal(buttons.length, 3);
assert.ok(buttons.every(button => button.disabled === (button === timerAction)));
timerAction.click();
assert.deepEqual(socket.sent, ['status']);
assert.equal(elements['weight-value'].textContent, '38.0');
assert.equal(elements.extraction.textContent, 'Enable extraction');
assert.equal(pourButton.getAttribute('aria-pressed'), 'true');
espressoButton.click();
assert.equal(socket.sent.at(-1), 'drs espresso');
assert.equal(espressoButton.getAttribute('aria-pressed'), 'false');
assert.equal(workflowRegion.inert, false);
frame({ grams: 30, drs: { enabled: 1, weight: 32.1, extract: 1, mode: 1, flow: 2.3, ratio: 1.8, dose: 18, timer: 12, trun: 1 } });
assert.equal(espressoButton.getAttribute('aria-pressed'), 'true');
assert.equal(workflowRegion.inert, true);
assert.equal(elements['weight-value'].textContent, '32.1');
assert.equal(elements['weight-value'].getAttribute('data-target'), null);
assert.equal(elements.timer.textContent, '12s');
assert.equal(elements.extraction.textContent, 'Disable extraction');
assert.equal(timerAction.textContent, 'Stop');
assert.equal(elements['rearm-espresso'].hidden, true);
espressoButton.click();
pourButton.click();
buttons.forEach(button => button.click());
timerAction.click();
assert.deepEqual(socket.sent.slice(1), ['drs espresso', 'drs pour', 'drs toggle', 'drs tare', 'drs timer stop']);
assert.equal(chart, null);

const initial = { id: 0, phase: 0 };
const metadata = {
  id: 12, phase: 1, mode: 1, dose_g: 18, origin_ms: 1000,
  timer_start_ms: 0, first_drop_ms: null, precision: 2, result: null,
};
const finished = { weight_g: 37.1, timer_seconds: 29, ratio: 2.06, average_flow_g_s: 1.28, peak_flow_g_s: 2.1 };
const status = shot => frame({ type: 'status', drs_enabled: true, drs_shot: shot, interval_ms: 500 });
const sample = (id, phase, timestamp, weight = 23, flow = 2, now = timestamp, mode = 1, running = phase === 1 || phase === 2) =>
  frame({ grams: 99, ms: now,
    drs: { enabled: 1, extract: 1, mode, weight, flow, shot_id: id, phase, sample_ms: timestamp, trun: Number(running) },
  });
status(initial);
const sentBefore = socket.sent.length;
sample(12, 1, 1100, 0);
sample(12, 1, 1100, 0);
assert.equal(socket.sent.length, sentBefore + 1);
status(metadata);
assert.equal(elements['shot-status'].textContent, 'Waiting for first drop');
assert.equal(chart.samples.length, 1);
assert.equal(chart.samples[0].timer_elapsed_ms, 100);
const brewing = { ...metadata, phase: 2, first_drop_ms: 316 };
sample(12, 2, 1450);
status(metadata);
assert.equal(chart.phase, 2);
status(brewing);
assert.equal(chart.first_drop_ms, 316);
sample(12, 2, 1500, 30);
sample(12, 3, null, -60);
assert.equal(socket.sent.length, sentBefore + 3);
assert.equal(elements['export-csv'].disabled, true);
status({ ...brewing, phase: 3, result: finished });
assert.equal(elements['shot-status'].textContent, 'Shot complete');
assert.equal(timerAction.textContent, 'Start');
assert.equal(elements['rearm-espresso'].hidden, false);
elements['rearm-espresso'].click();
assert.equal(socket.sent.at(-1), 'drs timer zero');
assert.equal(elements['shot-result-weight'].textContent, '37.10 g');
assert.equal(elements['shot-result-detail'].textContent, ' | 29s | 1:2.06');
assert.equal(elements['shot-result-flow'].textContent, 'Avg 1.28 g/s | Peak 2.10 g/s');
assert.equal(elements['shot-result-weight'].getAttribute('data-target'), null);
assert.equal(elements['shot-result-target'].hidden, true);
assert.equal(chart.samples.at(-1).weight_g, 30);
assert.equal(elements['export-csv'].disabled, false);
elements['export-json'].click();
assert.equal(downloads[0].name, 'drs-shot-12.json');
assert.equal(downloads[0].type, 'application/json');
const saved = JSON.parse(downloads[0].body);
assert.equal(saved.format, 'openscale.drs-shot/v2');
assert.match(saved.trace_id, /^[0-9a-f]{32}$/);
assert.equal(historyWrites[0].traceId, saved.trace_id);
status({ ...brewing, phase: 3, result: finished });
assert.equal(historyWrites.length, 1);
const imported = traceFile.readDrsTraceFile(downloads[0].body);
assert.equal(imported.traceId, saved.trace_id);
assert.equal(imported.shot.samples.at(-1).weight_g, 30);
assert.equal(imported.shot.result.weight_g, finished.weight_g);
const { trace_id: unusedTraceId, ...legacyTrace } = saved;
const legacyId = traceFile.readDrsTraceFile(JSON.stringify(legacyTrace)).traceId;
assert.match(legacyId, /^legacy-[0-9a-f]{16}$/);
assert.equal(traceFile.readDrsTraceFile(JSON.stringify(legacyTrace, null, 2)).traceId, legacyId);
assert.throws(() => traceFile.readDrsTraceFile(JSON.stringify({ ...legacyTrace, samples: [] })));
assert.throws(() => traceFile.readDrsTraceFile(JSON.stringify({ ...legacyTrace, trace_id: 'broken' })));
assert.throws(() => traceFile.readDrsTraceFile(JSON.stringify({ ...legacyTrace, samples: [...legacyTrace.samples, null] })));
assert.equal(saved.timer_start_ms, 0);
assert.equal(saved.first_drop_ms, 316);
assert.equal(saved.partial, false);
assert.deepEqual(saved.result, finished);
assert.deepEqual(saved.samples.map(point => point.weight_g), [0, 23, 30]);
assert.deepEqual(saved.samples.map(point => point.timer_elapsed_ms), [100, 450, 500]);
assert.equal(saved.samples.some(point => Object.hasOwn(point, 'elapsed_ms')), false);
assert.equal(saved.samples.some(point => Object.hasOwn(point, 'timestamp')), false);
elements['export-csv'].click();
assert.equal(downloads[1].name, 'drs-shot-12.csv');
assert.match(downloads[1].type, /^text\/csv/);
const [head, ...rows] = downloads[1].body.trim().split('\r\n');
const header = head.split(',');
const record = Object.fromEntries(rows.at(-1).split(',').map((value, index) => [header[index], value]));
assert.equal(record.partial, 'false');
assert.equal(record.final_weight_g, '37.1');
assert.equal(record.final_timer_seconds, '29');
assert.equal(record.weight_g, '30');
assert.equal(record.first_drop_ms, '316');
assert.equal(record.timer_elapsed_ms, '500');
assert.ok(!header.includes('elapsed_ms'));
assert.equal(header.at(-1), 'trace_id');
assert.equal(record.trace_id, saved.trace_id);
const importedCsv = traceFile.readDrsTraceFile(downloads[1].body);
assert.equal(importedCsv.traceId, imported.traceId);
assert.deepEqual(JSON.parse(JSON.stringify(importedCsv.shot)), JSON.parse(JSON.stringify(imported.shot)));
const legacyCsv = traceFile.drsExportCsv(legacyTrace);
assert.equal(traceFile.readDrsTraceFile(legacyCsv).traceId, legacyId);
assert.equal(traceFile.readDrsTraceFile('\uFEFF' + legacyCsv.replaceAll('\r\n', '\n')).traceId, legacyId);
assert.throws(() => traceFile.readDrsTraceFile('name,value\r\nexample,42\r\n'));
assert.throws(() => traceFile.readDrsTraceFile([head, rows[0], rows[1].replace(/^12,/, '13,')].join('\r\n')));

sample(0, 0, null);
sample(13, 1, 1700, 0);
status({ ...metadata, id: 13, origin_ms: 1600 });
assert.equal(elements['export-json'].disabled, true);
sample(0, 0, null);
status(initial);
assert.equal(chart.id, 12);
assert.equal(elements['export-json'].disabled, false);

const wrapped = { ...metadata, id: 14, phase: 2, origin_ms: 0xfffffe00, first_drop_ms: 200, timer_start_ms: 200 };
sample(14, 2, 0xffffff00);
status(wrapped);
sample(14, 2, 0xffffff30);
const prior = socket;
socket.handlers.close();
assert.ok(buttons.every(button => button.disabled));
assert.equal(chart.partial, true);
scheduled.find(task => task.delay === 2000).callback();
assert.notEqual(prior, socket);
socket.handlers.open();
status(wrapped);
sample(14, 2, 100);
prior.handlers.message({ data: JSON.stringify({ grams: 50 }) });
assert.equal(chart.samples.length, 3);
assert.deepEqual(Array.from(chart.samples, point => point.timer_elapsed_ms), [56, 104, 412]);
assert.deepEqual(Array.from(chart.samples, point => point.segment), [0, 0, 1]);
status({ ...wrapped, phase: 3, result: finished });
assert.equal(elements['shot-status'].textContent, 'Partial recording');
elements['export-json'].click();
const partial = JSON.parse(downloads.at(-1).body);
assert.equal(partial.partial, true);
assert.equal(partial.timer_start_ms, partial.first_drop_ms);
assert.deepEqual(partial.samples.map(point => point.segment), [0, 0, 1]);
assert.deepEqual(partial.samples.map(point => point.timer_elapsed_ms), [56, 104, 412]);

socket.handlers.close();
scheduled.findLast(task => task.delay === 2000).callback();
socket.handlers.open();
status({ ...wrapped, id: 15, phase: 3, result: { ...finished, timer_seconds: 67 } });
assert.equal(chart.id, 15);
assert.equal(chart.samples.length, 0);
assert.equal(elements['shot-status'].textContent, 'No curve recorded');
assert.equal(elements['shot-result-detail'].textContent, ' | 1:07 | 1:2.06');
assert.equal(elements['export-csv'].disabled, true);
assert.equal(elements['export-json'].disabled, true);

sample(16, 2, 220);
status({ ...wrapped, id: 16, origin_ms: 10 });
assert.equal(chart.samples.length, 1);
socket.handlers.close();
scheduled.findLast(task => task.delay === 2000).callback();
socket.handlers.open();
status({ ...wrapped, id: 16, origin_ms: 1000 });
sample(16, 2, 1200);
assert.equal(chart.partial, true);
assert.deepEqual(Array.from(chart.samples, point => point.timer_elapsed_ms), [0]);

sample(0, 0, null);
status(initial);
sample(17, 2, 3200);
const late = { ...brewing, id: 17 };
status(late);
assert.equal(chart.partial, true);
const beforeRetry = socket.sent.length;
sample(17, 3, null, -60, 0, 3300);
sample(17, 3, null, -60, 0, 3800);
assert.equal(socket.sent.length, beforeRetry + 1);
sample(17, 3, null, -60, 0, 4300);
sample(17, 3, null, -60, 0, 6000);
assert.equal(socket.sent.length, beforeRetry + 2);
status({ ...late, phase: 3, result: finished });
assert.equal(elements['export-json'].disabled, false);

const targetShot = { ...brewing, id: 18, origin_ms: 7000, target_g: 36, target_min_g: 34 };
const liveWeight = elements['weight-value'];
const liveTarget = elements['target-status'];
const liveProgress = elements['target-progress'];
const heldWeight = elements['shot-result-weight'];
const heldTarget = elements['shot-result-target'];
const heldRange = elements['shot-result-range'];
sample(18, 2, 7100, 33.99);
status(targetShot);
assert.equal(liveWeight.textContent, '33.99');
assert.equal(liveWeight.getAttribute('data-target'), 'below');
assert.equal(liveTarget.textContent, 'Target 36.00 g | 2.01 g under');
assert.equal(liveProgress.hidden, false);
assert.equal(liveProgress.value, 33.99 / 36);
assert.equal(liveProgress.getAttribute('data-target'), 'below');
sample(18, 2, 7200, 34);
assert.equal(liveWeight.getAttribute('data-target'), 'in-range');
assert.equal(liveTarget.textContent, 'Target 36.00 g | In range');
assert.equal(liveProgress.getAttribute('data-target'), 'in-range');
sample(18, 2, 7300, 36);
assert.equal(liveWeight.getAttribute('data-target'), 'in-range');
sample(18, 2, 7400, 36.01);
assert.equal(liveWeight.getAttribute('data-target'), 'above');
assert.equal(liveTarget.textContent, 'Target 36.00 g | 0.01 g over');
assert.equal(liveProgress.value, 1);
assert.equal(liveProgress.getAttribute('data-target'), 'above');
sample(18, 3, null, -60, 0, 7500);
status({ ...targetShot, phase: 3, result: finished });
assert.equal(liveWeight.getAttribute('data-target'), null);
assert.equal(liveTarget.textContent, '');
assert.equal(liveProgress.hidden, true);
assert.equal(heldWeight.getAttribute('data-target'), 'above');
assert.equal(heldTarget.textContent, 'Target 36.00 g');
assert.equal(heldTarget.hidden, false);
assert.equal(heldRange.textContent, '1.10 g over');
assert.equal(heldRange.hidden, false);
sample(18, 3, null, 0, 0, 7600);
assert.equal(heldWeight.textContent, '37.10 g');
assert.equal(heldWeight.getAttribute('data-target'), 'above');
elements['export-json'].click();
assert.equal(Object.hasOwn(JSON.parse(downloads.at(-1).body), 'target_g'), false);

sample(19, 2, 7800, 39, 2, 7800, 0);
status({ ...targetShot, id: 19, mode: 0 });
assert.equal(liveWeight.textContent, '39.0');
assert.equal(liveWeight.getAttribute('data-target'), null);
assert.equal(liveTarget.textContent, '');
sample(20, 2, 8000, 23.7);
const noTargetShot = { ...targetShot, id: 20, target_g: null, target_min_g: null };
status(noTargetShot);
assert.equal(liveWeight.getAttribute('data-target'), null);
assert.equal(liveTarget.textContent, 'No target set');
sample(20, 3, null, 0);
status({ ...noTargetShot, phase: 3, result: { ...finished, weight_g: 23.7 } });
assert.equal(heldWeight.getAttribute('data-target'), null);
assert.equal(heldTarget.textContent, 'No target set');
assert.equal(heldTarget.hidden, false);
assert.equal(heldRange.hidden, true);

socket.handlers.close();
scheduled.findLast(task => task.delay === 2000).callback();
socket.handlers.open();
const awaitingDrop = { ...metadata, id: 30, origin_ms: 9000, timer_start_ms: null };
status(awaitingDrop);
sample(30, 1, 9100, 0, 0, 9100, 1, false);
sample(30, 1, 14900, 0, 0, 14900, 1, false);
assert.equal(elements['shot-status'].textContent, 'Waiting for first drop');
assert.equal(chart.samples.length, 0);
assert.equal(chart.partial, false);
socket.handlers.close();
scheduled.findLast(task => task.delay === 2000).callback();
socket.handlers.open();
status(awaitingDrop);
assert.equal(chart.partial, false);
sample(30, 2, 14950, 0);
sample(30, 2, 15000, 0.5);
status(awaitingDrop);
assert.equal(chart.samples[0].timer_elapsed_ms, null);
const onDrop = { ...awaitingDrop, phase: 2, timer_start_ms: 6000, first_drop_ms: 6000 };
status(onDrop);
assert.equal(chart.samples.length, 1);
assert.equal(chart.samples[0].timer_elapsed_ms, 0);
assert.equal(chart.partial, false);
sample(30, 2, 15500, 1.5);
status({ ...onDrop, phase: 3, result: finished });
assert.equal(elements['shot-status'].textContent, 'Shot complete');
elements['export-json'].click();
const dropExport = JSON.parse(downloads.at(-1).body);
assert.equal(dropExport.format, 'openscale.drs-shot/v2');
assert.equal(dropExport.timer_start_ms, 6000);
assert.equal(dropExport.first_drop_ms, 6000);
assert.equal(dropExport.partial, false);
assert.deepEqual(dropExport.result, finished);
assert.deepEqual(dropExport.samples.map(point => point.timer_elapsed_ms), [0, 500]);
assert.deepEqual(dropExport.samples.map(point => point.weight_g), [0.5, 1.5]);
elements['export-csv'].click();
const [timerHeader, ...timerRows] = downloads.at(-1).body.trim().split('\r\n');
const timerColumn = timerHeader.split(',').indexOf('timer_elapsed_ms');
assert.deepEqual(timerRows.map(row => row.split(',')[timerColumn]), ['0', '500']);

const manual = { ...awaitingDrop, id: 31, origin_ms: 16000 };
sample(31, 1, 16100, 0, 0, 16100, 1, false);
status(manual);
const sentBeforeManual = socket.sent.length;
sample(31, 1, 16500, 0);
assert.equal(socket.sent.length, sentBeforeManual + 1);
status(manual);
assert.equal(chart.samples.length, 1);
assert.equal(chart.samples[0].timer_elapsed_ms, null);
status({ ...manual, timer_start_ms: 500 });
assert.equal(chart.samples[0].timer_elapsed_ms, 0);
sample(31, 2, 16800, 0.5);
status({ ...manual, phase: 2, timer_start_ms: 500, first_drop_ms: 800 });
assert.deepEqual(Array.from(chart.samples, point => point.timer_elapsed_ms), [0, 300]);
assert.equal(chart.first_drop_ms - chart.timer_start_ms, 300);

const themeKey = 'hds-web-theme-v1';
const saveTheme = preference => JSON.stringify({ version: 1, preference });
function mountTheme(saved = new Map(), storageBlocked = false) {
  const root = { dataset: {} };
  const media = Object.assign(new EventTarget(), { matches: false });
  const attributes = new Map();
  const toggle = Object.assign(new EventTarget(), {
    setAttribute(name, value) { attributes.set(name, value); },
  });
  const doc = Object.assign(new EventTarget(), {
    documentElement: root,
    getElementById(id) { assert.equal(id, 'theme-toggle'); return toggle; },
  });
  const win = new EventTarget();
  runInNewContext(readAsset('theme.js'), {
    document: doc,
    window: win,
    matchMedia(query) { assert.equal(query, '(prefers-color-scheme: dark)'); return media; },
    localStorage: {
      getItem(key) { if (storageBlocked) throw Error(); return saved.get(key) ?? null; },
      setItem(key, value) { if (storageBlocked) throw Error(); saved.set(key, value); },
    },
  });
  return { root, media, toggle, attributes, doc, win, saved };
}

const theme = mountTheme();
assert.deepEqual(theme.root.dataset, { themePreference: 'system', theme: 'light' });
theme.doc.dispatchEvent(new Event('DOMContentLoaded'));
assert.equal(theme.attributes.get('aria-pressed'), 'false');
assert.equal(theme.toggle.title, 'System theme; switch to dark theme');
theme.media.matches = true;
theme.media.dispatchEvent(new Event('change'));
assert.equal(theme.root.dataset.theme, 'dark');
assert.equal(theme.attributes.get('aria-pressed'), 'true');
theme.toggle.dispatchEvent(new Event('click'));
assert.equal(theme.saved.get(themeKey), saveTheme('light'));
assert.equal(theme.root.dataset.theme, 'light');
assert.equal(mountTheme(theme.saved).root.dataset.themePreference, 'light');
theme.toggle.dispatchEvent(new Event('click'));
assert.equal(theme.saved.get(themeKey), saveTheme('dark'));
theme.media.matches = false;
theme.media.dispatchEvent(new Event('change'));
assert.deepEqual(theme.root.dataset, { themePreference: 'dark', theme: 'dark' });
theme.saved.delete(themeKey);
theme.win.dispatchEvent(Object.assign(new Event('storage'), { key: themeKey }));
assert.equal(theme.attributes.get('aria-pressed'), 'false');
assert.deepEqual(theme.root.dataset, { themePreference: 'system', theme: 'light' });
const legacy = mountTheme(new Map([[themeKey, '{'], ['hds-custom-build-theme-v1', saveTheme('dark')]]));
assert.equal(legacy.root.dataset.theme, 'dark');
const blocked = mountTheme(new Map(), true);
blocked.doc.dispatchEvent(new Event('DOMContentLoaded'));
blocked.toggle.dispatchEvent(new Event('click'));
assert.equal(blocked.root.dataset.theme, 'dark');
assert.equal(blocked.saved.size, 0);
async function checkDeviceGuidance() {
  const choiceKey = 'openscale.drs-active-brew/v1';
  const storage = new Map();
  const timers = new Map();
  const posts = [];
  const free = { version: 2, mode: 'free' };
  const custom = { version: 2, mode: 'custom' };
  const ghost = { version: 2, mode: 'ghost', ghost: { name: 'Measured', start_s: 0, weights_dg: [0, 40] } };
  const recipe = { version: 2, mode: 'recipe', recipe: {
    name: 'Test pour', dose_dg: 160, timing: 'weight', steps: [{ target_dg: 500, seconds: 0 }],
  } };
  const idle = { version: 2, device_id: 'scale-A', boot_id: 1, ready: true, mode: 'free', name: null,
    id: 0, state: 'idle', custom_recipe: null };
  let state = { version: 1, slots: [null, null, null] };
  let rejectBusy = false;
  let timerId = 0;
  const byId = Object.fromEntries(['drs-settings', 'drs-restore-ghost', 'drs-brew-status'].map(id => [id, {
    addEventListener(type, handler) { this[type] = handler; },
    hidePopover() {},
  }]));
  const restoreGhost = byId['drs-restore-ghost'];
  const json = (body, status = 200) => ({ ok: status < 300, status, json: async () => body });
  const tick = () => new Promise(resolve => setImmediate(resolve));
  const runTimer = expected => {
    const [handle, { callback, delay }] = timers.entries().next().value;
    assert.equal(delay, expected);
    timers.delete(handle);
    callback();
  };
  const source = [readAsset('recording.js'), readAsset('history-panel.js'), readAsset('device-transfer.js'), readAsset('recipes.js'),
    '({ drsProbeOnConnect, drsProbeOnClose, drsReadBrewMode, drsDeviceAvailable, drsRecipeDeviceIssue, drsRecipeNeedsRefresh, drsRefreshDevice, drsTransfer })'].join('\n');
  const device = runInNewContext(source, {
    window: { localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
    } }, document: Object.assign(new EventTarget(), { getElementById: id => byId[id] }), Event, AbortSignal,
    performance: { now: () => 0 },
    setTimeout(callback, delay) { timers.set(++timerId, { callback, delay }); return timerId; },
    clearTimeout(handle) { timers.delete(handle); },
    async fetch(url, options) {
      assert.equal(url, '/api/drs/brew-config');
      if (options.method !== 'POST') return json(state, state.httpStatus ?? 200);
      const choice = JSON.parse(options.body);
      posts.push({ device: options.headers['X-HDS-Device-ID'], choice });
      if (rejectBusy) return json({}, 409);
      state = { ...state, id: state.id + 1, state: 'pending', ready: false };
      return json({ id: state.id }, 202);
    },
  });
  const reconnect = next => {
    device.drsProbeOnClose();
    state = next;
    return device.drsProbeOnConnect();
  };
  const applied = () => {
    const choice = posts.at(-1).choice;
    const stored = choice.mode === 'recipe' ? choice.recipe.name : state.custom_recipe;
    const mode = choice.mode === 'custom' ? 'recipe' : choice.mode;
    const name = mode === 'recipe' ? stored : (choice.ghost?.name ?? null);
    state = { ...state, ready: true, state: 'applied', mode, name, custom_recipe: stored };
    runTimer(400);
  };

  assert.match(device.drsRecipeDeviceIssue(), /Connect to the scale/);
  const firstProbe = device.drsProbeOnConnect();
  assert.match(device.drsRecipeDeviceIssue(), /Checking scale guidance/);
  await firstProbe;
  assert.equal(device.drsDeviceAvailable(), false);
  assert.match(device.drsRecipeDeviceIssue(), /firmware does not support/);
  assert.equal(timers.size, 0);
  assert.deepEqual(posts, []);
  storage.set(choiceKey, JSON.stringify({ deviceId: 'scale-A', bootId: 1, choice: ghost }));
  const reboot = { ...idle, boot_id: 2, custom_recipe: 'Stored on device' };
  await reconnect({ httpStatus: 503 });
  assert.equal(device.drsDeviceAvailable(), false);
  assert.match(device.drsRecipeDeviceIssue(), /Cannot read scale status/);
  assert.ok(device.drsRecipeNeedsRefresh());
  runTimer(500);
  await tick();
  state = reboot;
  runTimer(1000);
  await tick();
  assert.equal(device.drsDeviceAvailable(), true);
  assert.equal(device.drsRecipeDeviceIssue(), '');
  state = { ...reboot, ready: false };
  await device.drsRefreshDevice();
  assert.match(device.drsRecipeDeviceIssue(), /scale is busy/);
  assert.ok(device.drsRecipeNeedsRefresh());
  state = { ...reboot, state: 'pending', ready: false };
  await device.drsRefreshDevice();
  assert.match(device.drsRecipeDeviceIssue(), /in progress/);
  state = reboot;
  await device.drsRefreshDevice();
  assert.equal(device.drsRecipeDeviceIssue(), '');
  assert.equal(device.drsRecipeNeedsRefresh(), false);
  assert.equal(timers.size, 0);
  assert.deepEqual(posts, []);
  assert.equal(restoreGhost.hidden, false);
  const activate = device.drsTransfer(custom);
  await tick();
  assert.deepEqual(posts, [{ device: 'scale-A', choice: custom }]);
  applied();
  await activate;
  assert.equal(restoreGhost.hidden, true);
  assert.equal(JSON.parse(storage.get(choiceKey)).bootId, 1);

  const apply = device.drsTransfer(recipe);
  await tick();
  assert.deepEqual(posts.at(-1), { device: 'scale-A', choice: recipe });
  applied();
  await apply;
  assert.equal(state.custom_recipe, recipe.recipe.name);
  assert.deepEqual(JSON.parse(storage.get(choiceKey)).choice, ghost);

  rejectBusy = true;
  await assert.rejects(device.drsTransfer(free), /busy/);
  assert.equal(storage.has(choiceKey), true);
  assert.equal(state.mode, 'recipe');
  rejectBusy = false;
  const clear = device.drsTransfer(free);
  await tick();
  assert.deepEqual(posts.at(-1), { device: 'scale-A', choice: free });
  assert.equal(storage.has(choiceKey), true);
  applied();
  await clear;
  assert.equal(restoreGhost.hidden, false);
  assert.deepEqual(JSON.parse(storage.get(choiceKey)).choice, ghost);
  assert.equal(state.custom_recipe, recipe.recipe.name);

  const beforeReconnect = posts.length;
  await reconnect({ ...reboot, boot_id: 3, device_id: 'scale-B' });
  assert.equal(restoreGhost.hidden, true);
  await reconnect({ ...reboot, boot_id: 3 });
  assert.equal(restoreGhost.hidden, false);
  assert.equal(posts.length, beforeReconnect);
  state = { ...state, mode: 'recipe', name: state.custom_recipe };
  await restoreGhost.click();
  assert.equal(posts.length, beforeReconnect);
  assert.match(byId['drs-brew-status'].textContent, /Select Free brewing/);
  state = { ...state, mode: 'free', name: null };
  byId['drs-settings'].toggle({ newState: 'open' });
  await tick();
  const restore = restoreGhost.click();
  await tick();
  assert.deepEqual(posts.at(-1), { device: 'scale-A', choice: ghost });
  assert.equal(JSON.parse(storage.get(choiceKey)).bootId, 1);
  applied();
  await restore;
  assert.deepEqual(JSON.parse(storage.get(choiceKey)), { deviceId: 'scale-A', bootId: 3, choice: ghost });
  await reconnect({ ...reboot, boot_id: 4 });
  assert.equal(posts.length, beforeReconnect + 1);
  assert.equal(restoreGhost.hidden, false);

  await reconnect({ httpStatus: 404 });
  assert.equal(timers.size, 0);
  assert.equal(await device.drsReadBrewMode(), 'free');
  await reconnect({ httpStatus: 503 });
  assert.equal(await device.drsReadBrewMode(), null);
  for (const delay of [500, 1000, 2000]) { runTimer(delay); await tick(); }
  assert.equal(timers.size, 0);
  await reconnect({ httpStatus: 503 });
  assert.equal(timers.size, 1);
  await reconnect({ ...idle, mode: 'ghost' });
  assert.equal(timers.size, 0);
  assert.equal(await device.drsReadBrewMode(), 'ghost');
  state = { httpStatus: 404 };
  assert.equal(await device.drsReadBrewMode(), null);
}

async function checkBrewTools() {
  const settle = () => new Promise(resolve => setImmediate(resolve));
  const weightControls = elements['weight-target-controls'];
  const weightEnabled = elements['pour-target-enabled'];
  const ratio = elements['pour-target-ratio'];
  const tolerance = elements['pour-target-tolerance'];
  const preview = elements['pour-target-preview'];
  frame({ type: 'status', drs_enabled: true, drs_mode: 0, drs_extraction: false, timer_running: false });
  assert.equal(weightControls.hidden, false);
  assert.equal(ratio.value, '15');
  assert.equal(tolerance.value, '2');
  assert.equal(preview.textContent, '');
  tolerance.value = '-1';
  tolerance.input();
  tolerance.change();
  assert.equal(targetSettings.size, 0);
  assert.match(elements['drs-targets-status'].textContent, /tolerance/);
  assert.equal(tolerance.getAttribute('aria-invalid'), 'true');
  tolerance.value = '2';
  tolerance.input();
  assert.equal(tolerance.getAttribute('aria-invalid'), null);
  const beforeSaving = socket.sent.length;
  weightEnabled.checked = true;
  weightEnabled.change();
  assert.equal(socket.sent.length, beforeSaving);
  assert.equal(preview.textContent, 'Example: 240 g target \u00b7 238\u2013242 g at 16 g dose');
  const saved = () => JSON.parse(targetSettings.get('openscale.drs-targets/v1'));
  assert.equal(saved().pour.enabled, true);
  for (const [legacy, values] of [
    [{ enabled: true, target: 7.5, tolerance: 0.4 }, { enabled: true, target: 8, tolerance: 1 }],
    [{ enabled: true, target: 999, tolerance: 99 }, { enabled: true, target: 20, tolerance: 10 }],
    [{ enabled: false, target: -1 }, { enabled: false, target: 2, tolerance: 1 }],
    [{ enabled: true, target: Infinity, tolerance: NaN }, { enabled: true, target: 5, tolerance: 1 }],
  ]) {
    const normalized = structuredClone(traceFile.drsSavedTargets({ ...saved(), flow: legacy }));
    assert.deepEqual(normalized.flow, values);
    assert.deepEqual(normalized.pour, saved().pour);
  }

  frame({ type: 'status', drs_enabled: true, drs_extraction: true, drs_mode: 0, drs_dose: 19 });
  assert.equal(preview.textContent, '285 g target \u00b7 283\u2013287 g at 19 g dose');
  tolerance.value = '';
  tolerance.input();
  assert.equal(timerAction.disabled, true);
  frame({ type: 'status', drs_enabled: true, drs_extraction: true, drs_mode: 0, drs_dose: 19 });
  assert.equal(tolerance.value, '');
  assert.equal(timerAction.disabled, true);
  tolerance.value = '2';
  tolerance.change();
  assert.equal(timerAction.disabled, false);

  const idlePour = () => sample(0, 0, null, 0, 0, 0, 0);
  const start = (id, origin_ms, dose_g = 16) => {
    const meta = { ...metadata, id, origin_ms, dose_g, mode: 0, phase: 2, precision: 1 };
    sample(id, 2, origin_ms, 0, 0, origin_ms, 0);
    status(meta);
    return meta;
  };
  const finish = (meta, weight_g) => {
    sample(meta.id, 3, null, weight_g, 0, 0, 0);
    status({ ...meta, phase: 3, result: { ...finished, weight_g } });
  };
  idlePour();
  const pour = start(91, 5000);
  await settle();
  assert.equal(modeChecks, 1);
  assert.match(elements['target-status'].textContent, /240\.0 g \(238\.0.242\.0 g\)/);
  const tone = () => elements['weight-value'].getAttribute('data-target');
  for (const [index, [weight, expected]] of [[237.9, 'below'], [238, 'in-range'], [242, 'in-range'], [242.1, 'above']].entries()) {
    sample(pour.id, 2, 5500 + 500 * index, weight, 5, 5500 + 500 * index, 0);
    assert.equal(tone(), expected);
  }
  assert.equal(weightControls.hidden, true);
  finish(pour, 241);
  assert.match(elements['shot-result-target'].textContent, /240\.0 g/);
  assert.equal(historyWrites.at(-1).shot.target_g, undefined);
  elements['export-json'].click();
  assert.equal(JSON.parse(downloads.at(-1).body).target, undefined);

  idlePour();
  ratio.value = '16';
  ratio.change();
  const nextPour = start(90, 9000);
  await settle();
  assert.match(elements['target-status'].textContent, /256\.0 g/);
  finish(nextPour, 256);

  for (const [index, mode] of ['recipe', 'ghost', null, 'free'].entries()) {
    brewMode = mode;
    idlePour();
    const meta = start(92 + index, 10000 + 1000 * index, mode === 'free' ? 100 : 16);
    await settle();
    assert.equal(elements['target-status'].textContent, '');
    finish(meta, 5);
  }

  idlePour();
  frame({ type: 'status', drs_enabled: true, drs_mode: 1 });
  assert.equal(workflowRegion.inert, true);
  assert.equal(elements['pour-settings'].hidden, true);
  assert.equal(elements['drs-brew-status'].hidden, true);
  assert.equal(elements['view-practice'].disabled, true);
  idlePour();
  assert.equal(workflowRegion.inert, false);
  assert.equal(elements['pour-settings'].hidden, false);
  brewMode = 'free';
  elements['view-practice'].click();
  assert.equal(elements['view-practice'].getAttribute('aria-pressed'), 'true');
  assert.equal(workflowRegion.inert, false);
  assert.equal(elements['practice-flow'].hidden, false);
  assert.equal(timerAction.textContent, 'Start practice');
  const practiceSetup = elements['practice-target-controls'];
  const practiceEnabled = elements['practice-target-enabled'];
  const practiceValue = elements['practice-target-value'];
  const practiceTolerance = elements['practice-target-tolerance'];
  const practiceStatus = elements['practice-target-status'];
  const visibleCommands = () => buttons.filter(button => !button.hidden).map(button => button.dataset.command);
  frame({ type: 'status', drs_enabled: true, drs_extraction: false, drs_mode: 0 });
  assert.equal(practiceSetup.hidden, false);
  assert.deepEqual(visibleCommands(), ['drs toggle']);
  frame({ type: 'status', drs_enabled: true, drs_extraction: true, drs_mode: 0 });
  assert.deepEqual(visibleCommands(), ['drs tare', 'drs timer start']);
  assert.deepEqual(practiceValue.options.map(option => Number(option.value)), Array.from({ length: 19 }, (_, i) => i + 2));
  assert.deepEqual(practiceTolerance.options.map(option => Number(option.value)), Array.from({ length: 10 }, (_, i) => i + 1));
  assert.equal(practiceValue.value, '5');
  assert.equal(practiceTolerance.value, '1');
  practiceValue.value = '8';
  practiceTolerance.value = '2';
  const beforeInlineSave = socket.sent.length;
  practiceSetup.input({ target: practiceValue });
  assert.equal(practiceEnabled.checked, false);
  assert.deepEqual(saved().flow, { enabled: false, target: 8, tolerance: 2 });
  practiceEnabled.checked = true;
  practiceValue.value = '';
  practiceSetup.input({ target: practiceValue });
  assert.equal(timerAction.disabled, true);
  assert.match(practiceStatus.textContent, /flow target/);
  practiceValue.value = '8';
  practiceSetup.input({ target: practiceValue });
  assert.equal(timerAction.disabled, false);
  assert.equal(socket.sent.length, beforeInlineSave);
  assert.deepEqual(saved().flow, { enabled: true, target: 8, tolerance: 2 });
  const beforeTimerStart = socket.sent.length;
  timerAction.click();
  timerAction.click();
  assert.deepEqual(socket.sent.slice(beforeTimerStart), ['drs timer start']);
  const before = historyWrites.length;
  const drill = start(96, 20000);
  assert.equal(timerAction.textContent, 'Stop practice');
  assert.equal(workflowRegion.inert, true);
  assert.equal(practiceSetup.hidden, true);
  assert.deepEqual(visibleCommands(), ['drs timer stop']);
  for (let i = 1; i <= 10; i++) sample(drill.id, 2, 20000 + i * 500, i * 4, 8, 20000 + i * 500, 0);
  await settle();
  assert.equal(elements['practice-flow'].textContent, '8.0 g/s');
  assert.equal(elements['practice-variation'].textContent, '0.00 g/s');
  assert.equal(elements['practice-in-band'].textContent, '100%');
  timerAction.click();
  assert.equal(socket.sent.at(-1), 'drs timer stop');
  finish(drill, 40);
  assert.equal(timerAction.textContent, 'Start practice');
  assert.equal(elements['shot-status'].textContent, 'Practice complete');
  assert.equal(practiceSetup.hidden, false);
  assert.deepEqual(visibleCommands(), ['drs tare', 'drs timer start']);
  assert.equal(elements['export-json'].disabled, true);
  elements['drs-use-free'].click();
  assert.equal(elements['drs-use-free'].getAttribute('aria-pressed'), 'true');
  assert.equal(workflowRegion.inert, false);
  assert.equal(historyWrites.length, before);

  idlePour();
  elements['view-practice'].click();
  start(97, 30000);
  await settle();
  socket.handlers.close();
  assert.equal(elements['shot-status'].textContent, 'Partial practice');
  assert.equal(elements['practice-meter'].hidden, true);
  assert.equal(practiceSetup.hidden, false);
  assert.equal(historyWrites.length, before);

  scheduled.at(-1).callback();
  socket.handlers.open();
  elements['drs-use-free'].click();
  const checksBeforeLateJoin = modeChecks;
  const midway = start(98, 40000);
  await settle();
  assert.equal(modeChecks, checksBeforeLateJoin);
  assert.equal(elements['target-status'].textContent, '');
  finish(midway, 25);

  selectedRecipe = 'Hoffmann 1-Cup';
  brewMode = 'recipe';
  frame({ type: 'status', drs_enabled: true, drs_extraction: false, drs_mode: 0 });
  assert.equal(elements.extraction.textContent, 'Prepare recipe');
  assert.equal(elements['open-recipes'].getAttribute('aria-pressed'), 'true');
  idlePour();
  assert.equal(timerAction.textContent, 'Start recipe');
  const beforeStart = socket.sent.length;
  timerAction.click();
  timerAction.click();
  assert.deepEqual(socket.sent.slice(beforeStart), ['drs timer start']);
  assert.equal(elements['recipe-start-status'].textContent, 'Starting recipe...');
  const timeout = scheduled.at(-1);
  assert.equal(timeout.delay, 2500);
  timeout.callback();
  assert.equal(elements['recipe-start-status'].textContent, 'Start not confirmed. Check the scale.');
  timerAction.click();
  sample(99, 2, 50000, 0, 0, 50000, 0);
  assert.equal(elements['recipe-start-status'].textContent, '');
  assert.equal(timerAction.textContent, 'Stop');
  assert.equal(timerAction.disabled, false);

  const guide = { name: selectedRecipe, phase: 'setup', count: 9 };
  const guidedFrame = (phase, extra = {}, weight) => frame({ type: 'status', drs_enabled: true, drs_mode: 0, drs_extraction: true, drs_weight: weight,
    timer_running: ['pour', 'wait', 'drawdown'].includes(phase), drs_guide: { ...guide, phase, ...extra } });
  const assertBrewNavigationHidden = hidden => {
    assert.equal(elements['brewing-modes'].hidden, hidden);
    assert.equal(workflowRegion.inert, hidden);
  };
  guidedFrame('wait', { step: 4, missed_any: true, next_g: 150 }, 99);
  assert.equal(elements['recipe-guide-next'].textContent, '');
  deviceSteps = [{ target_dg: 500 }, { target_dg: 0 }, { target_dg: 1000 }, { target_dg: 0 }];
  guidedFrame('wait', { step: 4, missed_any: true, next_g: 150 }, 99);
  assert.equal(elements['recipe-guide-next'].textContent, '99 / 100 g');
  deviceSteps = null;
  guidedFrame('setup');
  assertBrewNavigationHidden(false);
  const action = elements['recipe-action'];
  assert.equal(action.textContent, 'Tare and start recipe');
  action.click();
  assert.equal(socket.sent.at(-1), 'drs recipe start');
  assertBrewNavigationHidden(true);
  guidedFrame('taring');
  assert.equal(action.textContent, 'Cancel start');
  guidedFrame('awaiting_water', { step: 1, target_g: 50, remaining_ms: 0 });
  assert.equal(action.textContent, 'Cancel start');
  assert.equal(elements['recipe-guide-action'].textContent, 'Waiting for first pour');
  assert.equal(elements['recipe-guide-next'].textContent, 'First pour: 50 g');
  assert.equal(elements['recipe-pace'].hidden, true);
  assert.equal(elements.flow.textContent, '\u2014');
  assertBrewNavigationHidden(true);
  action.click();
  assert.equal(socket.sent.at(-1), 'drs timer stop');
  guidedFrame('ready');
  assert.equal(action.textContent, 'Start recipe');
  assertBrewNavigationHidden(false);
  assert.equal(elements['brew-actions'].hidden, false);
  assert.equal(elements.extraction.textContent, 'Exit extraction');
  await elements['drs-use-free'].click();
  assert.equal(elements['workflow-status'].textContent, 'Exit extraction before switching workflows.');
  supportsIdleRecipeSwitch = true;
  guidedFrame('pour', { step: 1, target_g: 50, remaining_ms: 6000, pace_g: 20, pace_state: 'in-range' });
  assert.equal(action.textContent, 'Stop recipe');
  assertBrewNavigationHidden(true);
  assert.equal(elements['recipe-guide-action'].textContent, 'Pour to 50 g');
  assert.notEqual(elements.flow.textContent, '\u2014');
  assert.equal(elements['recipe-guide-time'].textContent, '6 s');
  assert.equal(elements['recipe-pace-target'].textContent, 'Aim now 20 g (18\u201322 g)');
  assert.equal(elements['recipe-pace-state'].getAttribute('data-target'), 'in-range');
  guidedFrame('wait', { step: 2, next_g: 100, remaining_ms: 35000, missed_any: true }, 47);
  assert.equal(elements['recipe-pace'].hidden, true);
  assert.equal(elements['recipe-guide-next'].textContent, '47 / 50 g');
  assert.equal(elements['recipe-guide-result'].textContent, '');
  guidedFrame('wait', { step: 2, cue: 'Swirl', target_g: 50, remaining_ms: 32000, missed_any: true }, 50);
  assert.equal(elements['recipe-guide-next'].textContent, '50 / 50 g');
  assert.equal(elements['recipe-guide-time'].textContent, '32 s');
  assert.equal(elements['recipe-guide-cue'].textContent, 'Swirl');
  guidedFrame('wait', { step: 3, cue: 'Press', target_g: 0, missed_any: true }, 51);
  assert.equal(elements['recipe-guide-next'].textContent, '51 / 50 g');
  assert.equal(elements['recipe-guide-result'].textContent, '');
  guidedFrame('pour', { step: 4, target_g: 100, remaining_ms: 0, missed_any: true });
  assert.equal(elements['recipe-guide-action'].textContent, 'Pour to 100 g');
  assert.equal(elements['recipe-guide-result'].textContent, '');
  assert.equal(elements['recipe-pace'].hidden, true);
  assert.equal(elements['recipe-guide-time'].textContent, '');
  guidedFrame('drawdown', { target_g: 250, missed_any: true }, 247);
  assert.equal(elements['recipe-guide-next'].textContent, '247 / 250 g');
  assert.equal(elements['recipe-guide-result'].textContent, '');
  action.click();
  assert.equal(socket.sent.at(-1), 'drs timer stop');
  assertBrewNavigationHidden(true);
  guidedFrame('finished');
  assertBrewNavigationHidden(false);
  assert.equal(elements['brew-actions'].hidden, true);
  const sentBeforeSwitch = socket.sent.slice();
  guideChange = async choice => {
    assert.deepEqual(structuredClone(choice), { version: 2, mode: 'free' });
    selectedRecipe = null;
    brewMode = 'free';
    frame({ type: 'status', drs_enabled: true, drs_mode: 0, drs_extraction: false, drs_guide: null });
  };
  await elements['view-practice'].click();
  assert.equal(elements['view-practice'].getAttribute('aria-pressed'), 'true');
  assert.deepEqual(socket.sent, sentBeforeSwitch);

  const { key, capture } = runInNewContext(`${readAsset('recording.js')}\n({ capture: makeDrsRecorder(), key: drsCaptureKey })`);
  const source = { shot_id: 1, phase: 2, sample_ms: 1000, weight: 5, flow: 5, trun: 1 };
  const original = { ...metadata, id: 1, mode: 0, phase: 2 };
  capture.weight(source, 1000);
  capture.status(original, 500);
  capture.weight({ ...source, phase: 3, trun: 0 }, 1500);
  capture.status({ ...original, phase: 3, result: finished }, 500);
  const previous = capture.visible();
  capture.disconnect();
  capture.status(initial, 500);
  capture.weight({ ...source, sample_ms: 200 }, 200);
  capture.status({ ...original, origin_ms: 200 }, 500);
  const reused = capture.visible()[key];
  assert.notEqual(reused, previous[key]);
  capture.markPractice(reused, true);
  capture.markPractice(reused, false);
  capture.weight({ ...source, shot_id: 0, phase: 0, trun: 0 }, 250);
  assert.equal(capture.visible(), previous);
}

async function checkUnifiedStart() {
  const lifecycle = (start, mode = 0, extra = {}) => frame({ type: 'status', drs_enabled: true, drs_extraction: true,
    drs_mode: mode, timer_seconds: 24, timer_running: false, drs_start: start, drs_guide: null,
    drs_shot: initial, ...extra });
  const weight = (start, mode = 0) => frame({ grams: 0, ms: 59000,
    drs: { enabled: 1, extract: 1, mode, weight: 0, timer: 24, trun: 0,
      shot_id: 0, phase: 0, sample_ms: null, start, guide: null } });
  const startStatus = elements['recipe-start-status'];
  const storedCount = historyWrites.length;
  weight('idle');
  await elements['drs-use-free'].click();
  assert.equal(timerAction.textContent, 'Tare & start');
  for (const id of ['extraction', 'drs-tare', 'rearm-espresso']) assert.equal(elements[id].hidden, true, id);
  timerAction.click();
  assert.equal(socket.sent.at(-1), 'drs brew start');
  assert.equal(timerAction.textContent, 'Stop');
  assert.equal(elements.timer.textContent, '00:00');
  assert.equal(elements['brewing-modes'].hidden, true);
  lifecycle('idle');
  assert.equal(timerAction.textContent, 'Stop');
  timerAction.click();
  assert.equal(socket.sent.at(-1), 'drs timer stop');
  lifecycle('idle');
  assert.equal(timerAction.disabled, true);
  weight('idle');
  assert.equal(timerAction.textContent, 'Tare & start');
  assert.equal(historyWrites.length, storedCount);

  lifecycle('idle', 1);
  timerAction.click();
  lifecycle('taring', 1);
  assert.equal(startStatus.textContent, 'Taring scale');
  lifecycle('awaiting_drop', 1);
  assert.equal(startStatus.textContent, 'Waiting for first drops');
  assert.equal(elements.timer.textContent, '0s');
  assert.equal(pourButton.disabled, true);
  timerAction.click();
  lifecycle('idle', 1);
  assert.equal(timerAction.textContent, 'Tare & start');
  assert.equal(elements['brewing-modes'].hidden, false);

  lifecycle('idle');
  await elements['view-practice'].click();
  assert.equal(elements['practice-target-controls'].hidden, false);
  timerAction.click();
  assert.equal(elements['practice-target-controls'].hidden, true);
  lifecycle('awaiting_water');
  assert.equal(startStatus.textContent, 'Waiting for first pour');
  assert.equal(elements.flow.textContent, '\u2014');
  lifecycle('tare_failed');
  assert.equal(timerAction.textContent, 'Tare & start');
  assert.equal(startStatus.textContent, 'Tare did not complete. Try again.');
  assert.equal(elements['practice-target-controls'].hidden, false);
  assert.equal(historyWrites.length, storedCount);

  await elements['drs-use-free'].click();
  selectedRecipe = 'Hoffmann 1-Cup';
  const guide = { name: selectedRecipe, phase: 'setup', count: 9 };
  lifecycle('idle', 0, { drs_guide: guide });
  assert.equal(timerAction.parentElement, elements['recipe-guide']);
  assert.equal(elements['recipe-action'].hidden, true);
  timerAction.click();
  assert.equal(socket.sent.at(-1), 'drs brew start');
  lifecycle('awaiting_water', 0, { drs_guide: { ...guide, phase: 'awaiting_water', step: 1, target_g: 50 } });
  assert.equal(elements['recipe-guide-action'].textContent, 'Waiting for first pour');
  assert.equal(elements['recipe-guide-next'].textContent, 'First pour: 50 g');
  assert.equal(timerAction.textContent, 'Stop');
  lifecycle('idle', 0, { drs_guide: { ...guide, phase: 'pour', step: 1, target_g: 50 }, timer_running: true });
  assert.equal(elements['recipe-guide-action'].textContent, 'Pour to 50 g');
  timerAction.click();
  lifecycle('idle', 0, { drs_guide: { ...guide, phase: 'finished' } });
  assert.equal(timerAction.textContent, 'Tare & start');
  guideChange = async choice => {
    assert.deepEqual(structuredClone(choice), { version: 2, mode: 'free' });
    selectedRecipe = null;
    lifecycle('idle');
  };
  await elements['drs-use-free'].click();
  assert.equal(timerAction.parentElement, elements['brew-actions']);

  const ratio = elements['pour-target-ratio'];
  const setFlowTarget = value => {
    elements['practice-target-enabled'].checked = true;
    elements['practice-target-value'].value = value;
    elements['practice-target-tolerance'].value = '1';
    elements['practice-target-controls'].input();
  };
  const brew = (id, ms) => {
    const meta = { ...metadata, id, mode: 0, dose_g: 16, phase: 2, origin_ms: ms, timer_start_ms: 0, precision: 1 };
    sample(id, 2, ms, 5, 5, ms, 0);
    lifecycle('idle', 0, { drs_shot: meta, timer_running: true });
    return meta;
  };
  const stop = meta => {
    sample(meta.id, 3, null, 16, 0, meta.origin_ms + 500, 0);
    lifecycle('idle', 0, { drs_shot: { ...meta, phase: 3, result: finished } });
  };
  const settle = () => new Promise(resolve => setImmediate(resolve));

  elements['pour-target-enabled'].checked = true;
  elements['pour-target-enabled'].change();
  ratio.value = '15';
  ratio.change();
  ratio.value = '20';
  ratio.input();
  lifecycle('awaiting_water');
  assert.equal(elements['weight-target-controls'].hidden, true);
  ratio.change();
  const free = brew(110, 61000);
  await settle();
  assert.match(elements['target-status'].textContent, /Target 240\.0 g/);
  stop(free);

  await elements['view-practice'].click();
  setFlowTarget('5');
  lifecycle('taring');
  setFlowTarget('9');
  lifecycle('awaiting_water');
  const practice = brew(111, 62000);
  await settle();
  assert.match(elements['practice-range'].textContent, /4\.0\u20136\.0 g\/s/);
  stop(practice);
}

function checkLegacyWeightTolerance() {
  const key = 'openscale.drs-targets/v1';
  const original = {
    pour: { enabled: true, ratio: 15, below: 1, above: 3 },
    espresso: { enabled: true, ratio: 2, below: 2, above: 0 },
    flow: { enabled: true, target: 5, tolerance: 1 },
  };
  targetSettings.set(key, JSON.stringify(original));
  let mode = 0;
  const controller = traceFile.makeDrsTargets(() => undefined, () => controller.showWeight(mode));
  const saved = () => JSON.parse(targetSettings.get(key));
  const ratio = elements['pour-target-ratio'];
  const tolerance = elements['pour-target-tolerance'];
  const legacy = elements['legacy-target-tolerance'];
  controller.showWeight(mode);
  assert.equal(tolerance.value, '');
  assert.equal(legacy.hidden, false);
  assert.match(legacy.textContent, /1\/\+3 g/);
  ratio.value = '16';
  tolerance.validity = { badInput: true };
  ratio.change();
  assert.equal(controller.weightReady(), false);
  assert.deepEqual(saved(), original);
  tolerance.validity = { badInput: false };
  ratio.change();
  assert.deepEqual(saved().pour, { ...original.pour, ratio: 16 });
  controller.showWeight(mode);
  assert.equal(tolerance.value, '');
  tolerance.value = '1.5';
  tolerance.input();
  assert.deepEqual(saved().pour, { ...original.pour, ratio: 16 });
  assert.equal(legacy.hidden, true);
  tolerance.change();
  assert.deepEqual(saved().pour, { ...original.pour, ratio: 16, below: 1.5, above: 1.5 });
  assert.deepEqual(saved().espresso, original.espresso);

  mode = 1;
  controller.showWeight(mode);
  assert.equal(tolerance.value, '');
  assert.match(legacy.textContent, /2\/\+0 g/);
  ratio.change();
  assert.deepEqual(saved().espresso, original.espresso);
  elements['follow-espresso-target'].click();
  assert.equal(saved().espresso, null);
  assert.equal(tolerance.value, '2');
  assert.equal(legacy.hidden, true);
  assert.equal(elements['pour-target-enabled'].checked, false);
  assert.equal(elements['espresso-target-source'].hidden, false);
  ratio.value = '2.5';
  ratio.input();
  ratio.change();
  assert.equal(saved().espresso, null);
  elements['pour-target-enabled'].checked = true;
  elements['pour-target-enabled'].change();
  assert.deepEqual(saved().espresso, { enabled: true, ratio: 2.5, below: 2, above: 2 });
  assert.equal(elements['espresso-target-source'].hidden, true);
  assert.deepEqual(saved().flow, original.flow);
}

checkDeviceGuidance().then(checkBrewTools).then(checkUnifiedStart).then(checkLegacyWeightTolerance).then(() => process.stdout.write('SofronioDRS web checks passed\n'), error => {
  console.error(error);
  process.exitCode = 1;
});
