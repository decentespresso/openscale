const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

const assets = ['recording.js', 'drs-targets.js', 'brew-tools.js']
  .map(name => readFileSync(join(__dirname, 'assets', name), 'utf8'));
const { DrsPhase, drsCaptureKey, drsDefaultTargets, drsCheckedTargets, makeDrsBrewTools } = runInNewContext(
  [...assets, '({ DrsPhase, drsCaptureKey, drsDefaultTargets, drsCheckedTargets, makeDrsBrewTools })'].join('\n'));

const oldSettings = drsCheckedTargets({ pour: { enabled: true, ratio: 16, below: 2, above: 3 }, flow: drsDefaultTargets.flow });
assert.equal(oldSettings.espresso, null);
assert.equal(oldSettings.pour.ratio, 16);
let settings = oldSettings;
let position;
let shot;
const recorder = { position: () => position, visible: () => shot };
const tools = makeDrsBrewTools(recorder, () => settings, () => {});

function receive(phase, startPhase, capture, dose = 18) {
  position = { phase, id: phase === DrsPhase.idle ? 0 : 1 };
  shot = capture ? { [drsCaptureKey]: capture, dose_g: dose, target_g: 36, target_min_g: 34 } : null;
  tools.observe({ enabled: true, mode: 1, startPhase, timerRunning: phase === DrsPhase.brewing });
}

const espresso = { enabled: true, ratio: 2.5, below: 3, above: 1 };
const first = Symbol();
receive(DrsPhase.idle, 'idle');
receive(DrsPhase.waiting, 'awaiting_drop', first);
assert.equal(tools.targetFor(shot), null);
settings = drsCheckedTargets({ ...settings, espresso });
receive(DrsPhase.brewing, 'idle', first);
assert.equal(tools.targetFor(shot), null);

const second = Symbol();
receive(DrsPhase.idle, 'taring');
settings = drsCheckedTargets({ ...settings, espresso: { ...espresso, ratio: 3 } });
receive(DrsPhase.waiting, 'awaiting_drop', second, NaN);
assert.equal(tools.targetFor(shot), undefined);
receive(DrsPhase.brewing, 'idle', second);
assert.deepEqual(structuredClone(tools.targetFor(shot)), { target_g: 45, target_min_g: 42, target_max_g: 46 });
receive(DrsPhase.finished, 'idle', second);
assert.equal(tools.targetFor(shot).target_g, 45);
assert.equal(shot.target_g, 36);

settings = drsCheckedTargets({ ...settings, espresso: { ...espresso, enabled: false } });
const third = Symbol();
receive(DrsPhase.idle, 'idle');
receive(DrsPhase.waiting, 'awaiting_drop', third);
assert.equal(tools.targetFor(shot).target_g, null);
tools.disconnect();
receive(DrsPhase.brewing, 'idle', Symbol());
assert.equal(tools.targetFor(shot), null);

console.log('Espresso target follows the scale or freezes the browser override at tare');
