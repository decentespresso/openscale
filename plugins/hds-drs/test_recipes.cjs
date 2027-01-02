const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const { filters } = require('./test_catalog.cjs');

const script = readFileSync(join(__dirname, 'assets', 'recipes.js'), 'utf8');
const {
  drsRecipeDecigrams, drsRecipeFormat, drsLegacyRecipeFormat, drsRecipeLibraryKey, drsRecipePresets,
  drsRecipeCueLimit, drsRecipeNotesLimit, drsRecipeStepPace, drsRecipeTiming, drsRecipeForScale, drsRecipeNeedsStepSupport,
  validateDrsRecipe, drsRecipeFromGhost, readDrsRecipeFile, encodeDrsRecipeFile, loadDrsRecipeLibrary,
} = runInNewContext(`${script}\n({drsRecipeDecigrams, drsRecipeFormat, drsLegacyRecipeFormat, drsRecipeLibraryKey, drsRecipePresets,
  drsRecipeCueLimit, drsRecipeNotesLimit, drsRecipeStepPace, drsRecipeTiming, drsRecipeForScale, drsRecipeNeedsStepSupport,
  validateDrsRecipe, drsRecipeFromGhost, readDrsRecipeFile, encodeDrsRecipeFile, loadDrsRecipeLibrary})`);
const [drsV60Example] = drsRecipePresets;

function checkCollection() {
  const load = files => structuredClone(runInNewContext(
    files.map(file => readFileSync(join(__dirname, file), 'utf8')).join('\n') +
    '\n[...brewCollection.pour_over, ...brewerGuides]'));
  const entries = load(['external/collection.js', 'external/pour-overs.js']);
  const wifi = load(['assets/wifi/collection.js']);
  assert.deepEqual(wifi, entries.map(({ photo, ...entry }) => entry));
  assert.equal(entries.length, filters.length);
  const names = new Set(drsRecipePresets.map(r => r.name));
  const starts = {
    'Camber V60': [[0,60],[30,200],[60,345]],
    'Partners Switch': [[0,30],[40,140],[75,240]],
    'Monarch Wave': [[0,50],[30,160],[45,220],[65,280],[90,340],[120,400]],
    'Wave on Ice': [[0,50],[30,100],[60,150]],
    'Origami on Ice': [[0,40],[40,90],[80,140]]
  };
  const plans = new Map();
  const photos = new Set();
  const setups = new Map();
  for (const [i, entry] of entries.entries()) {
    const { name, file, grams, seconds, dose, ice, iceTime } = filters[i];
    const recipe = readDrsRecipeFile(JSON.stringify(entry.document));
    assert.deepEqual(JSON.parse(encodeDrsRecipeFile(recipe)), entry.document, name);
    assert.equal(recipe.name, name);
    assert(!names.has(name), name);
    names.add(name);
    assert.equal(recipe.dose_dg, dose * 10, name);
    assert(recipe.notes && recipe.prep.brewer && recipe.prep.grind && recipe.prep.temperature_c, name);
    assert(entry.group && entry.categories.length, name);
    const setup = { group: entry.group, categories: entry.categories };
    const brewer = recipe.prep.brewer;
    if (setups.has(brewer)) assert.deepEqual(setups.get(brewer), setup, brewer);
    setups.set(brewer, setup);
    assert.equal(entry.ice_g, iceTime === 'before tare' ? ice : undefined, name);
    assert.equal(entry.ice_after_g, iceTime === 'after brewing' ? ice : undefined, name);
    const guides = entry.sources || [entry.source];
    assert(entry.adaptation && guides.length && guides.every(url => new URL(url).protocol === 'https:'), name);
    assert.equal(entry.photo.file, file + '.webp');
    assert(entry.photo.credit && entry.photo.subject, name);
    assert(!photos.has(entry.photo.file), name);
    photos.add(entry.photo.file);
    assert.equal(readFileSync(join(__dirname, 'external', entry.photo.file)).toString('ascii', 8, 12), 'WEBP');
    const plan = Array.from(recipe.steps, ({ target_dg, seconds }) => [target_dg, seconds]);
    if (starts[name]) {
      let at = 0;
      const schedule = Array.from(recipe.steps,step => {
        const row = [at,step.target_dg/10];
        at += step.seconds;
        return row;
      });
      assert.deepEqual(schedule.filter(([,g])=>g),starts[name],name);
      if (name === 'Partners Switch') {
        assert.deepEqual(schedule.slice(-2),[[150,0],[240,0]]);
        assert.deepEqual(Array.from(recipe.steps.slice(4), s=>s.cue),
          ['Close, then pour','Steep closed','Open and drain','Close and remove']);
      }
    }
    if (name === 'Stagg X Pulse') {
      assert.equal(recipe.timing,'weight');
      assert.deepEqual(plan,[[400,0],[0,30],[920,0],[1440,0],[1960,0],[2480,0],[3000,0]]);
      assert.deepEqual(Array.from(recipe.steps,drsRecipeStepPace),[8,0,10,10,10,10,10]);
    }
    const key = JSON.stringify(plan);
    if (name === 'Z1 Easy Does It') {
      const v4 = plans.get(key);
      assert.equal(v4?.name, 'Orea V4 Easy');
      assert.notEqual(recipe.prep.brewer, v4.prep.brewer);
      assert.deepEqual([v4.prep.temperature_c,recipe.prep.temperature_c], [94,96]);
    } else assert(!plans.has(key), name);
    plans.set(key,recipe);
    let water = 0;
    for (const step of recipe.steps) {
      if (!step.target_dg) continue;
      const rate = (step.target_dg / 10 - water) / drsRecipeStepPace(step);
      assert(rate >= 1 && rate <= 10, name + ' at ' + rate + ' g/s');
      water = step.target_dg / 10;
    }
    assert.equal(water, grams, name);
    assert.equal(recipe.steps.reduce((sum, step) => sum + (step.seconds || step.pace_s), 0), seconds, name);
    const config = { version: 2, mode: 'recipe', recipe: drsRecipeForScale(recipe) };
    assert(Buffer.byteLength(JSON.stringify(config)) <= 4096, name);
  }
}

