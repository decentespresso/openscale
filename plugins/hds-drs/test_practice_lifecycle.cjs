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

function checkSharedPractice() {
  const storage = () => {
    const data = new Map();
    return { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value),
      removeItem: key => data.delete(key) };
  };
  const localStorage = storage();
  const source = readFileSync(join(__dirname, 'assets', 'recording.js'), 'utf8');
  let now = 100000;
  const tab = (sessionStorage = storage()) => runInNewContext(`${source}\n({ makeDrsRecorder, makeDrsPracticeRuns })`, {
    window: { localStorage, sessionStorage }, Date: { now: () => now },
  });
  const running = { enabled: true, mode: 0, startPhase: 'idle', timerRunning: true };
  function shot(browser, id, origin, start, deviceMs) {
    const recorder = browser.makeDrsRecorder();
    recorder.status({ id, phase: DrsPhase.brewing, mode: 0, dose_g: 16,
      origin_ms: origin, timer_start_ms: start, first_drop_ms: null }, 500, deviceMs);
    return recorder.visible();
  }

  const initiatorSession = storage();
  const passive = tab();
  const passiveRuns = passive.makeDrsPracticeRuns();
  const initiator = tab(initiatorSession).makeDrsPracticeRuns();
  initiator.start();
  initiator.observe(null, { ...running, startPhase: 'awaiting_water', timerRunning: false }, true);
  now += 5000;
  const reloadedInitiator = tab(initiatorSession);
  reloadedInitiator.makeDrsPracticeRuns().observe(shot(reloadedInitiator, 1, 20000, 0, 20500), running, true);
  now += 500;
  assert.equal(passiveRuns.has(shot(passive, 1, 20000, 0, 21000)), true);
  const reloadedPassive = tab();
  assert.equal(reloadedPassive.makeDrsPracticeRuns().has(shot(reloadedPassive, 1, 20000, 0, 21000)), true);
  assert.equal(passiveRuns.has(shot(passive, 2, 20000, 0, 21000)), false);
  assert.equal(passiveRuns.has(shot(passive, 1, 20100, 0, 21000)), false);
  now += 50000;
  assert.equal(passiveRuns.has(shot(passive, 1, 20000, 0, 21000)), false);

  const noIntent = tab();
  const ordinary = shot(noIntent, 3, 30000, 0, 30000);
  noIntent.makeDrsPracticeRuns().observe(ordinary, running, true);
  assert.equal(passiveRuns.has(ordinary), false);

  const legacy = tab();
  const legacyRuns = legacy.makeDrsPracticeRuns();
  legacyRuns.start();
  now += 150;
  legacyRuns.observe(shot(legacy, 4, 0xffffffc0, 100, 120), { ...running, startPhase: null }, true);
  assert.equal(passiveRuns.has(shot(passive, 4, 0xffffffc0, 100, 120)), true);

  legacyRuns.start();
  legacyRuns.observe(null, { ...running, startPhase: 'tare_failed', timerRunning: false }, true);
  const afterFailure = shot(legacy, 5, 40000, 0, 40000);
  legacyRuns.observe(afterFailure, running, true);
  assert.equal(passiveRuns.has(afterFailure), false);
  legacyRuns.start();
  legacyRuns.cancel();
  legacyRuns.observe(afterFailure, running, true);
  assert.equal(passiveRuns.has(afterFailure), false);
}

async function main() {
  checkSharedPractice();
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
