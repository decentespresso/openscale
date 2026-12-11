const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

const drsCaptureKey = Symbol();
const DrsPhase = { idle: 0, waiting: 1, brewing: 2, finished: 3 };
const build = runInNewContext([
  ...['flow-practice.js', 'brew-tools.js'].map(name => readFileSync(join(__dirname, 'assets', name), 'utf8')),
  'makeDrsBrewTools',
].join('\n'), {
  DrsPhase, drsCaptureKey,
  drsReadBrewMode: async () => 'free',
  setTimeout: () => 1, clearTimeout: () => {},
});

function practiceFixture() {
  const data = new Map();
  const localStorage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key) };
  const source = readFileSync(join(__dirname, 'assets', 'recording.js'), 'utf8');
  let now = 100000;
  function tab() {
    const { makeDrsRecorder, makeDrsPracticeRuns } = runInNewContext(`${source}\n({ makeDrsRecorder, makeDrsPracticeRuns })`, {
      window: { localStorage }, Date: { now: () => now },
    });
    return { runs: makeDrsPracticeRuns(), recorder: makeDrsRecorder, shot(id, origin, start, deviceMs) {
      const recorder = makeDrsRecorder();
      recorder.status({ id, phase: DrsPhase.brewing, mode: 0, dose_g: 16,
        origin_ms: origin, timer_start_ms: start, first_drop_ms: null }, 500, deviceMs);
      return recorder.visible();
    } };
  }
  return { tab, advance(ms) { now += ms; } };
}

function checkSharedPractice() {
  const { tab, advance } = practiceFixture();
  const boot = 'scale:77';
  const running = { enabled: true, mode: 0, startPhase: 'idle', timerRunning: true };
  const idle = { ...running, timerRunning: false };
  const phase = startPhase => ({ ...idle, startPhase });
  const initiator = tab().runs;
  const passive = tab();
  initiator.start(boot);
  passive.runs.observe(null, phase('taring'), true, boot);
  for (let i = 0; i < 10; ++i) {
    advance(500);
    passive.runs.observe(null, phase('awaiting_water'), true, boot);
  }
  advance(500);
  const partial = { id: 1, phase: DrsPhase.brewing };
  assert.equal(passive.runs.observe(partial, running, true, boot), false);
  assert.equal(passive.runs.observe(passive.shot(1, 20000, 0, 20500), running, true, boot), true);
  advance(500);
  assert.equal(passive.runs.has(passive.shot(1, 20000, 0, 21000)), true);
  const reloadedPassive = tab();
  assert.equal(reloadedPassive.runs.has(reloadedPassive.shot(1, 20000, 0, 21000)), true);
  assert.equal(passive.runs.has(passive.shot(2, 20000, 0, 21000)), false);
  assert.equal(passive.runs.has(passive.shot(1, 20100, 0, 21000)), false);
  advance(50000);
  assert.equal(passive.runs.has(passive.shot(1, 20000, 0, 21000)), false);

  const ordinary = () => passive.shot(3, 30000, 0, 30000);
  assert.equal(passive.runs.observe(ordinary(), running, true, boot), false);
  initiator.start(boot);
  assert.equal(passive.runs.observe(ordinary(), running, true, boot), false);
  initiator.cancel();

  const legacy = tab();
  legacy.runs.start();
  advance(150);
  legacy.runs.observe(legacy.shot(4, 0xffffffc0, 100, 120), { ...running, startPhase: null }, true);
  assert.equal(passive.runs.has(passive.shot(4, 0xffffffc0, 100, 120)), true);

  for (const cancelled of [idle, phase('tare_failed'), phase('taring')]) {
    initiator.start(boot);
    passive.runs.observe(null, phase('awaiting_water'), true, boot);
    passive.runs.observe(null, cancelled, true, boot);
    passive.runs.observe(null, phase('awaiting_water'), true, boot);
    assert.equal(passive.runs.observe(ordinary(), running, true, boot), false);
    assert.equal(passive.runs.has(ordinary()), false);
  }
  initiator.start(boot);
  passive.runs.observe(null, phase('awaiting_water'), true, boot);
  assert.equal(passive.runs.observe(ordinary(), running, false, boot), false);
  assert.equal(passive.runs.observe(ordinary(), running, true, boot), false);

  initiator.start(boot);
  passive.runs.observe(null, phase('awaiting_water'), true, boot);
  passive.runs.disconnect();
  advance(3000);
  passive.runs.observe(null, phase('awaiting_water'), true, boot);
  assert.equal(passive.runs.observe(ordinary(), running, true, boot), false);
  passive.runs.observe(null, phase('awaiting_water'), true, 'scale:78');
  assert.equal(passive.runs.observe(ordinary(), running, true, 'scale:78'), false);

  initiator.start(boot);
  const other = tab().runs;
  other.start(boot);
  initiator.cancel();
  passive.runs.observe(null, phase('awaiting_water'), null, boot);
  assert.equal(passive.runs.observe(ordinary(), running, null, boot), false);
  assert.equal(passive.runs.observe(ordinary(), running, true, boot), true);
}