checkCollection();

assert.equal(drsRecipeDecigrams('156.3'), 1563);
assert.equal(drsRecipeDecigrams('.1'), 1);
assert.equal(drsRecipeDecigrams('0.01'), NaN);
assert.equal(drsRecipeDecigrams('1e2'), NaN);
assert.equal(drsRecipeDecigrams(''), NaN);

const timed = {
  name: 'Timed', dose_dg: 160, timing: 'time',
  steps: [{ target_dg: 400, seconds: 5 }, { target_dg: 0, seconds: 30 }, { target_dg: 15000, seconds: 565 }],
};
const encoded = encodeDrsRecipeFile(timed);
assert.equal(JSON.parse(encoded).format, drsRecipeFormat);
assert.equal(drsRecipeFormat, 'openscale.drs-recipe/v2');
assert.deepEqual(JSON.parse(JSON.stringify(readDrsRecipeFile(encoded))), timed);
for (const color of ['mint','rose','amber','blue','plum','gold','teal','iris']) {
  const styled = { ...timed, cover: { icon: 'robot', color } };
  assert.deepEqual(structuredClone(readDrsRecipeFile(encodeDrsRecipeFile(styled))), styled);
  assert.deepEqual(structuredClone(drsRecipeForScale(styled)), timed);
}
assert.deepEqual(structuredClone(validateDrsRecipe({ ...timed, cover: { icon:'robot', color:'bad"class' } })), timed);
assert.deepEqual(structuredClone(validateDrsRecipe({ ...timed, cover: { icon:'<script>', color:'mint' } })), timed);
assert.deepEqual(structuredClone(readDrsRecipeFile(JSON.stringify({ format: drsLegacyRecipeFormat, recipe: timed }))), timed);
for (const preset of drsRecipePresets) {
  assert.ok(preset.notes.length > 0);
  assert.deepEqual(structuredClone(readDrsRecipeFile(encodeDrsRecipeFile(preset))), structuredClone(preset));
  assert.equal(drsRecipeForScale(preset).notes, undefined);
  assert.equal(drsRecipeForScale(preset).prep, undefined);
  assert.equal(drsRecipeNeedsStepSupport(drsRecipeForScale(preset)), true);
}
assert.equal(drsV60Example.name, 'Hoffmann 1-Cup');
assert.equal(drsV60Example.dose_dg, 150);
assert.equal(drsV60Example.timing, 'time');
assert.deepEqual(JSON.parse(encodeDrsRecipeFile(drsV60Example)).recipe.steps.map(({ target_dg, seconds }) =>
  [target_dg, seconds]), [[500, 10], [0, 35], [1000, 15], [0, 10], [1500, 10],
  [0, 10], [2000, 10], [0, 10], [2500, 10]]);
