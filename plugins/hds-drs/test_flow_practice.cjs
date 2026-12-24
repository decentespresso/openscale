const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

const script = readFileSync(join(__dirname, 'assets', 'flow-practice.js'), 'utf8');
const { drsFlowBounds, makeDrsFlowPractice } = runInNewContext(`${script}\n({ drsFlowBounds, makeDrsFlowPractice })`);

function samples(rows) {
  return rows.map(([timer_elapsed_ms, weight_g, flow_g_s, segment = 0]) => ({
    timer_elapsed_ms, weight_g, flow_g_s, segment,
  }));
}

function check(score, deviation, seconds, inBand) {
  assert.ok(score);
  assert.ok(Math.abs(score.deviation - deviation) < 1e-10, `deviation: ${score.deviation}`);
  assert.equal(score.seconds, seconds);
  if (inBand === null) assert.equal(score.inBand, null);
  else assert.ok(Math.abs(score.inBand - inBand) < 1e-10, `in band: ${score.inBand}`);
}

const constant = samples([[0, 0, 2], [700, 1.4, 2], [3700, 7.4, 2]]);
check(makeDrsFlowPractice({ target: 2, tolerance: 0.1 }).update(constant), 0, 3, 100);
check(makeDrsFlowPractice({ target: 3, tolerance: 0.1 }).update(constant), 0, 3, 0);
check(makeDrsFlowPractice().update(constant), 0, 3, null);

assert.equal(drsFlowBounds(0.1, 0.2).lower, 0);
assert.equal(drsFlowBounds(0.1, 0.2).upper, 0.3);
for (const [target, tolerance, value, percent] of [[0.4, 0.3, 0.1, 100], [0.7, 0.1, 0.8, 100], [0.1, 0.2, 0.3001, 0]]) {
  const edge = constant.map(sample => ({ ...sample, flow_g_s: value }));
  check(makeDrsFlowPractice({ target, tolerance }).update(edge), 0, 3, percent);
}

const ramp = samples([[0, 0, 0], [3700, 7, 3.7]]);
check(makeDrsFlowPractice({ target: 1.2, tolerance: 0.5 }).update(ramp), Math.sqrt(0.75), 3, 100 / 3);

const pauses = samples([[0, 0, 2], [700, 1.4, 2], [1700, 3.4, 2], [2700, 4.4, 0], [3700, 4.4, 0]]);
check(makeDrsFlowPractice({ target: 2, tolerance: 0.5 }).update(pauses), Math.sqrt(7) / 3, 3, 125 / 3);

const duplicateAndReversed = samples([
  [0, 0, 2], [0, 500, 60], [1000, 2, 2], [900, 600, 80], [3700, 7.4, 2],
]);
check(makeDrsFlowPractice().update(duplicateAndReversed), 0, 3, null);

const observedSegments = samples([[0, 0, 2], [1700, 3.4, 2], [10000, 50, 2, 1], [12700, 55.4, 2, 1]]);
check(makeDrsFlowPractice({ target: 2, tolerance: 0 }).update(observedSegments), 0, 3, 100);
const gapMass = samples([[0, 0, 1], [1700, 1, 1], [10000, 50, 1, 1], [12700, 51, 1, 1]]);
assert.equal(makeDrsFlowPractice().update(gapMass), null);

const invalidInterval = samples([[0, 0, 1], [700, 1, 1], [1300, 2, NaN], [1500, 3, 1], [4500, 6, 1]]);
check(makeDrsFlowPractice().update(invalidInterval), 0, 3, null);
assert.equal(makeDrsFlowPractice().update(samples([[0, 0, 2], [3699, 7, 2]])), null);
assert.equal(makeDrsFlowPractice().update(samples([[0, 0, 2], [3700, 2.9, 2]])), null);

const incremental = makeDrsFlowPractice();
assert.equal(incremental.update(constant.slice(0, 2)), null);
check(incremental.update(constant), 0, 3, null);
check(incremental.update([...constant, ...samples([[4700, 9.4, 2]])]), 0, 4, null);
assert.equal(incremental.update([]), null);
assert.equal(incremental.update(constant.map(sample => ({ ...sample, timer_elapsed_ms: null }))), null);
check(incremental.update(constant), 0, 3, null);
check(incremental.update([...constant.slice(0, 2), ...samples([[3700, 8, 8]])]), Math.sqrt(3), 3, null);

console.log('DRS flow practice scores elapsed flow, pauses, and recorder segments');
