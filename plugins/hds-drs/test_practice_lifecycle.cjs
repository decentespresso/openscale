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

async function main() {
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
  console.log('Practice start clears held traces and scores, keeps its target and starts clean after cancel or tare failure.');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