assert.equal(drsV60Example.steps[0].cue, 'Bloom');
assert.equal(drsV60Example.steps[1].cue, 'Swirl gently');
assert.ok(drsRecipePresets[1].steps.every(step => drsRecipeStepPace(step) === 0));
assert.equal(drsRecipePresets[1].prep.temperature_c, 92);
assert.equal(drsRecipePresets[2].steps[0].cue, 'Pour in circles');
assert.equal(validateDrsRecipe({ ...timed, name: ' Timed ' }).name, timed.name);
assert.throws(() => readDrsRecipeFile('{}'), /not a SofronioDRS/i);
assert.throws(() => validateDrsRecipe({ ...timed, name: 'Line\nfeed' }), /printable ASCII/);
assert.throws(() => validateDrsRecipe({ ...timed, dose_dg: '160' }), /dose/);
assert.throws(() => validateDrsRecipe({ ...timed, steps: timed.steps.slice(1) }), /first step/);
assert.throws(() => validateDrsRecipe({ ...timed, steps: Array(17).fill(timed.steps[0]) }), /16 steps/);
assert.throws(() => validateDrsRecipe({ ...timed, steps: [...timed.steps, { target_dg: 15001, seconds: 1 }] }), /1500 g/);
assert.throws(() => validateDrsRecipe({ ...timed, steps: [timed.steps[0], timed.steps[0]] }), /increasing/);
assert.throws(() => validateDrsRecipe({ ...timed, steps: [{ target_dg: 400, seconds: 0 }] }), /timing must match/);
assert.throws(() => validateDrsRecipe({ ...timed, timing: 'weight' }), /timing must match/);
assert.throws(() => validateDrsRecipe({ ...timed, steps: [...timed.steps, { target_dg: 0, seconds: 1 }] }), /600 seconds/);

const mixed = {
  name: 'Mixed', dose_dg: 160, timing: 'mixed',
  steps: [{ target_dg: 550, seconds: 0, pace_s: 9, cue: ' Bloom ' },
    { target_dg: 0, seconds: 30, pace_s: 0, cue: 'Swirl' },
    { target_dg: 1500, seconds: 22, pace_s: 0, cue: '   ' }],
  notes: 'Rinse filter\nThen tare.',
  prep: { brewer: ' V60-02 ', grind: 'Medium-fine', temperature_c: 93.5 },
};
const normalized = validateDrsRecipe(mixed);
assert.equal(drsRecipeTiming(normalized.steps), 'mixed');
assert.deepEqual(structuredClone(normalized.steps), [
  { target_dg: 550, seconds: 0, pace_s: 9, cue: 'Bloom' }, { target_dg: 0, seconds: 30, cue: 'Swirl' },
  { target_dg: 1500, seconds: 22, pace_s: 0 },
]);
assert.deepEqual(structuredClone(normalized.prep), { brewer: 'V60-02', grind: 'Medium-fine', temperature_c: 93.5 });
assert.deepEqual(structuredClone(readDrsRecipeFile(encodeDrsRecipeFile(mixed))), structuredClone(normalized));
assert.deepEqual(Array.from(normalized.steps, drsRecipeStepPace), [9, 0, 0]);
assert.deepEqual(Array.from(timed.steps, drsRecipeStepPace), [5, 0, 565]);
assert.equal(drsRecipeNeedsStepSupport(drsRecipeForScale(timed)), false);
assert.equal(drsRecipeNeedsStepSupport(drsRecipeForScale({ ...timed,
  steps: timed.steps.map(step => ({ ...step, pace_s: drsRecipeStepPace(step) })),
})), false);
assert.throws(() => validateDrsRecipe({ ...mixed, timing: 'weight' }), /timing must match/);
assert.throws(() => validateDrsRecipe({ ...mixed, prep: { temperature_c: 101 } }), /temperature/);
for (const [index, fields, error] of [
  [0, { pace_s: 601 }, /pace time/], [0, { pace_s: 2.5 }, /pace time/], [1, { pace_s: 1 }, /pace time/],
  [2, { pace_s: 23 }, /pace time/], [1, { seconds: 0 }, /valid whole-second/],
  [0, { cue: '\u00e9' }, /printable ASCII/], [1, { cue: 'x'.repeat(drsRecipeCueLimit + 1) }, /printable ASCII/],
]) {
  const steps = mixed.steps.map((step, at) => at === index ? { ...step, ...fields } : step);
  assert.throws(() => validateDrsRecipe({ ...mixed, steps }), error);
}

