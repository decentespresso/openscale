const assert = require('node:assert/strict');
const { filters, defaultCount } = require('./test_catalog.cjs');

const names = ['Hoffmann 1-Cup', 'Kasuya 4:6', 'Howell V60', ...filters.map(f => f.name)];
const iced = filters.filter(f => f.ice).map(f => f.name);
const z1 = ['Z1 Dara', 'Z1 Easy Does It', 'Z1 Lazy Sunday', 'Z1 Micro'];
const groups = {
  hot: names.filter(name => !iced.includes(name)),
  iced,
  single: ['Orea V3 Fine', 'V60 Dark Roast', 'Mugen One Pour', 'Ceado Hoop'],
  valve: ['Switch Hybrid', 'Z1 Micro', 'Partners Switch', 'Boen Switch', 'Switch on Ice', 'Pulsar Low Bed'],
  diffuser: [...z1, 'V60 Drip-Assist', 'Melodrip Clean', 'Pulsar Low Bed', 'Tricolate 1:20', 'Karlsbad Pot'],
  cone: ['Hoffmann 1-Cup', 'Kasuya 4:6', 'Howell V60', 'Spiral 350', 'Origami Cone', 'Chemex 3-Cup',
    'Chemex for Two', 'V60 for Two', 'Switch Hybrid', 'Flash Brew', 'Camber V60', 'Partners Switch', 'Origami on Ice',
    'Licata V60', 'V60 Osmotic', 'V60 Show Horse',
    'V60 Dark Roast', 'V60 Drip-Assist', 'Melodrip Clean', 'Mugen One Pour', 'W60 Dual Filter', 'Boen Switch',
    'Switch on Ice', 'Kyoto Flash', 'Lazy Kono', 'Deep 27 Taster'],
  flat: ['Spiral 350', 'Wave 185', 'Flash Brew', 'Orea V3 Wide', 'Orea V3 Ice', 'Orea V3 Fine', 'Orea V4 Easy',
    'Monarch Wave', 'Wave on Ice', 'Origami on Ice',
    'Melodrip Clean', 'Kurasu Wave', 'Origami Wave', 'B75 Quick Flow', 'FLO Light', 'April 60-40', 'Torch Mountain',
    'Orea V4 Bypass', 'Orea O2 for Two', 'Big Boy Litre', 'Stagg XF Batch', 'Stagg X Pulse', 'Stagg X Nest'],
  wedge: ['Hasami 101', 'Torch Donut'],
  disc: [...z1, 'Pulsar Low Bed', 'Tricolate 1:20', 'Ceado Hoop'],
  paperless: ['Chemex Kone', 'Bloom over Ice', 'Karlsbad Pot', 'Nel Light', 'Phin Classic'],
  bag: ['Travel Drip Bag']
};

