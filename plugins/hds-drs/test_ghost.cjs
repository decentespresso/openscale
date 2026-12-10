const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const { makeRecipeDatabase } = require('./test_recipe_storage_fake.cjs');

let focused;
const makeNode = () => ({
  attributes: new Map(),
  children: [],
  dataset: {},
  validity: { badInput: false },
  get firstElementChild() { return this.children[0]; },
  get options() { return this.children; },
  clientWidth: 350,
  content: { cloneNode() { return makeNode(); } },
  setAttribute(key, value) { this.attributes.set(key, value); },
  getAttribute(key) { return this.attributes.get(key); },
  hasAttribute(key) { return this.attributes.has(key); },
  removeAttribute(key) { this.attributes.delete(key); },
  addEventListener(type, handler) { this[type === 'close' ? 'onclose' : type] = handler; },
  append(...children) { this.children = [...this.children, ...children]; },
  replaceChildren(...children) { this.children = children; },
  querySelector(key) { return this[key] ??= makeNode(); },
  closest(key) { return this.querySelector(key); },
  focus() { focused = this; },
  matches(selector) { return selector === ':popover-open' && Boolean(this.source); },
  showPopover({ source }) { this.source = source; },
  hidePopover() { this.source = null; },
  showModal() { this.open = true; },
  close(value) { this.returnValue = value; this.open = false; this.onclose?.(); },
});

const point = (timer_elapsed_ms, weight_g, segment = 0) => ({ timer_elapsed_ms, weight_g, flow_g_s: weight_g / 3, segment });
const shot = { mode: 0, dose_g: 16, timer_start_ms: 0, result: {}, samples: [point(250, -0.5), point(1250, 9.5), point(2250, 19.5)] };
const entry = { key: 1, mode: 0, name: 'Éthiopie long reference', weight: 20, precision: 1, duration: 2, savedAt: 0 };
const espresso = { ...entry, key: 2, mode: 1 };
const comparison = { ...entry, key: 3, name: 'Comparison shot' };
const comparisonShot = { ...shot, samples: [point(250, 1.5), point(1250, 11.5), point(2250, 21.5)] };
const frames = [];
const docEvents = {};
const library = new Map();
const recipeDb = makeRecipeDatabase();
function makeDocumentNodes() {
  const elements = new Map();
  const get = id => {
    if (!elements.has(id)) elements.set(id, Object.assign(makeNode(), { id }));
    return elements.get(id);
  };
  get('recipe-step-template').content.firstElementChild = {
    cloneNode() {
      const controls = (field, keys) => keys.map(key => Object.assign(makeNode(), { dataset: { [field]: key } }));
      const selectors = {
        '[data-step-field]': controls('stepField', ['kind', 'advance', 'target', 'time', 'cue']),
        '[data-step-action]': controls('stepAction', ['insert', 'duplicate', 'up', 'down', 'remove']),
      };
      return Object.assign(makeNode(), { querySelectorAll: selector => selectors[selector] ?? [] });
    },
  };
  return get;
}
const get = makeDocumentNodes();
let transfer;
let finishTransfer;
let failTransfer;
let connected = false;
let discardPrompts = 0;
let confirmDeletion = false;
let lastConfirmation;
let records = [entry, comparison, espresso];
const dispatched = [];
const html = readFileSync(join(__dirname, 'assets', 'index.html'), 'utf8');
const use = get('recipe-use');
const save = get('recipe-save');
use.textContent = html.match(/id="recipe-use"[^>]*>([^<]+)<\/button>/)[1];
const context = {
  Event,
  indexedDB: recipeDb,
  Option: function Option(text, value) { this.text = text; this.value = value; },
  window: {
    requestAnimationFrame(callback) { frames.push(callback); }, addEventListener() {},
    localStorage: { getItem: key => library.get(key) ?? null },
  },
  document: {
    get activeElement() { return focused; },
    getElementById: get, createElementNS: makeNode, createElement: makeNode,
    addEventListener(event, callback) { docEvents[event] = [...(docEvents[event] ?? []), callback]; },
    dispatchEvent(event) { dispatched.push(event.type); },
  },
  makeDrsHistory: () => ({
    list: async () => records,
    read: async key => key === comparison.key ? comparisonShot : key === espresso.key ? { ...shot, mode: 1 } : shot,
    remove: async key => {
      records = records.filter(record => record.key !== key);
      return true;
    },
  }),
  async confirmDrsAction(options) {
    lastConfirmation = options;
    if (options.action === 'Discard changes') discardPrompts++;
    return options.action === 'Delete shot' && confirmDeletion;
  },
  formatHeldTimer: seconds => `${seconds}s`,
  drsDeviceAvailable: () => connected,
  drsRecipeDeviceIssue: () => connected ? '' : 'Connect to the scale to use a recipe.',
  drsRecipeNeedsRefresh: () => false,
  drsDeviceCanApply: () => connected,
  drsCustomRecipeName: () => null,
  drsSelectedRecipeName: () => transfer?.recipe?.name ?? null,
  drsRefreshDevice: async () => {},
  drsTransfer: packet => {
    transfer = packet;
    return new Promise((resolve, reject) => { finishTransfer = resolve; failTransfer = reject; });
  },
};
const sources = ['ghost.js', 'chart.js', 'history-panel.js', 'recipes.js', 'recipe-panel.js']
  .map(name => readFileSync(join(__dirname, 'assets', name), 'utf8'));