const ghost = Object.freeze({ name: 'Measured', start_s: 0,
  weights_dg: Object.freeze([0, 100, 200, 201, 199, 201, 200, 300, 400, 400, 400, 400, 400]) });
const estimated = drsRecipeFromGhost(ghost, 16.3);
assert.deepEqual(JSON.parse(JSON.stringify(estimated)), {
  name: 'Measured', dose_dg: 163, timing: 'time',
  steps: [{ target_dg: 200, seconds: 2 }, { target_dg: 0, seconds: 4 },
    { target_dg: 400, seconds: 2 }, { target_dg: 0, seconds: 4 }],
});
const longRecipe = drsRecipeFromGhost({ ...ghost,
  weights_dg: [0, ...Array.from({ length: 20 }, (_, index) => Array(6).fill(100 * (index + 1))).flat()] }, 16);
assert.equal(longRecipe.steps.length, 16);
assert.equal(longRecipe.steps.at(-1).target_dg, 2000);
assert.equal(longRecipe.steps.reduce((total, step) => total + step.seconds, 0), 120);
assert.throws(() => drsRecipeFromGhost({ ...ghost, weights_dg: [0, 1, 2, 1] }, 16), /No measurable pour/);
assert.throws(() => drsRecipeFromGhost({ ...ghost, weights_dg: [0, 15001] }, 16), /1500 g/);
assert.throws(() => drsRecipeFromGhost(ghost, 0), /dose/);

const storage = { getItem(key) {
  assert.equal(key, drsRecipeLibraryKey);
  return JSON.stringify([null, { ...drsV60Example, notes: 'Swirl gently\nLift when drained.' }, timed,
    { ...timed, dose_dg: 120 }, { ...timed, name: 'Long notes', notes: 'a'.repeat(drsRecipeNotesLimit + 1) }]);
} };
const [hoffmann, savedTimed, longNotes] = loadDrsRecipeLibrary(storage);
assert.equal(hoffmann.notes, 'Swirl gently\nLift when drained.');
assert.equal(savedTimed.dose_dg, 160);
assert.equal(savedTimed.notes, undefined);
assert.equal(longNotes.notes.length, drsRecipeNotesLimit);
assert.equal(loadDrsRecipeLibrary({ getItem: () => 'damaged' }).length, 0);

