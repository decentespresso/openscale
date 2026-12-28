const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

const source = ['recording.js', 'trace-file.js', 'history-panel.js']
  .map(name => readFileSync(join(__dirname, 'assets', name), 'utf8')).join('\n');
const shot = {
  id: 8, origin_ms: 10000, phase: 3, precision: 1, mode: 0, dose_g: 15,
  timer_start_ms: 0, first_drop_ms: null, partial: false,
  result: { weight_g: 10, timer_seconds: 1, ratio: 0.67, average_flow_g_s: 10, peak_flow_g_s: 10 },
  samples: [{ timer_elapsed_ms: 1000, weight_g: 10, flow_g_s: 10, segment: 0 }],
};

function makeElement() {
  return {
    children: [], textContent: '',
    addEventListener(type, handler) { this[type === 'close' ? 'onclose' : type] = handler; },
    setAttribute() {}, append(...children) { this.children.push(...children); },
    replaceChildren(...children) { this.children = children; },
    content: { cloneNode: () => makeElement() },
    showPopover({ source }) { this.source = source; }, hidePopover() { this.source = null; },
    matches() { return Boolean(this.source); },
    showModal() { this.open = true; }, close() { this.open = false; this.onclose?.(); }, focus() {}, select() {},
  };
}

function openTab(database, failures = 0) {
  const live = structuredClone(shot);
  const timers = [];
  const attempts = [];
  const elements = new Map();
  function get(id) {
    if (!elements.has(id)) elements.set(id, { id, ...makeElement() });
    return elements.get(id);
  }
  const panel = runInNewContext(source + '\nmakeDrsHistoryPanel(() => live, () => {}, () => false)', {
    live, document: { getElementById: get, createElement: makeElement, addEventListener() {} },
    formatHeldTimer: seconds => `${seconds}s`,
    setTimeout(task, delay) { if (delay === 1000) timers.push(task); return 1; }, clearTimeout() {},
    makeDrsHistory: () => ({
      async save(shot, traceId) {
        attempts.push(traceId);
        if (typeof failures === 'function' ? failures() : attempts.length <= failures) throw new Error('Storage failure');
        if (!database.has(traceId)) database.set(traceId, { key: database.size + 1, traceId, shot, name: '', savedAt: 0,
          mode: shot.mode, weight: shot.result.weight_g, duration: shot.result.timer_seconds, precision: shot.precision });
        return database.get(traceId);
      },
      async list() { return Array.from(database.values()); },
      async read(key) { return [...database.values()].find(record => record.key === key)?.shot; },
      async rename(key, name) {
        const record = [...database.values()].find(record => record.key === key);
        const updated = { ...record, name };
        database.set(record.traceId, updated);
        return updated;
      },
    }),
  });
  return { live, panel, attempts, timers, get };
}

async function checkCaptures() {
  const database = new Map();
  const a = openTab(database);
  const b = openTab(database);
  await Promise.all([a.panel.record(a.live), b.panel.record(b.live)]);
  assert.equal(database.size, 1);
  assert.equal(a.panel.metadata(a.live).key, b.panel.metadata(b.live).key);
  for (const other of [
    { ...a.live, partial: true },
    { ...a.live, samples: [{ ...a.live.samples[0], flow_g_s: 9 }] },
    { ...a.live, origin_ms: 20000 },
    { ...a.live, target_g: 12, target_min_g: 10 },
  ]) await a.panel.record(other);
  assert.equal(database.size, 5);
}

async function checkRecovery(failures) {
  const database = new Map();
  const { panel, live, attempts, timers, get } = openTab(database, failures);
  const pending = panel.record(live);
  await new Promise(setImmediate);
  assert.equal(timers.length, 1);
  assert.strictEqual(panel.record(live), pending);
  timers.shift()();
  await pending;
  assert.equal(attempts.length, 2);
  assert.equal(database.size, failures === 1 ? 1 : 0);
  for (let i = 0; i < 10; i++) panel.record(live);
  assert.equal(attempts.length, 2);
  if (failures === 2) await get('open-shot-history').click();
  assert.equal(database.size, 1);
  assert.equal(attempts.length, failures + 1);
  assert.equal(new Set(attempts).size, 1);
  assert.equal(panel.metadata(live).key, 1);
  assert.equal(timers.length, 0);
  assert.equal(get('shot-history-save-status').textContent, '');
  assert.equal(get('settings-status').textContent, '');
}

async function checkPersistentWarning(seedHistory) {
  const database = new Map();
  if (seedHistory) await openTab(database).panel.record({ ...shot, id: 20 });
  let blocked = true;
  const { get, panel, live, attempts, timers } = openTab(database, () => blocked);
  const warning = get('shot-history-save-status');
  const list = get('shot-history-list');
  const listStatus = get('shot-history-status');
  const reopen = get('open-shot-history').click;
  const completeRetry = async pending => {
    await new Promise(setImmediate);
    assert.equal(timers.length, 1);
    timers.shift()();
    await pending;
  };

  await completeRetry(panel.record(live));
  const retry = reopen();
  await new Promise(setImmediate);
  assert.match(warning.textContent, /Current shot not saved/);
  get('shot-history').close();
  const reopenWhilePending = reopen();
  await completeRetry(Promise.all([retry, reopenWhilePending]));
  assert.equal(attempts.length, 4);
  assert.match(warning.textContent, /Current shot not saved/);
  assert.equal(list.children.length, Number(seedHistory));
  assert.equal(listStatus.textContent, seedHistory ? '' : 'No saved traces');

  if (seedHistory) {
    await list.children[0].children[1].click({ preventDefault() {} });
    get('shot-history-rename').click();
    get('shot-name').value = 'Existing brew';
    await get('shot-name-form').submit({ preventDefault() {} });
    assert.equal(list.children[0].children[0].children[0].textContent, 'Existing brew');
    assert.equal(listStatus.textContent, '');
    assert.match(warning.textContent, /Current shot not saved/);
    assert.equal(attempts.length, 4);
  }

  get('shot-history').close();
  blocked = false;
  await reopen();
  assert.equal(attempts.length, 5);
  assert.equal(warning.textContent, '');
  assert.equal(get('settings-status').textContent, '');
  assert.equal(list.children.length, 1 + Number(seedHistory));
}

checkCaptures().then(() => checkRecovery(1)).then(() => checkRecovery(2))
  .then(() => checkPersistentWarning(false)).then(() => checkPersistentWarning(true))
  .then(() => console.log('History save retries keep their warning independent of saved shots and actions.')).catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