const { drsReferenceWeight, drsGhostPacket, makeDrsHistoryPanel } = runInNewContext(
  [...sources, '({ drsReferenceWeight, drsGhostPacket, makeDrsHistoryPanel })'].join('\n'), context);
const plain = value => JSON.parse(JSON.stringify(value));
const stepField = (row, key) => row.querySelectorAll('[data-step-field]').find(input => input.dataset.stepField === key);

assert.equal(get('recipe-reader').hidden, false);
assert.equal(get('recipe-editor-details').hidden, true);
assert.equal(get('recipe-steps').children.length, 0);
assert.deepEqual(get('recipe-reader-facts').children.map(item => item.textContent), ['Coffee', '15 g', 'Water', '250 g']);
assert.equal(get('recipe-reader-method').children[0].children[0].textContent, 'Pour to 50 g');
assert.deepEqual(get('recipe-reader-method').children[1].children.map(item => item.textContent),
  ['Wait', '35 s', 'Target 50 g \u00b7 Swirl gently']);
assert.equal(transfer, undefined);
assert.equal(library.size, 0);
assert.equal(use.textContent, 'Use recipe');
assert.equal(use.disabled, true);
assert.equal(save.hidden, true);
assert.match(get('recipe-availability').textContent, /Connect to the scale/);
assert.match(get('recipe-storage').textContent, /Built into the scale/);