async function checkTransfer() {
  const sent = [];
  const nextReads = [];
  let afterPost;
  let doseResult = 'applied';
  let time = 0;
  let reads = 0;
  let status = { version: 2, device_id: 'scale', boot_id: 1, ready: true, mode: 'free', name: null,
    custom_recipe: null, state: 'idle', id: 0 };
  const file = name => readFileSync(join(__dirname, 'assets', name), 'utf8');
  const client = runInNewContext(`${script}\n${file('recording.js')}\n${file('device-transfer.js')}\n` +
      '({ drsProbeOnConnect, drsProbeOnClose, drsRefreshDevice, drsConfirmedRecipe, drsSelectedRecipeSteps, drsTransfer, drsDefaultDoseState, drsObserveDefaultDose })', {
    AbortSignal, Event, performance: { now: () => time }, setTimeout, clearTimeout,
    document: { addEventListener() {}, dispatchEvent() {}, getElementById: () => ({ addEventListener() {} }) },
    fetch: async (_url, options) => {
      if (options.method !== 'POST') {
        reads++;
        return nextReads.length ? nextReads.shift()() : { ok: true, json: async () => ({ ...status }) };
      }
      assert.equal(options.headers['X-HDS-Device-ID'], 'scale');
      const body = JSON.parse(options.body);
      sent.push(body);
      if (body.mode === 'default_dose') {
        const id = 100 + sent.length;
        const doses = { ...status.default_doses_dg };
        if (doseResult === 'applied') doses[body.method] = body.dose_dg;
        status = { ...status, default_doses_dg: doses, dose_update: { id, state: doseResult === 'unchanged' ? 'applied' : doseResult } };
        return { status: 202, json: async () => ({ id }) };
      }
      status = { ...status, mode: body.mode, name: body.recipe?.name ?? null, state: 'applied', id: sent.length };
      afterPost?.();
      return { status: 202, json: async () => ({ id: sent.length }) };
    },
  });
  const use = recipe => client.drsTransfer({ version: 2, mode: 'recipe', recipe });
  const setDose = (method, dose_dg) => client.drsTransfer({ version: 2, mode: 'default_dose', method, dose_dg });
  await client.drsProbeOnConnect();
  assert.equal(client.drsDefaultDoseState(1), null);
  await assert.rejects(setDose('espresso', 195), /cannot save a default dose/);
  for (const recipe of [mixed, ...drsRecipePresets]) {
    await assert.rejects(use(recipe), /Update the scale firmware/);
  }
  assert.equal(sent.length, 0);
  await use({ ...timed, notes: mixed.notes, prep: mixed.prep });
  assert.deepEqual(sent[0].recipe, timed);
  status = { ...status, recipe_steps: 2 };
  await use(mixed);
  assert.deepEqual(sent[1].recipe, structuredClone(drsRecipeForScale(mixed)));
  assert.equal(client.drsConfirmedRecipe(mixed.name), mixed);
  const active = { name: mixed.name, count: mixed.steps.length, dose_g: mixed.dose_dg / 10 };
  assert.equal(client.drsSelectedRecipeSteps(active), mixed.steps);
  assert.equal(client.drsSelectedRecipeSteps({ ...active, count: active.count + 1 }), null);

  status = { ...status, default_doses_dg: { pour: 180, espresso: 161 }, dose_update: { id: 0, state: 'idle' } };
  await client.drsRefreshDevice();
  await assert.rejects(setDose('pour', 195), /cannot save a default dose/);
  await assert.rejects(setDose('espresso', 196), /cannot save a default dose/);
  assert.equal(sent.length, 2);
  assert.equal(client.drsDefaultDoseState(1).decigrams, 161);
  await setDose('espresso', 195);
  assert.deepEqual(sent[2], { version: 2, mode: 'default_dose', method: 'espresso', dose_dg: 195 });
  assert.equal(client.drsDefaultDoseState(0).decigrams, 180);
  assert.equal(client.drsDefaultDoseState(1).decigrams, 195);
  assert.equal(client.drsConfirmedRecipe(mixed.name), mixed);
  assert.equal(client.drsSelectedRecipeSteps(active), mixed.steps);
  doseResult = 'unchanged';
  await assert.rejects(setDose('espresso', 200), /saved dose did not match/);
  doseResult = 'rejected';
  await assert.rejects(setDose('espresso', 200), /did not apply the default dose/);
  assert.equal(client.drsDefaultDoseState(1).decigrams, 195);
  status = { ...status, default_doses_dg: { ...status.default_doses_dg, espresso: 210 } };
  await assert.rejects(setDose('espresso', 205), /scale default changed/);
  assert.equal(sent.length, 5);
  assert.equal(client.drsDefaultDoseState(1).decigrams, 210);

  const before = reads;
  client.drsObserveDefaultDose(1, 21);
  client.drsObserveDefaultDose(1, Infinity);
  client.drsObserveDefaultDose(1, 0.1);
  assert.equal(reads, before);
  status = { ...status, default_doses_dg: { ...status.default_doses_dg, espresso: 211 } };
  client.drsObserveDefaultDose(1, 21.1);
  client.drsObserveDefaultDose(1, 21.1);
  assert.equal(reads, before + 1);
  assert.equal(client.drsDefaultDoseState(1).decigrams, 210);
  await client.drsRefreshDevice();
  assert.equal(client.drsDefaultDoseState(1).decigrams, 211);
  time = 1999;
  client.drsObserveDefaultDose(1, 22);
  assert.equal(reads, before + 1);
  time++;
  client.drsObserveDefaultDose(1, 22);
  assert.equal(reads, before + 2);
  await client.drsRefreshDevice();
  assert.equal(client.drsDefaultDoseState(1).decigrams, 211);
  status = { ...status, state: 'idle', id: 0 };
  await client.drsRefreshDevice();
  assert.equal(client.drsConfirmedRecipe(mixed.name), null);
  assert.equal(client.drsSelectedRecipeSteps(active), null);

  const free = () => client.drsTransfer({ version: 2, mode: 'free' });
  const overload = () => ({ ok: false, status: 503 });
  const timeout = () => { throw new DOMException('Timed out', 'TimeoutError'); };
  const relativeCounts = async (action, newReads, newPosts) => {
    const before = [reads, sent.length];
    await action();
    assert.deepEqual([reads - before[0], sent.length - before[1]], [newReads, newPosts]);
  };

  nextReads.push(overload);
  await relativeCounts(free, 3, 1);
  afterPost = () => nextReads.push(overload);
  nextReads.push(timeout);
  await relativeCounts(() => use(mixed), 4, 1);
  afterPost = timeout;
  await relativeCounts(() => assert.rejects(free, { name: 'TimeoutError' }), 1, 1);
  afterPost = undefined;

  nextReads.push(overload, timeout);
  await relativeCounts(() => assert.rejects(free, /Cannot read scale status/), 2, 0);
  status = { ...status, ready: false };
  await relativeCounts(() => assert.rejects(free, /scale is busy/), 1, 0);
  status = { ...status, ready: true, boot_id: 2 };
  await relativeCounts(() => assert.rejects(free, /Scale connection changed/), 1, 0);
  nextReads.push(() => ({ ok: false, status: 404 }));
  await relativeCounts(() => assert.rejects(free, /Scale brew settings unavailable/), 1, 0);

  await client.drsRefreshDevice();
  nextReads.push(() => { client.drsProbeOnClose(); return overload(); });
  await relativeCounts(() => assert.rejects(free, /Scale connection changed/), 1, 0);
}