function checkPracticeCaptureTime() {
  const { tab, advance } = practiceFixture();
  const passive = tab();
  const { runs } = passive;
  const recorder = passive.recorder();
  const state = { enabled: true, mode: 0, startPhase: 'idle', timerRunning: true };
  const shot = { id: 1, phase: DrsPhase.brewing, mode: 0, dose_g: 16,
    origin_ms: 10000, timer_start_ms: 0, first_drop_ms: null };
  const finished = { ...shot, phase: DrsPhase.finished, result: {
    weight_g: 4, timer_seconds: 8, ratio: 0.25, average_flow_g_s: 0.5, peak_flow_g_s: 1,
  } };
  const sample = deviceMs => recorder.weight({ shot_id: shot.id, phase: shot.phase, sample_ms: deviceMs,
    weight: 5, flow: 0.5, trun: 1 }, deviceMs);
  tab().runs.start();
  runs.observe(null, { ...state, startPhase: 'awaiting_water', timerRunning: false }, true);
  for (let elapsed = 0; elapsed < 4000; elapsed += 500) {
    sample(shot.origin_ms + elapsed);
    assert.equal(runs.observe(recorder.visible(), state, true), false);
    advance(500);
  }
  recorder.status(shot, 500, shot.origin_ms + 4000);
  assert.equal(runs.observe(recorder.visible(), state, true), true);
  recorder.status(finished, 500, shot.origin_ms + 8000);
  assert.equal(runs.has(recorder.visible()), true);
  advance(6000);
  recorder.status(finished, 500, shot.origin_ms + 8000);
  assert.equal(runs.has(recorder.visible()), true);
}

async function main() {
  checkSharedPractice();
  checkPracticeCaptureTime();
  let position = { id: 0, phase: DrsPhase.idle };
  let shot;
  let flow = { enabled: true, target: 5, tolerance: 1 };
  const recorder = { position: () => position, visible: () => shot, markPractice: () => {} };
  const tools = build(recorder, () => ({ flow, pour: { enabled: false } }), () => {});
  const observe = (startPhase = 'idle', timerRunning = false) =>
    tools.observe({ enabled: true, mode: 0, startPhase, timerRunning });
  tools.select(true);
  observe();

  async function complete(id, target) {
    const samples = [0, 1000, 2000, 3000, 4000].map(timestamp => ({ timestamp, timer_elapsed_ms: timestamp,
      flow_g_s: target, weight_g: target * timestamp / 1000, segment: 0 }));
    shot = { samples, [drsCaptureKey]: Symbol() };
    position = { id, phase: DrsPhase.brewing };
    observe('idle', true);
    await new Promise(setImmediate);
    position = { id, phase: DrsPhase.finished };
    observe();
    assert.equal(tools.practice().status, 'Practice complete');
    assert.equal(tools.practice().flow.target, target);
    assert.equal(tools.practice().result.inBand, 100);
  }

  function expectEmpty(target) {
    const practice = tools.practice();
    assert.equal(practice.status, 'Ready');
    assert.equal(practice.shot, undefined);
    assert.equal(practice.result, undefined);
    assert.equal(practice.sample, undefined);
    assert.equal(practice.flowPreview.target, target);
  }

  await complete(1, 5);
  tools.clearPractice();
  expectEmpty(5);
  for (const endPhase of ['idle', 'tare_failed']) {
    observe('taring');
    tools.clearPractice();
    observe(endPhase);
    expectEmpty(5);
  }
  await complete(2, 5);
  tools.clearPractice();
  observe('taring');
  flow = { ...flow, target: 7 };
  tools.clearPractice();
  expectEmpty(5);
  await complete(3, 5);
  tools.clearPractice();
  expectEmpty(7);
  console.log('Practice keeps scores separate from shared shot history and starts clean after cancel or tare failure.');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