assert.equal(drsReferenceWeight(shot.samples, 250), -0.5);
assert.equal(drsReferenceWeight(shot.samples, 1000), 7);
assert.equal(drsReferenceWeight(shot.samples, 0), null);
assert.equal(drsReferenceWeight(shot.samples, 2251), null);
const gapped = { ...shot, samples: [...shot.samples, point(3000, 30, 1)], partial: true };
assert.equal(drsReferenceWeight(gapped.samples, 2500), null);
const sparse = { ...shot, samples: [...shot.samples, point(40000, 300)] };
assert.equal(drsReferenceWeight(sparse.samples, 3000), null);
assert.equal(drsReferenceWeight(sparse.samples, 40000), 300);
assert.equal(drsReferenceWeight([point(1000, 5)], 1000), 5);
assert.equal(drsReferenceWeight([point(0, 0), point(1500, 3)], 1000), 2);
assert.equal(drsReferenceWeight([point(0, 0), point(1501, 3)], 1000), null);
const packet = { version: 2, mode: 'ghost', ghost: { name: 'Ethiopie long re', start_s: 1, weights_dg: [70, 170] } };
assert.deepEqual(plain(drsGhostPacket(shot, entry.name)), packet);
assert.equal(drsGhostPacket(gapped, entry.name), null);
assert.equal(drsGhostPacket({ ...gapped, partial: false }, entry.name), null);
assert.equal(drsGhostPacket({ ...shot, samples: [point(0, 0), point(2000, 5)] }, ''), null);
assert.equal(drsGhostPacket({ ...shot, samples: [point(0, 0), point(1000, 3000.1)] }, ''), null);
assert.equal(drsGhostPacket({ ...shot, mode: 1 }, ''), null);
const bounded = { ...shot, samples: Array.from({ length: 601 }, (_, second) => point(second * 1000, second)) };
const full = drsGhostPacket(bounded, '');
assert.equal(full.ghost.name, 'Reference');
assert.equal(full.ghost.start_s, 0);
assert.equal(full.ghost.weights_dg.length, 601);
assert.equal(full.ghost.weights_dg.at(-1), 6000);
assert.equal(drsGhostPacket({ ...bounded, samples: [...bounded.samples, point(600001, 600)] }, ''), null);

const render = (actual, ghost, target) => {
  context.window.renderDrsCharts(actual, ghost, target);
  frames.shift()();
};
render(shot, sparse);
for (const name of ['weight-chart', 'flow-chart']) {
  const svg = get(name);
  const ghostPath = svg.querySelector('.chart-ghost').getAttribute('d');
  const actualPath = svg.querySelector('.chart-trace').getAttribute('d');
  assert.equal(ghostPath.match(/M/g).length, 2);
  assert.ok(ghostPath.startsWith(actualPath));
  assert.ok(svg.querySelector('.chart-scales').children.some(node => node.textContent === '40 s'));
}
render(shot, null);
assert.equal(get('weight-chart').querySelector('.chart-ghost').getAttribute('d'), '');
const flowChart = get('flow-chart');
const targetPath = flowChart.querySelector('.chart-flow-target');
const targetLabel = flowChart.closest('figure').querySelector('.chart-target-label');
render(null, null, 30);
assert.equal(targetPath.getAttribute('d'), 'M38.0 48.8L330.0 48.8');
assert.equal(targetLabel.textContent, 'Target 30 g/s');
assert.equal(targetLabel.hidden, false);
assert.equal(get('weight-chart').querySelector('.chart-flow-target').getAttribute('d'), '');
render(shot, sparse);
assert.equal(targetPath.getAttribute('d'), '');
assert.equal(targetLabel.hidden, true);