async function checkActiveRecipePreparation() {
  const original = drsV60Example;
  const edited = { ...original, notes: 'Notes for 260 g.', prep: { grind: 'Fine' },
    steps: original.steps.map((step, index) => index === original.steps.length - 1
      ? { ...step, target_dg: 2600 } : step) };
  const withPace = { ...original, notes: 'Pace set to five seconds.',
    steps: original.steps.map((step, index) => index === 0 ? { ...step, pace_s: 5 } : step) };
  const samePlan = { ...original, notes: 'Unsynced alternatives.',
    steps: original.steps.map((step, index) => index === 0 ? { ...step, cue: 'Other cue' } : step) };
  const plan = recipe => recipe.steps.map(({ target_dg, seconds, ...step }) => ({
    target_dg, seconds, pace_s: drsRecipeStepPace({ target_dg, seconds, ...step }),
  }));
  const elements = new Map();
  const events = {};
  const get = id => {
    if (!elements.has(id)) elements.set(id, { addEventListener() {} });
    return elements.get(id);
  };
  let local = edited;
  let deviceSteps = null;
  let confirmed = null;
  let customSlot = original.name;
  const source = readFileSync(join(__dirname, 'assets', 'recipe-guide.js'), 'utf8');
  const makeGuide = runInNewContext(`${script}\n${source}\nmakeDrsRecipeGuide`, {
    document: { getElementById: get, addEventListener(type, handler) { events[type] = handler; } },
    window: { localStorage: { getItem: () => JSON.stringify([local]) } },
    drsConfirmedRecipe: () => confirmed,
    drsSelectedRecipeSteps: () => deviceSteps,
    drsSelectedRecipeName: () => original.name,
    drsCustomRecipeName: () => customSlot,
  });
  const render = () => guide.show(true, 0);
  const guide = makeGuide(() => {}, render);
  const notes = () => get('recipe-guide-notes').textContent;
  const settled = () => new Promise(setImmediate);
  guide.observe({ drs_guide: { name: original.name, count: original.steps.length, dose_g: 15, phase: 'setup' } }, 'drs_guide');
  render();
  assert.equal(notes(), '');
  await settled();
  assert.equal(notes(), '');
  deviceSteps = plan(edited);
  render();
  assert.equal(notes(), edited.notes);
  assert.equal(get('recipe-guide-setup').textContent, 'Fine');
  deviceSteps = plan(original);
  render();
  assert.equal(notes(), '');
  customSlot = 'Other recipe';
  render();
  assert.equal(notes(), original.notes);

  local = null;
  customSlot = original.name;
  events['drs-recipe-prep']();
  await settled();
  assert.equal(notes(), '');

  local = withPace;
  deviceSteps = plan(withPace);
  events['drs-recipe-prep']();
  assert.equal(notes(), '');
  await settled();
  assert.equal(notes(), withPace.notes);
  deviceSteps = plan(withPace).map(({ pace_s, ...step }) => step);
  render();
  assert.equal(notes(), '');

  local = samePlan;
  deviceSteps = plan(original);
  events['drs-recipe-prep']();
  await settled();
  assert.equal(notes(), '');
  assert.equal(get('recipe-guide-dose').textContent, 'Preparation \u00b7 15 g coffee');
  confirmed = samePlan;
  render();
  assert.equal(notes(), samePlan.notes);
  confirmed = null;
  deviceSteps = null;
  customSlot = 'Other recipe';
  render();
  await settled();
  assert.equal(notes(), original.notes);
}

checkTransfer().then(checkActiveRecipePreparation).then(() => console.log('SofronioDRS recipe model, preparation, and transfer checks passed')).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
