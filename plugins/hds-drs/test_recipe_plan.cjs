const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

const read = name => readFileSync(join(__dirname, 'assets', name), 'utf8');
const nodes = new Map();
const frames = [];
const get = id => {
  if (!nodes.has(id)) nodes.set(id, {
    clientWidth: 400,
    clientHeight: 132,
    attributes: new Map(),
    replaceChildren(...children) { this.children = children; },
    querySelector(selector) { return get(`${id} ${selector}`); },
    closest(selector) { return get(`${id} ${selector}`); },
    setAttribute(name, value) { this.attributes.set(name, value); },
    getAttribute(name) { return this.attributes.get(name); },
  });
  return nodes.get(id);
};
const window = { requestAnimationFrame(callback) { frames.push(callback); }, addEventListener() {} };
const { drsBuildRecipePlan, drsRecipeStepPace, drsRecipePresets } = runInNewContext(
  `${read('recipes.js')}\n${read('ghost.js')}\n${read('chart.js')}\n({ drsBuildRecipePlan, drsRecipeStepPace, drsRecipePresets })`, {
    document: { getElementById: get, createElementNS: () => ({ setAttribute() {} }) }, window,
  });

const fromDevice = ({ name, dose_dg, steps }) => ({ name, dose_dg,
  steps: steps.map(step => ({ target_dg: step.target_dg, seconds: step.seconds, pace_s: drsRecipeStepPace(step) })) });
const recipe = steps => ({ name: 'Plan sample', dose_dg: 160, steps });
const step = (target_dg, seconds, pace_s) => ({ target_dg, seconds, pace_s });
const asObject = result => JSON.parse(JSON.stringify(result));

const hoffmann = drsBuildRecipePlan(fromDevice(drsRecipePresets[0]));
assert.equal(hoffmann.durationMs, 120000);
assert.deepEqual(asObject(hoffmann.weight.slice(0, 4)), [[0, 0], [10000, 50], [45000, 50], [60000, 100]]);
assert.deepEqual(asObject(hoffmann.flow.slice(0, 4)), [[0, 5], [10000, 5], [10000, 0], [45000, 0]]);
assert.deepEqual(asObject(hoffmann.weight.at(-1)), [120000, 250]);

const mixed = drsBuildRecipePlan(recipe([step(500, 10, 4), step(0, 5, 0), step(800, 5, 0),
  step(0, 2, 0), step(1200, 0, 8), step(1500, 0, 0), step(0, 10, 0)]));
assert.deepEqual(asObject(mixed), {
  durationMs: 30000,
  weight: [[0, 0], [4000, 50], [10000, 50], [15000, 50], [20000, 80], [22000, 80], [30000, 120]],
  flow: [[0, 12.5], [4000, 12.5], [4000, 0], [10000, 0], [10000, 0], [15000, 0], null,
    [20000, 0], [22000, 0], [22000, 5], [30000, 5]],
});

const kasuya = drsBuildRecipePlan(fromDevice(drsRecipePresets[1]));
assert.equal(kasuya.durationMs, 210000);
assert.deepEqual(asObject(kasuya.weight.slice(0, 3)), [[0, 0], [45000, 50], [90000, 120]]);
assert.equal(kasuya.flow.length, 0);
for (const invalid of [null, recipe([]), recipe([step(500, 0, 0), step(0, 10, 0)]),
  recipe([step(0, 10, 0)]), recipe([step(500, 10, 11)]), recipe([step(500, 10)]),
  recipe([step(500, 10, 0), step(400, 0, 4)]), recipe(Array(17).fill(step(500, 1, 0)))]) {
  assert.equal(drsBuildRecipePlan(invalid), null);
}

const trace = grams => ({ timer_start_ms: 0, samples: [0, grams].map((weight_g, index) => ({
  timer_elapsed_ms: index * 1000, weight_g, flow_g_s: weight_g, segment: 0,
})) });
const render = (actual, ghost, target, plan) => {
  window.renderDrsCharts(actual, ghost, target, plan);
  frames.shift()();
};
const graph = id => get(`${id}-chart`);
const value = (id, selector) => graph(id).querySelector(selector).getAttribute('d');
const legend = id => graph(id).closest('figure').querySelector('.chart-plan-label');
const labels = id => graph(id).querySelector('.chart-scales').children.map(node => node.textContent);

render(trace(8), trace(11), null, hoffmann);
for (const field of ['weight', 'flow']) {
  const paths = ['.chart-trace', '.chart-ghost', '.chart-plan'].map(selector => value(field, selector));
  assert.ok(paths.every(path => path.includes('L')) && new Set(paths).size === 3);
  assert.equal(legend(field).hidden, false);
  assert.ok(labels(field).includes('150 s'));
}
assert.equal(labels('weight')[0], '500');
render(null, null, null, mixed);
assert.equal(value('flow', '.chart-plan').match(/M/g).length, 2);
assert.equal(labels('flow')[0], '20');
render(null, null, null, kasuya);
assert.ok(value('weight', '.chart-plan'));
assert.equal(value('flow', '.chart-plan'), '');
assert.equal(legend('flow').hidden, true);
render(trace(8), trace(11), 7);
assert.ok(value('flow', '.chart-flow-target'));
for (const field of ['weight', 'flow']) {
  assert.equal(value(field, '.chart-plan'), '');
  assert.equal(legend(field).hidden, true);
  assert.ok(value(field, '.chart-ghost'));
  assert.ok(value(field, '.chart-trace'));
}

assert.equal([...read('index.html').matchAll(/class="chart-plan-label" hidden>Recipe plan/g)].length, 2);
assert.match(read('style.css'), /\.chart-plan\s*\{[^}]*--target-below[^}]*stroke-dasharray:\s*6 3/);