async function checkHistorySelection() {
  let pourOver = true;
  const panel = makeDrsHistoryPanel(() => shot, () => {}, () => pourOver);
  const dialog = get('shot-history');
  const open = get('open-shot-history').click;
  const list = get('shot-history-list');
  const menu = get('shot-history-menu');
  const compare = get('ghost-compare');
  const row = index => list.children[index].children[0];
  const pick = index => row(index).click();
  const dots = index => list.children[index].children[1];
  const actions = index => dots(index).click({ preventDefault() {} });
  const badges = index => row(index).children.find(item => item.className === 'shot-row-badges')?.children.map(item => item.textContent) ?? [];
  const recipeButton = get('open-recipes');
  await recipeButton.click();
  get('drs-recipes').close();
  assert.equal(focused, recipeButton);
  await recipeButton.click();
  recipeButton.disabled = true;
  get('drs-recipes').close();
  assert.equal(focused, get('settings-toggle'));
  recipeButton.disabled = false;
  await open();
  assert.ok(list.children.every(row => row.children.length === 2));
  await actions(2);
  assert.equal(menu.source, dots(2));
  assert.equal(compare.hidden, true);
  await actions(1);
  assert.equal(menu.source, dots(1));
  assert.equal(compare.hidden, false);
  assert.equal(panel.displayed(shot), shot);
  await actions(1);
  assert.equal(menu.source, null);
  await pick(1);
  assert.equal(panel.displayed(shot), comparisonShot);
  assert.equal(dialog.open, false);
  assert.equal(focused, get('shot-heading'));
  await open();
  assert.equal(focused, get('shot-history-heading'));
  assert.deepEqual(badges(1), ['On chart']);
  assert.equal(row(1).getAttribute('aria-current'), 'true');
  await actions(0);
  assert.equal(compare.textContent, 'Use as dashboard reference');
  assert.equal(menu.source, dots(0));
  assert.equal(panel.displayed(shot), comparisonShot);
  compare.click();
  assert.equal(panel.reference().entry.key, entry.key);
  assert.equal(panel.displayed(shot), shot);
  assert.equal(dialog.open, false);
  assert.equal(dispatched.at(-1), 'drs-show-brew');
  assert.equal(transfer, undefined);
  await open();
  assert.match(get('ghost-reference-name').textContent, /Éthiopie long reference/);
  assert.deepEqual(badges(0), ['Reference']);
  assert.deepEqual(badges(1), []);
  await pick(1);
  assert.equal(panel.displayed(shot), comparisonShot);
  assert.equal(panel.metadata(comparisonShot).key, comparison.key);
  await open();
  assert.deepEqual(badges(0), ['Reference']);
  assert.deepEqual(badges(1), ['On chart']);
  assert.equal(row(0).hasAttribute('aria-current'), false);
  await pick(0);
  await open();
  assert.deepEqual(badges(0), ['Reference', 'On chart']);
  await actions(0);
  pourOver = false;
  panel.updateMode();
  for (const id of ['ghost-send', 'ghost-edit-recipe', 'ghost-compare']) {
    assert.equal(get(id).hidden, true);
  }
  pourOver = true;
  panel.updateMode();
  assert.equal(compare.textContent, 'Compare live');
  dialog.close();
  panel.showLive();
  assert.equal(panel.displayed(shot), shot);
  assert.equal(panel.reference().entry.key, entry.key);
  await open();
  await actions(0);
  const send = get('ghost-send');
  assert.equal(send.disabled, true);
  connected = true;
  docEvents['drs-device'].forEach(notify => notify());
  assert.equal(send.disabled, false);

  const editor = get('drs-recipes');
  const edit = get('ghost-edit-recipe');
  const name = get('recipe-name');
  const form = get('recipe-form');
  assert.equal(edit.disabled, false);
  await edit.click();
  assert.equal(dialog.open, false);
  assert.equal(editor.open, true);
  assert.equal(focused, name);
  assert.equal(name.value, 'Ethiopie long re');
  assert.equal(get('recipe-reader').hidden, true);
  assert.equal(save.hidden, false);
  assert.equal(get('recipe-status').textContent, 'Estimated from Ghost. Review before saving.');
  assert.equal(transfer, undefined);
  assert.equal(library.size, 0);
  const firstStep = get('recipe-steps').firstElementChild;
  const field = key => stepField(firstStep, key);
  const target = field('target');
  const seconds = field('time');
  assert.equal(firstStep.open, true);
  assert.equal(field('kind').value, 'pour');
  assert.equal(field('advance').value, 'time');
  assert.equal(firstStep.dataset.intervalPace, undefined);
  assert.equal(target.value, '17');
  assert.equal(seconds.value, 2);
  const timeControl = input => input.closest('.recipe-time-field').querySelector('[data-time-select]');
  const timeChoices = timeControl(seconds).children;
  assert.equal(timeControl(seconds).value, 2);
  assert.deepEqual(timeChoices.slice(1, 51).map(option => Number(option.value)), Array.from({ length: 50 }, (_, index) => index + 1));
  assert.equal(timeChoices.at(-1).value, 'other');
  name.value = 'Edited Ghost';
  seconds.value = '3';
  form.input({ target: seconds });
  editor.close();
  assert.equal(focused, get('settings-toggle'));
  await open();
  await actions(0);
  await edit.click();
  assert.equal(discardPrompts, 1);
  assert.equal(dialog.open, true);
  assert.equal(editor.open, false);
  assert.equal(name.value, 'Edited Ghost');
  dialog.close();
  connected = false;
  get('open-recipes').click();
  assert.equal(use.textContent, 'Use recipe');
  assert.equal(use.disabled, true);
  assert.equal(save.hidden, false);
  const notes = 'Swirl after the first pour.';
  get('recipe-notes').value = notes;
  form.input({ target: get('recipe-notes') });
  form.submit({ preventDefault() {} });
  await use.click();
  assert.equal(recipeDb.writes, 0);
  assert.equal(transfer, undefined);
  get('recipe-done').click();
  assert.equal(get('recipe-reader').hidden, false);
  assert.equal(save.hidden, false);
  await save.click();
  const expectedRecipe = { name: 'Edited Ghost', dose_dg: 160, timing: 'time', steps: [{ target_dg: 170, seconds: 3 }], notes };
  assert.deepEqual(recipeDb.recipes, [expectedRecipe]);
  assert.equal(get('recipe-reader').hidden, false);
  assert.equal(transfer, undefined);
  assert.equal(save.hidden, true);
  assert.equal(recipeDb.writes, 1);
  assert.match(get('recipe-status').textContent, /this browser.*scale was not changed/i);
  connected = true;
  docEvents['drs-device'].forEach(notify => notify());
  const notifyAccess = detail => docEvents['drs-recipe-access'].forEach(notify => notify({ detail }));
  notifyAccess('Finish the current brew first.');
  assert.equal(use.disabled, true);
  assert.match(get('recipe-availability').textContent, /current brew/);
  await use.click();
  assert.equal(transfer, undefined);
  notifyAccess('');
  assert.equal(use.disabled, false);
  const firstApply = use.click();
  assert.equal(use.textContent, 'Use recipe');
  assert.equal(use.disabled, true);
  assert.deepEqual(plain(transfer), { version: 2, mode: 'recipe', recipe: expectedRecipe });
  assert.equal(editor.open, true);
  failTransfer(new Error('The scale is busy.'));
  await firstApply;
  assert.equal(editor.open, true);
  assert.equal(get('recipe-status').textContent, 'The scale is busy.');
  assert.equal(recipeDb.writes, 1);
  assert.equal(save.hidden, true);
  const retry = use.click();
  finishTransfer();
  await retry;
  assert.equal(editor.open, false);
  assert.equal(dispatched.at(-1), 'drs-show-brew');
  assert.equal(recipeDb.writes, 1);
  await open();
  await actions(0);
  const pending = send.click();
  assert.equal(get('shot-history-status').textContent, 'Applying Ghost...');
  assert.deepEqual(plain(transfer), packet);
  assert.equal(send.disabled, true);
  finishTransfer();
  await pending;
  assert.match(get('shot-history-status').textContent, /until the scale restarts.*this browser/i);
  assert.equal(send.disabled, false);
  await get('ghost-clear').click();
  assert.equal(panel.reference(), null);
  assert.equal(get('ghost-reference-banner').hidden, true);
  assert.deepEqual(records, [entry, comparison, espresso]);
  assert.equal(panel.displayed(shot), shot);
  assert.equal(dialog.open, true);

  await actions(0);
  compare.click();
  await open();
  await pick(0);
  await open();
  const removeShot = get('delete-shot');
  await actions(0);
  await removeShot.click();
  assert.equal(lastConfirmation.title, 'Delete shot?');
  assert.match(lastConfirmation.message, /Éthiopie long reference/);
  assert.deepEqual(records, [entry, comparison, espresso]);
  assert.equal(panel.reference().entry.key, entry.key);
  assert.equal(panel.isArchived(), true);
  confirmDeletion = true;
  await actions(0);
  await removeShot.click();
  assert.deepEqual(records, [comparison, espresso]);
  assert.equal(list.children.length, 2);
  assert.equal(panel.reference(), null);
  assert.equal(panel.isArchived(), false);
  assert.equal(get('ghost-reference-banner').hidden, true);
  dialog.close();
  get('open-recipes').click();
  const picker = get('recipe-library');
  picker.value = 'Howell V60';
  await picker.change();
  assert.deepEqual(plain(transfer), packet);
  get('recipe-edit').click();
  assert.equal(save.hidden, true);
  const noteField = get('recipe-notes');
  const originalNotes = noteField.value;
  noteField.value = 'Use the small serving jug.';
  form.input({ target: noteField });
  assert.equal(save.hidden, false);
  assert.match(get('recipe-storage').textContent, /custom slot stays unchanged/);
  noteField.value = originalNotes;
  form.input({ target: noteField });
  assert.equal(save.hidden, true);
  const setDose = grams => {
    get('recipe-dose').value = String(grams);
    form.input({ target: get('recipe-dose') });
  };
  setDose(25);
  assert.equal(save.hidden, false);
  setDose(26);
  assert.equal(save.hidden, true);
  get('recipe-done').click();
  assert.equal(save.hidden, true);
  assert.equal(recipeDb.writes, 1);
  for (const dose of [25, 27]) {
    assert.equal(get('recipe-reader').hidden, false);
    get('recipe-edit').click();
    assert.ok(get('recipe-steps').children.every(row => row.dataset.intervalPace === undefined));
    assert.equal(name.value, 'Howell V60');
    assert.equal(name.readOnly, true);
    setDose(dose);
    get('recipe-done').click();
    assert.equal(get('recipe-reader-facts').children[1].textContent, `${dose} g`);
    const applying = use.click();
    await new Promise(setImmediate);
    assert.equal(transfer.recipe.dose_dg, dose * 10);
    assert.deepEqual(picker.children.filter(option => option.text.startsWith('Howell V60')).map(option => option.text),
      ['Howell V60 (original)', 'Howell V60 (edited)']);
    assert.equal(get('recipe-delete').querySelector('span').textContent, 'Delete edited copy');
    finishTransfer();
    await applying;
    if (dose === 25) get('open-recipes').click();
  }
  get('open-recipes').click();
  picker.value = 'Howell V60';
  await picker.change();
  assert.equal(get('recipe-reader-facts').children[1].textContent, '26 g');
  assert.equal(get('recipe-delete').hidden, true);
  const original = use.click();
  assert.equal(transfer.recipe.dose_dg, 260);
  assert.equal(transfer.recipe.steps.at(-1).target_dg, 3900);
  finishTransfer();
  await original;
  const saved = recipeDb.recipes;
  assert.deepEqual(saved.filter(recipe => recipe.name === 'Howell V60').map(recipe => recipe.dose_dg), [270]);
  assert.deepEqual(saved.find(recipe => recipe.name === expectedRecipe.name), expectedRecipe);

  get('open-recipes').click();
  picker.value = 'Hoffmann 1-Cup';
  await picker.change();
  get('recipe-edit').click();
  const beforeLocalSave = transfer;
  noteField.value = 'Use the small serving jug.';
  form.input({ target: noteField });
  assert.equal(use.disabled, false);
  await save.click();
  assert.strictEqual(transfer, beforeLocalSave);
  assert.equal(recipeDb.recipes.find(recipe => recipe.name === 'Hoffmann 1-Cup').notes, noteField.value);
  assert.equal(save.hidden, true);
  assert.equal(editor.open, true);
  editor.close();

  connected = false;
  get('open-recipes').click();
  const legacy = { name: 'Legacy pace', dose_dg: 180, timing: 'time', steps: [
    { target_dg: 500, seconds: 15, pace_s: 5 }, { target_dg: 1000, seconds: 30, pace_s: 0 },
  ] };
  const file = get('recipe-file');
  file.files = [{ text: async () => JSON.stringify({ format: 'openscale.drs-recipe/v2', recipe: legacy }) }];
  await file.change();
  assert.equal(get('recipe-status').textContent, 'Recipe imported.');
  assert.equal(save.hidden, false);
  const rows = () => get('recipe-steps').children;
  assert.deepEqual(rows().map(row => stepField(row, 'advance').value), ['interval', 'interval']);
  get('recipe-dose').value = '19';
  form.input({ target: get('recipe-dose') });
  get('recipe-done').click();
  await save.click();
  const savedLegacy = () => recipeDb.recipes.find(recipe => recipe.name === legacy.name);
  assert.deepEqual(savedLegacy(), { ...legacy, dose_dg: 190 });

  get('recipe-edit').click();
  stepField(rows()[0], 'time').value = '8';
  stepField(rows()[1], 'advance').value = 'time';
  form.input({ target: stepField(rows()[1], 'advance') });
  await save.click();
  assert.deepEqual(savedLegacy().steps, [
    { target_dg: 500, seconds: 8, pace_s: 5 }, { target_dg: 1000, seconds: 30 },
  ]);

  get('recipe-edit').click();
  stepField(rows()[0], 'time').value = '4';
  form.input({ target: stepField(rows()[0], 'time') });
  await save.click();
  assert.deepEqual(savedLegacy().steps[0], { target_dg: 500, seconds: 4 });
}

