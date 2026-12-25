const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
require('./test_graph_motion.cjs');

const script = readFileSync(join(__dirname, 'assets', 'recording.js'), 'utf8');
const { makeDrsRecorder, DrsPhase, drsCaptureKey, drsPracticeKey } =
  runInNewContext(`${script}\n({ makeDrsRecorder, DrsPhase, drsCaptureKey, drsPracticeKey })`);

const WAITING = {
  id: 1, phase: DrsPhase.waiting, mode: 1, dose_g: 18, origin_ms: 10000,
  timer_start_ms: null, first_drop_ms: null, result: null,
};
const PRACTICE = { ...WAITING, phase: DrsPhase.brewing, mode: 0, origin_ms: 1000, timer_start_ms: 0 };
const RESULT = { weight_g: 3, timer_seconds: 1, ratio: 1 / 6, average_flow_g_s: 2, peak_flow_g_s: 3 };

function weight(recorder, phase, time, running = true) {
  recorder.weight({ shot_id: 1, phase, sample_ms: time, weight: 3, flow: 2, trun: Number(running) }, time);
}

for (const beforeStatus of [null, DrsPhase.waiting, DrsPhase.brewing]) {
  const recorder = makeDrsRecorder();
  recorder.status(PRACTICE, 500);
  weight(recorder, DrsPhase.brewing, 1000);
  const practice = recorder.visible()[drsCaptureKey];
  recorder.markPractice(practice, true);
  recorder.disconnect();
  if (beforeStatus !== null) weight(recorder, beforeStatus, 10500);
  recorder.status(WAITING, 500);
  assert.notEqual(recorder.visible()[drsCaptureKey], practice);
  assert.equal(recorder.visible()[drsPracticeKey], undefined);
  assert.equal(recorder.visible().origin_ms, WAITING.origin_ms);
  assert.equal(recorder.visible().samples.length, 0);
  assert.equal(recorder.visible().partial, false);

  const ordinaryCapture = recorder.visible()[drsCaptureKey];
  weight(recorder, DrsPhase.waiting, 10500);
  recorder.status(WAITING, 500);
  assert.equal(recorder.visible().samples.length, 1);
  const running = { ...WAITING, phase: DrsPhase.brewing, timer_start_ms: 500, first_drop_ms: 1000 };
  weight(recorder, DrsPhase.brewing, 11000);
  recorder.status(running, 500);
  weight(recorder, DrsPhase.finished, 11500, false);
  recorder.status({ ...running, phase: DrsPhase.finished, result: RESULT }, 500);
  const ordinary = recorder.visible();
  assert.equal(ordinary[drsCaptureKey], ordinaryCapture);
  assert.equal(ordinary[drsPracticeKey], undefined);
  assert.equal(ordinary.partial, false);
  assert.deepEqual(Array.from(ordinary.samples, sample => sample.timer_elapsed_ms), [0, 500]);
}

console.log('DRS reconnect replaces a reused practice capture but keeps the new shot across phases');
