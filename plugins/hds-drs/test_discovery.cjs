const assert = require('node:assert/strict');
const {defaultCount} = require('./test_catalog.cjs');

module.exports = async function discoveryTest({page, el, click, shot, check}) {
  const initial = page.viewportSize();
  const scope = name => click('[data-scope=' + name + ']');
  const search = text => el('#searchRecipes').fill(text);
  const names = () => el('.resultName strong').allTextContents();
  const wifi = await page.evaluate(() => onScale);
  assert.equal(await el('#carousel').getAttribute('aria-pressed'),'true');
  const heart = el('.deck .heart');
  await el('#picker').selectOption({label:'Hoffmann 1-Cup'});
  await click('#nextRecipe');
  assert.equal(await heart.getAttribute('aria-label'),'Favorite: Kasuya 4:6');
  await click('#prev');
  await search('James Hoffmann');
  assert.deepEqual(await el('#picker option').allTextContents(),['Hoffmann 1-Cup']);
  assert.equal(await heart.count(),1);
  assert.equal(await heart.getAttribute('aria-label'),'Favorite: Hoffmann 1-Cup');
  for (const width of [1440,390,320]) {
    await page.setViewportSize({width,height:width===320 ? 568 : 900});
    if (!wifi) await el('.recipe .hasPhoto').waitFor();
    await page.evaluate(() => document.fonts.ready);
    assert(await heart.evaluate(button=>{
      const card = button.closest('.recipe');
      const box = card.getBoundingClientRect();
      const name = card.querySelector('strong').getBoundingClientRect();
      const heart = button.getBoundingClientRect();
      return name.right < heart.left && heart.top < name.bottom && name.top < heart.bottom &&
        heart.right < box.right && heart.bottom < box.bottom && heart.width >= 44 && heart.height >= 44;
    }), 'Carousel heart at '+width);
  }
  await heart.click();
  assert.equal(await heart.getAttribute('aria-pressed'),'true');
  await el('.openCover').press('Enter');
  assert.equal(await el('#back + #favorite + #edit').count(),1);
  assert.equal(await el('#favorite').getAttribute('aria-label'),'Favorite: Hoffmann 1-Cup');
  assert.equal(await el('#favorite').getAttribute('aria-pressed'),'true');
  await click('#favorite');
  assert.equal(await el('#favorite').getAttribute('aria-pressed'),'false');
  await click('#favorite');
  await click('#back');
  assert.equal(await heart.getAttribute('aria-pressed'),'true');
  await page.setViewportSize(initial);
  await search('  hario  Kurasu switch ');
  assert.deepEqual(await el('#picker option').allTextContents(),['Switch on Ice']);
  await click('#grid');
  await click('.result .heart');
  await search('Gagne');
  assert.equal((await names()).length,2);
  await search('Bøen');
  assert.deepEqual(await names(),['Boen Switch']);
  await search('not-a-brewer');
  assert(await el('#resetSearch').isVisible());
  await click('#resetSearch');
  assert.equal((await names()).length,defaultCount);
  await page.setViewportSize({width:1280,height:800});
  await click('#filter');
  await el('#byStyle').selectOption('single');
  await el('#byPaper').selectOption('flat');
  await click('.openRecipe');
  assert.equal(await el('#workspace h1').textContent(),'Orea V3 Fine');
  await click('#back');
  await el('#shelf.grid').waitFor();
  assert.deepEqual(await names(),['Orea V3 Fine']);
  await click('#clearFilters');
  for (const [width,columns] of [[1440,4],[390,2],[320,2]]) {
    await page.setViewportSize({width,height:width===320 ? 568 : 900});
    await page.evaluate(() => document.fonts.ready);
    if (wifi) assert.equal(await el('.result img').count(),0);
    else await el('.result:nth-child(4) .hasPhoto').waitFor();
    assert.equal(await el('#shelf').evaluate(n=>getComputedStyle(n).gridTemplateColumns.split(' ').length),columns);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth &&
      [...document.querySelectorAll('.openRecipe,.amounts,.browseBar')].every(n=>n.scrollWidth<=n.clientWidth+1)));
    assert(await el('.result').evaluateAll(cards=>cards.every(card=>{
      const rect = selector=>card.querySelector(selector)?.getBoundingClientRect();
      const art = rect('.art'), name = rect('.resultName'), amounts = rect('.amounts');
      const heart = rect('.heart'), plot = rect('.plot');
      return heart.bottom < name.top && name.left > art.left && name.right < art.right &&
        name.bottom < amounts.top && amounts.bottom < art.bottom && amounts.right < art.right &&
        (!plot || plot.bottom <= name.top && plot.right <= heart.left);
    })), 'Grid overlay at '+width);
    if (width === 390) await shot('grid-phone');
  }
  await scope('favorites');
  assert.deepEqual(await names(),['Hoffmann 1-Cup','Switch on Ice']);
  await click('#list');
  await el('.openRecipe').last().click();
  assert.equal(await el('#favorite').getAttribute('aria-pressed'),'true');
  await click('#back');
  await el('#shelf.list').waitFor();
  assert.deepEqual(await names(),['Hoffmann 1-Cup','Switch on Ice']);
  await scope('recent');
  assert.equal(await el('.noResults h2').textContent(),'No recent brews');
  await scope('gear');
  await el('#findGear').fill('hario');
  await el('#gearList [value="Hario Switch"]').check();
  await el('#findGear').fill('Orea');
  await el('#gearList [value="Orea V3"]').check();
  await click('#saveGear');
  assert.equal((await names()).length,6);
  await click('#filter');
  await el('#byCategory').selectOption('iced');
  await click('#applyFilters');
  assert.deepEqual(await names(),['Orea V3 Ice','Switch on Ice']);
  await page.reload();
  await el('#shelf.list').waitFor();
  assert.deepEqual(await names(),['Orea V3 Ice','Switch on Ice']);
  assert.equal(await el('.heart[aria-pressed=true]').count(),1);
  await click('#editGear');
  await el('#gearList [value="Orea V3"]').uncheck();
  await click('#saveGear');
  assert.deepEqual(await names(),['Switch on Ice']);
  await click('#clearFilters');
  assert.equal((await names()).length,3);
  await scope('favorites');
  await el('.heart').first().click();
  assert.deepEqual(await names(),['Switch on Ice']);
  await click('#carousel');
  await heart.press('Space');
  assert.equal(await el('.noResults h2').textContent(),'No favorites yet');
  assert(await el('#resetSearch').evaluate(node=>node===document.activeElement));
  await scope('all');
  await click('#carousel');
  await page.evaluate(()=>localStorage.setItem(discoveryKey,JSON.stringify({
    view:'invalid',scope:'invalid',gear:{},favorites:3,filters:{category:'bad',dose:['x',15],amount:[300,100]}
  })));
  await page.reload();
  await el('#picker').waitFor();
  assert.equal(await el('#picker option').count(),defaultCount);
  await page.setViewportSize(initial);
  if (wifi) await el('#connect.online').waitFor();
  else assert.deepEqual(await page.evaluate(()=>mock.history.filter(packet=>packet[1]>2)),[]);
  check?.();
  console.log('Search, grid and list, favorites, gear, combined filters and local persistence passed');
};