async function checkFallbackMenus() {
  const settings = get('drs-settings');
  const actions = get('shot-history-menu');
  const history = get('shot-history');
  const trigger = get('settings-toggle');
  for (const menu of [settings, actions]) {
    delete menu.showPopover;
    delete menu.hidePopover;
    menu.matches = () => { throw new Error('Unsupported popover selector'); };
    menu.setAttribute('popover', '');
  }
  trigger.setAttribute('popovertarget', settings.id);
  settings.dispatchEvent = event => assert.equal(event.type, 'drs-menu-open');
  makeDrsHistoryPanel(() => shot, () => {}, () => true);
  assert.equal(trigger.hasAttribute('popovertarget'), false);
  trigger.click();
  assert.equal(settings.open, true);
  await get('open-shot-history').click();
  assert.equal(settings.open, false);
  assert.equal(history.open, true);
  const dots = get('shot-history-list').firstElementChild.children[1];
  assert.equal(dots.hasAttribute('popovertarget'), false);
  await dots.click({ preventDefault() {} });
  assert.equal(actions.open, true);
  await dots.click({ preventDefault() {} });
  assert.equal(actions.open, false);
  history.close();
  let pickerOpened = false;
  get('shot-file').click = () => { pickerOpened = true; };
  trigger.click();
  get('import-shot').click();
  assert.equal(settings.open, false);
  assert.equal(pickerOpened, true);
}

