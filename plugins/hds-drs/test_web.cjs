const assert = require('node:assert/strict');
const { webcrypto } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

const readAsset = name => readFileSync(join(__dirname, 'assets', name), 'utf8');
const html = readAsset('index.html');
assert.deepEqual([...html.matchAll(/<script defer src="\.\/([^"]+)"/g)].map(([, name]) => name),
  ['chart.js', 'recording.js', 'history.js', 'trace-file.js', 'history-panel.js', 'app.js']);
assert.match(html, /<script src="\.\/theme\.js"><\/script>\s*<link rel="stylesheet"/);
assert.doesNotMatch(html, /(?:src|href)="[^"]*\/shared\//);
assert.match(html, /<button type="button" id="theme-toggle"/);
const elements = Object.fromEntries(Array.from(html.matchAll(/id="([^"]+)"/g),
  ([, id]) => [id, {
    classList: { toggle() {} },
    attributes: new Map(),
    setAttribute(name, value) { this.attributes.set(name, value); },
    removeAttribute(name) { this.attributes.delete(name); },
    getAttribute(name) { return this.attributes.get(name) ?? null; },
    addEventListener(type, handler) { this[type] = handler; },
    hidePopover() {},
  }]));
const buttons = Array.from(html.matchAll(/data-command="([^"]+)"/g), ([, command]) => ({
  dataset: { command },
  addEventListener(type, handler) { this[type] = handler; },
}));

let socket;
let chart;
const scheduled = [];
const downloads = [];
const historyWrites = [];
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
  querySelectorAll() { return buttons; },
  body: { append() {} },
  createElement(tag) {
    assert.equal(tag, 'a');
    return { click() { downloads.push({ name: this.download, ...file }); }, remove() {} };
  },
};
const sources = ['recording.js', 'trace-file.js', 'history-panel.js', 'app.js'].map(readAsset);
const traceFile = runInNewContext([...sources, '({ readDrsTraceFile, drsExportCsv })'].join('\n'), {
  document,
  crypto: webcrypto,
  makeDrsHistory() {
    return {
      async save(shot, traceId) {
        historyWrites.push({ shot, traceId });
        return { traceId };
      },
    };
  },
  window: { renderDrsCharts(shot) { chart = shot; } },
  location: { protocol: 'http:', host: 'hds.local' },
  WebSocket,
  setTimeout(callback, delay) { scheduled.push({ callback, delay }); return scheduled.length; },
  Blob: class { constructor(parts, { type }) { this.body = parts.join(''); this.type = type; } },
  URL: { createObjectURL(blob) { file = blob; return 'blob:test'; }, revokeObjectURL() {} },
});

const frame = value => socket.handlers.message({ data: JSON.stringify(value) });
assert.equal(socket.url, 'ws://hds.local/snapshot');
socket.handlers.open();
frame({ type: 'status', drs_enabled: false, grams: 10, drs_weight: 99 });
assert.ok(buttons.every(button => button.disabled));
assert.equal(elements.extraction.textContent, 'DRS unavailable');
assert.equal(elements['weight-value'].textContent, '10.0');
assert.equal(chart, null);
assert.equal(elements['export-json'].disabled, true);
buttons.forEach(button => button.click());
assert.deepEqual(socket.sent, ['status']);

frame({ type: 'status', drs_enabled: true, drs_weight: 38, grams: 32 });
const timerButtons = buttons.filter(button => button.dataset.command.startsWith('drs timer '));
assert.ok(buttons.every(button => button.disabled === timerButtons.includes(button)));
timerButtons.forEach(button => button.click());
assert.deepEqual(socket.sent, ['status']);
assert.equal(elements['weight-value'].textContent, '38.0');
assert.equal(elements.extraction.textContent, 'Enable extraction');
frame({ grams: 30, drs: { enabled: 1, weight: 32.1, extract: 1, mode: 1, flow: 2.3, ratio: 1.8, dose: 18, timer: 12, trun: 1 } });
assert.equal(elements['weight-value'].textContent, '32.1');
assert.equal(elements['weight-value'].getAttribute('data-target'), null);
assert.equal(elements.timer.textContent, '12s');
assert.equal(elements.extraction.textContent, 'Disable extraction');
buttons.forEach(button => button.click());
assert.deepEqual(socket.sent.slice(1), ['drs pour', 'drs espresso', 'drs toggle', 'drs tare', 'drs timer start', 'drs timer stop', 'drs timer zero']);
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
process.stdout.write('SofronioDRS web checks passed\n');
