const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

function dashboard(folder, interval) {
  let now = 0, pending, position;
  const read = path => readFileSync(join(__dirname, path), 'utf8');
  const context = {
    performance: { now: () => now },
    requestAnimationFrame(fn) { pending = fn; return 1; },
    cancelAnimationFrame() { pending = null; },
    matchMedia: () => ({ matches: context.reduced }),
    $: () => ({ clientWidth: 365, clientHeight: 200, getContext: () => canvas }),
    window: { devicePixelRatio: 1 }, getComputedStyle: () => ({ getPropertyValue: () => '#ffffff' }),
    onScale: folder === 'assets/wifi', live: true, interval, clock: String,
  };
  const canvas = new Proxy({
    arc(x) { position = (x - 35) * 100; },
    createLinearGradient: () => ({ addColorStop() {} }),
  }, { get: (target, key) => target[key] ?? (() => {}) });
  const update = runInNewContext([
    read('assets/recording.js'), read('assets/ghost.js'), read(folder + '/instrument.js'),
    `current = { graph: {} };
     plottedId = 1;
     shot = drsCapture({id: 1}, false);
     (samples, done) => {
       shot.samples = samples;
       updateGraph(samples, done, interval);
     }`
  ].join('\n'), context);
  return {
    update,
    reduced() { context.reduced = true; },
    at(ms) {
      now = ms;
      const draw = pending;
      pending = null;
      draw?.(ms);
      return Math.round(position);
    },
  };
}

for (const [folder, interval] of [['assets/wifi',500], ['assets/wifi',200], ['assets/wifi',100], ['external',100]]) {
  const view = dashboard(folder, interval);
  const point = (ms, segment = 0) => Object.freeze({
    timestamp: ms + 1000, timer_elapsed_ms: ms, segment, weight_g: ms / 200, flow_g_s: 5,
  });
  const samples = [point(0), point(interval)];
  view.update(samples.slice(0,1));
  assert.equal(view.at(0),0);
  view.update(samples);
  assert.equal(view.at(interval / 2),interval / 2);
  view.update(samples.map(p => ({...p})));
  assert.equal(view.at(interval * .75),interval * .75);
  view.update([...samples, point(2 * interval)]);
  assert.equal(view.at(interval * .75),interval * .75);
  assert.equal(view.at(interval * 1.75),2 * interval);
  assert.equal(view.at(interval * 3),2 * interval);
  const gap = [...samples, point(2 * interval), point(6 * interval,1)];
  view.update(gap);
  assert.equal(view.at(interval * 3),6 * interval);
  const end = [...gap, point(7 * interval,1)];
  view.update(end);
  view.update(end,true);
  assert.equal(view.at(interval * 3),7 * interval);
  view.reduced();
  view.update([...end, point(8 * interval,1)]);
  assert.equal(view.at(interval * 3),8 * interval);
}
console.log('DRS graph cadence, status refresh, early arrival, gaps, final and reduced motion passed');