async function checkRecipeConcurrency() {
  const db = makeRecipeDatabase();
  const recipe = (name, dose_dg) => ({ name, dose_dg, timing: 'weight', steps: [{ target_dg: 2400, seconds: 0 }] });
  const legacy = JSON.stringify([recipe('Legacy', 150)]);
  const contents = () => Object.fromEntries(db.recipes.map(item => [item.name, item.dose_dg]));
  const pending = new Map();
  let transfers = 0;
  const makeTab = (name, indexedDB = db) => {
    const get = makeDocumentNodes();
    const click = id => get(id).click();
    const edit = (field, value) => {
      get(field).value = String(value);
      get('recipe-form').input({ target: get(field) });
    };
    runInNewContext(sources.join('\n'), {
      ...context, indexedDB,
      window: { ...context.window, localStorage: { getItem: () => legacy } },
      document: { ...context.document, getElementById: get, addEventListener() {}, dispatchEvent() {} },
      drsRecipeDeviceIssue: () => '',
      drsSelectedRecipeName: () => null,
      drsTransfer: async () => { transfers++; },
      confirmDrsAction: options => new Promise(accept => pending.set(name, { options, accept })),
    });
    return {
      open: () => click('open-recipes'),
      async select(title) {
        const picker = get('recipe-library');
        picker.value = `saved:${title}`;
        await picker.change();
        click('recipe-edit');
      },
      async draft(title, dose) {
        const file = get('recipe-file');
        file.files = [{ text: async () => JSON.stringify({ format: 'openscale.drs-recipe/v2', recipe: recipe(title, dose) }) }];
        await file.change();
        assert.equal(get('recipe-status').textContent, 'Recipe imported.');
        assert.equal(get('recipe-library').options[0].text, 'New recipe');
      },
      edit,
      save: () => click('recipe-save'),
      activate: () => click('recipe-use'),
      remove: () => click('recipe-delete'),
      field: id => get(id).value,
      status: () => get('recipe-status').textContent,
    };
  };
  const answer = async (tab, action, accepted) => {
    await new Promise(setImmediate);
    const prompt = pending.get(tab);
    assert.equal(prompt?.options.action, action);
    pending.delete(tab);
    prompt.accept(accepted);
  };
  const a = makeTab('a');
  const b = makeTab('b');
  await Promise.all([a.open(), b.open()]);
  await Promise.all([a.draft('Source', 160), b.draft('Target', 170)]);
  await Promise.all([a.save(), b.save()]);
  assert.deepEqual(contents(), { Target: 170, Source: 160, Legacy: 150 });

  await Promise.all([a.select('Source'), b.select('Source')]);
  a.edit('recipe-dose', 20);
  b.edit('recipe-dose', 21);
  await b.save();
  await a.activate();
  assert.equal(transfers, 0);
  assert.equal(a.field('recipe-dose'), '20');
  assert.match(a.status(), /changed in another tab/);
  assert.deepEqual(contents(), { Source: 210, Target: 170, Legacy: 150 });

  const discard = a.select('Source');
  await answer('a', 'Discard changes', true);
  await discard;
  const deletion = a.remove();
  await b.select('Source');
  b.edit('recipe-dose', 22);
  await b.save();
  await answer('a', 'Delete recipe', true);
  await deletion;
  assert.match(a.status(), /changed in another tab/);
  assert.deepEqual(contents(), { Source: 220, Target: 170, Legacy: 150 });

  await a.select('Source');
  a.edit('recipe-name', 'Target');
  a.edit('recipe-dose', 23);
  const replacement = a.activate();
  await b.select('Target');
  b.edit('recipe-dose', 24);
  await b.save();
  await answer('a', 'Replace recipe', true);
  await replacement;
  assert.equal(transfers, 0);
  assert.match(a.status(), /changed in another tab/);
  assert.deepEqual(contents(), { Target: 240, Source: 220, Legacy: 150 });

  const retry = a.save();
  await answer('a', 'Replace recipe', true);
  await retry;
  assert.deepEqual(contents(), { Target: 230, Legacy: 150 });
  await Promise.all([a.select('Target'), b.select('Target')]);
  a.edit('recipe-dose', 25);
  const remove = b.remove();
  await answer('b', 'Delete recipe', true);
  await remove;
  await a.activate();
  assert.equal(transfers, 0);
  assert.match(a.status(), /changed in another tab/);
  assert.deepEqual(contents(), { Legacy: 150 });

  const blocked = makeTab('blocked', { open() { throw new Error('Blocked'); } });
  await blocked.open();
  await blocked.select('Legacy');
  blocked.edit('recipe-dose', 16);
  await blocked.activate();
  assert.equal(transfers, 0);
  assert.match(blocked.status(), /could not be saved in this browser/);
  assert.equal(blocked.field('recipe-dose'), '16');
  assert.deepEqual(contents(), { Legacy: 150 });
  console.log('Recipe saves merge across tabs and reject stale edits, replacements, and deletions.');
}

checkHistorySelection().then(checkFallbackMenus).then(checkRecipeConcurrency)
  .catch(error => { console.error(error); process.exitCode = 1; });