module.exports = async function categoryTest({page, el, click, shot, check}) {
  const size = page.viewportSize();
  const options = () => el('#picker option').allTextContents();
  const brewer = el('#byBrewer');
  const category = el('#byCategory');
  const style = el('#byStyle');
  const paper = el('#byPaper');
  const copies = await page.evaluate(keys => {
    const saved = pourRecipes.map(r => readDrsRecipeFile(encodeDrsRecipeFile(r)));
    return Object.fromEntries(keys.map(key =>
      [key, matchingRecipes(saved, {category:key}).map(r => r.name)]));
  }, Object.keys(groups));
  assert.deepEqual(copies, groups);
  const edited = await page.evaluate(keys => {
    const saved = pourRecipes.map(r => readDrsRecipeFile(encodeDrsRecipeFile({
      ...r, guide:r.name, name:'My copy', notes:'Personal notes'
    })));
    return Object.fromEntries(keys.map(key =>
      [key, matchingRecipes(saved, {category:key}).map(r => r.guide)]));
  }, Object.keys(groups));
  assert.deepEqual(edited, groups);
  await click('#filter');
  assert.deepEqual(await el('#pourFilters select:not(#bySize) option').evaluateAll(nodes => nodes.map(node => node.value).filter(Boolean)),
    Object.keys(groups));
  for (const [value, expected] of Object.entries(groups)) {
    await click('#methods input[value=""]');
    const field = el('#pourFilters select:has(option[value="' + value + '"])');
    await field.selectOption(value);
    assert(await el('#methods [value=pour]').isChecked());
    assert.equal(await el('#applyFilters').textContent(), 'Show ' + expected.length + (expected.length === 1 ? ' recipe' : ' recipes'));
    await click('#applyFilters');
    assert.deepEqual(await options(), expected, value);
    await click('#filter');
    assert.equal(await field.inputValue(), value);
  }
  await paper.selectOption('flat');
  await style.selectOption('single');
  assert.deepEqual(await options(), ['Orea V3 Fine']);
  await category.selectOption('iced');
  assert(await el('#applyFilters').isDisabled());
  assert(await el('#byWater').isHidden());
  await paper.selectOption('');
  await style.selectOption('valve');
  await category.selectOption('hot');
  assert.equal(await el('#applyFilters').textContent(), 'Show 5 recipes');
  await style.selectOption('');
  await category.selectOption('iced');
  assert.deepEqual((await brewer.locator('option').allTextContents()).sort(),
    ['All brewers', 'Espro Bloom', 'Hario Switch', 'Kalita Wave', 'Orea V3', 'Origami', 'Pour-over dripper']);
  assert.equal(await el('#byWater b').textContent(), '120 \u2013 335 g');
  await brewer.selectOption('Hario Switch');
  assert.equal(await el('#byWater b').textContent(), '140 g');
  assert.equal(await el('#byDose b').textContent(), '15 \u2013 20 g');
  await click('#applyFilters');
  assert.deepEqual(await options(), ['Switch on Ice']);
  await click('#filter');
  assert.equal(await category.inputValue(), 'iced');
  await style.selectOption('valve');
  await paper.selectOption('cone');
  assert.equal(await brewer.inputValue(), 'Hario Switch');
  assert.equal(await el('#applyFilters').textContent(), 'Show 1 recipe');
  assert.deepEqual(await options(), ['Switch on Ice']);
  for (const width of [1440,320]) {
    await page.setViewportSize({width,height:width === 320 ? 568 : 900});
    await page.evaluate(() => document.fonts.ready);
    await page.waitForFunction(phone => document.querySelector('#refine')?.matches(':modal') === phone,
      width === 320, {timeout:3000});
    await shot('categories-' + width);
    assert(await el('#refine').evaluate(n => n.scrollWidth <= n.clientWidth && n.scrollHeight <= n.clientHeight));
    assert.equal(await el('#refine').evaluate(n => n.matches(':modal')), width === 320);
  }
  await category.selectOption('');
  await style.selectOption('');
  await paper.selectOption('flat');
  assert.equal(await brewer.inputValue(), '');
  await brewer.selectOption('Origami');
  await click('#applyFilters');
  assert.deepEqual(await options(), ['Origami on Ice','Origami Wave']);
  await click('#filter');
  await paper.selectOption('cone');
  await click('#applyFilters');
  assert.deepEqual(await options(), ['Origami Cone','Origami on Ice']);
  await click('#filter');
  await click('#methods input[value=espresso]');
  assert(await category.isHidden());
  assert.equal(await category.inputValue(), '');
  assert.equal(await paper.inputValue(), '');
  assert.equal(await el('#applyFilters').textContent(), 'Show 6 recipes');
  await click('#methods input[value=""]');
  assert(await category.isVisible());
  assert.equal(await el('#applyFilters').textContent(), 'Show ' + defaultCount + ' recipes');
  await click('#resetFilters');
  assert.equal((await options()).length, defaultCount);
  await page.setViewportSize(size);
  if (check) check();
  console.log('Pour-over categories, imports, brewer combinations, hot water, layout and reset passed');
};
