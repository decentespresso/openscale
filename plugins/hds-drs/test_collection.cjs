const assert = require('node:assert/strict');
const fs = require('node:fs');

const { filters, levers, pourCount, defaultCount } = require('./test_catalog.cjs');

async function layout(page,width,height,selectors) {
  await page.setViewportSize({width,height});
  await page.evaluate(() => document.fonts.ready);
  const clipped = await page.evaluate(ids => {
    const overflow = ids.filter(selector => {
      const node = document.querySelector(selector);
      const rect = node.getBoundingClientRect();
      return !rect.height || rect.left < -1 || rect.right > innerWidth + 1 || node.scrollWidth > node.clientWidth + 1;
    });
    if (document.documentElement.scrollWidth > innerWidth) overflow.push('page');
    return overflow;
  },selectors);
  assert.deepEqual(clipped,[],String(width));
}

async function photo(el,selector,file) {
  const img = el(selector);
  assert.equal(await img.getAttribute('src'),file+'.webp');
  assert(await img.evaluate(async node => { await node.decode(); return node.naturalWidth > 0; }));
}

async function detailPhoto(el,selector,file) {
  await photo(el,selector,file);
  await el('.detail.hasPhoto').waitFor();
  assert.equal(await el('.detail .plot').count(),0);
  assert((await el(selector).getAttribute('alt'))?.trim());
  const credits = await el('.sources').textContent();
  assert.match(credits,/Guide 1/);
  if (file === 'spiral-350') {
    assert.match(credits,/rawpixel\.com.*CC0-1\.0/);
  } else {
    assert.match(credits,/AI-generated illustration/);
    assert.doesNotMatch(credits,/CC0|PxHere|undefined/);
    assert.equal(await el('.sources a[href*="pxhere.com"]').count(),0);
  }
}

async function writes(page) {
  return page.evaluate(() => window.mock.history.filter(d => d[1] > 2).map(d => [d[1],...d.slice(5)]));
}

async function carouselTest({page,el,click,check}) {
  const active = '.recipe[aria-current=true]';
  const box = await el(active).boundingBox();
  const middle = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const cardX = card => {
    const rect = card.getBoundingClientRect();
    return rect.x + rect.width / 2;
  };
  const settled = async index => {
    assert.equal(await el('#picker').inputValue(),String(index));
    await page.waitForFunction(x => {
      const rect = document.querySelector('.recipe[aria-current=true]').getBoundingClientRect();
      return Math.abs(rect.x + rect.width / 2 - x) < .1;
    },middle);
  };
  await page.mouse.click(box.x + box.width + 75,y);
  const x = await el(active).evaluate(cardX);
  assert(x > middle && x <= middle + box.width * .67);
  await settled(1);
  await page.mouse.move(middle,y);
  await page.mouse.down();
  await page.mouse.move(middle + 180,y,{steps:6});
  const held = await el(active).evaluate(cardX);
  assert(Math.abs(held - middle - 180) < 2);
  await page.mouse.up();
  await settled(0);
  await el(active+' .openCover').press('ArrowLeft');
  await settled(defaultCount-1);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await settled(1);
  await click('#filter');
  await el('#byBrewer').selectOption('Fellow Stagg X');
  await click('#applyFilters');
  assert.equal(await el('.recipe').count(),2);
  await page.mouse.click(box.x + box.width + 75,y);
  await settled(1);
  await page.mouse.click(box.x - 75,y);
  await settled(0);
  check();
  console.log('Animated side clicks, drag tracking, wrap, rapid arrows and two-card deck passed');
}

async function collectionTest({page,el,click,check,wait,shot,choose,brew,stop}) {
  await click('#connect');
  await click('#pair');
  await wait('#connect.online');
  assert.deepEqual(await el('#picker option').allTextContents(),
    ['Hoffmann 1-Cup','Kasuya 4:6','Howell V60',...filters.map(f=>f.name),
      'Robot Classic','Robot Light','Robot Pre-ground','Flair 58 Double','Flair PRO2 Lungo','Flair PRO3 Short']);
  assert.equal(await page.evaluate(() => presets.length),3);
  assert.equal(await page.evaluate(async () => (await drsBrowserRecipes.read()).length),0);
  const shelfHeight = () => el('#covers').evaluate(node => getComputedStyle(node).height);
  const initialHeight = await shelfHeight();
  await click('#filter');
  await el('#byBrewer').selectOption('Hario V60');
  assert.equal(await el('#applyFilters').textContent(),'Show 10 recipes');
  assert.equal(await el('.recipe').count(),10);
  await el('#byWater input').first().press('End');
  assert.equal(await el('#byWater b').textContent(),'500 g');
  await click('#applyFilters');
  assert.equal(await el('#filter').getAttribute('aria-pressed'),'true');
  assert.equal(await shelfHeight(),initialHeight);
  assert.equal(await el('#picker').inputValue(),'0');
  assert.equal(await el('#picker option').textContent(),'V60 for Two');
  await photo(el,'.recipe[aria-current=true] img','v60-500');
  await click('#prepare');
  assert.equal(await el('#workspace h1').textContent(),'V60 for Two');
  await click('#back');
  await click('#filter');
  assert.equal(await el('#byWater b').textContent(),'500 g');
  await el('#byBrewer').selectOption('Orea V3');
  assert.equal(await el('#applyFilters').textContent(),'Show 3 recipes');
  await el('#byWater input').last().press('Home');
  assert.equal(await el('#byWater b').textContent(),'120 g');
  assert.equal(await el('#applyFilters').textContent(),'Show 1 recipe');
  await layout(page,320,568,['#byBrewer','#byWater','#resetFilters','#applyFilters']);
  await shot('filters');
  await click('#closeFilters');
  assert.equal(await el('#picker option').textContent(),'V60 for Two');
  await click('#filter');
  assert.equal(await el('#byWater b').textContent(),'500 g');
  await el('#byBrewer').selectOption('Orea V3');
  await click('#applyFilters');
  assert.equal(await el('.recipe').count(),3);
  await layout(page,320,568,['#picker','#new','#filter','#load','.selection']);
  const deck = await el('#covers').boundingBox();
  const center = await el('.recipe[aria-current=true]').boundingBox();
  assert(deck.x >= -1 && deck.x + deck.width <= 321 && deck.height >= 190);
  assert(center.x > 0 && center.x + center.width < 320 && center.width >= 240);
  await shot('filtered',true);
  await click('#filter');
  await click('#resetFilters');
  assert.equal(await el('.recipe').count(),defaultCount);
  assert.deepEqual(await writes(page),[]);
  await page.setViewportSize({width:1440,height:900});
  for (const [i,{name,file,grams,seconds,dose,ice,iceTime}] of filters.entries()) {
    const before = (await writes(page)).length;
    await el('#picker').selectOption(String(i+3));
    await photo(el,'.recipe[aria-current=true] img',file);
    if (name==='Licata V60') assert.match(await el('.recipe[aria-current=true] small').innerText(),/^2 pours /);
    if (name==='Ceado Hoop') assert.match(await el('.recipe[aria-current=true] small').innerText(),/^1 pour /);
    if (ice) {
      assert((await el('.recipe[aria-current=true] small').textContent()).includes(ice+' g ice '+iceTime));
      assert.equal(await el('#totals small').nth(1).textContent(),'Hot water');
    }
    if (i===6) await shot('switchPicker');
    await click('#prepare');
    assert.equal(await el('#workspace h1').textContent(),name);
    assert.equal(await el('#remove').count(),0);
    assert.equal(await el('#edit').getAttribute('title'),'Edit a copy');
    const builtIn = ['Kurasu Wave','Switch Hybrid','Chemex 3-Cup'].includes(name);
    assert.match(await el('.customNotice').textContent(),builtIn ? /Older firmware.*Custom/ : /replaces.*Custom/);
    await detailPhoto(el,'.preparation img',file);
    assert(await el('.facts .curve .timed').isVisible());
    assert.equal(await el('.facts .axis').count(),0);
    const download = page.waitForEvent('download');
    await click('#export');
    const data = JSON.parse(fs.readFileSync(await (await download).path(),'utf8'));
    const expected = await page.evaluate(index => [...collection.values()][index].document,i);
    assert.deepEqual(data,expected);
    const {name:title,timing,dose_dg,steps} = data.recipe;
    assert.equal(title,name);
    assert.equal(dose_dg,dose*10);
    assert.equal(await el('.ice').count(),ice ? 1 : 0);
    if (ice) {
      assert.match(data.recipe.notes,new RegExp(ice+' g ice.*'+iceTime,'i'));
      assert.equal(await el('.ice').textContent(),ice+' g ice '+iceTime+' \u00b7 '+grams+' g hot water');
      assert.equal(await el('.iceTotal').textContent(),(grams+ice)+' g water including ice \u00b7 1:'+((grams+ice)/dose).toFixed(1));
      await layout(page,320,568,['.actions','#start','.ice','.iceTotal','.title','.preparation ol','.facts']);
      await shot(file,true);
    }
    if (i===6) {
      assert.equal(steps.at(-1).cue,'Open valve now');
      await shot('switchPrep');
    }
    await layout(page,390,844,['.actions','#start','.preparation ol']);
    assert(await el('.preparation img').evaluate(img => {
      const {width, height} = img.getBoundingClientRect();
      return getComputedStyle(img).objectFit === 'contain' && height >= width * 2 / 3 - 1;
    }), 'Show the full brewer: ' + name);
    assert.equal((await writes(page)).length,before);
    await click('#send');
    await page.waitForFunction(() => !busy && window.plan?.mode === 'recipe');
    const config = {version:2,mode:'recipe',recipe:{name,timing,dose_dg,steps}};
    assert.deepEqual(await page.evaluate(() => window.plan),config);
    assert.equal((await writes(page)).at(-1)[0],12);
    await brew();
    assert.deepEqual(await page.evaluate(() => window.plan),config);
    assert.deepEqual((await writes(page)).at(-1),[3,0]);
    assert.equal(await el('#runTitle').textContent(),name);
    const plan = await page.evaluate(() => recipePlan(current.recipe));
    assert.equal(plan.durationMs,seconds*1000);
    assert.deepEqual(plan.weight.at(-1),[seconds*1000,grams]);
    let at = 0;
    for (const step of steps) {
      if (!step.target_dg) {
        assert(plan.flow.some(([t,g]) => t===at && g===0));
        assert(plan.flow.some(([t,g]) => t===at+step.seconds*1000 && g===0));
      }
      at += (step.seconds || step.pace_s)*1000;
    }
    await stop();
    await click('#done');
    await click('#back');
    if (ice) await page.setViewportSize({width:1440,height:900});
  }
  assert.equal(await page.evaluate(async () => (await drsBrowserRecipes.read()).length),0);
  await choose(3);
  await click('#edit');
  assert.equal(await el('#name').inputValue(),'');
  await el('#name').fill('Spiral copy');
  await click('#editForm button.primary:not(#add)');
  await wait('#remove');
  assert.equal(await el('.preparation li').count(),7);
  check();
  console.log(filters.length+' web defaults: images, serialization, graph, load, start and copy passed');
}

async function artworkTest({page,el,click,check,wait,mode,shot}) {
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.waitForFunction(()=>document.querySelectorAll('#covers .hasPhoto').length===3);
  assert.equal(await el('#covers .plot').count(),defaultCount-3);
  const caption = el('.recipe[aria-current=true] .caption small');
  await el('#picker').selectOption('1');
  assert.equal(await caption.innerText(),'5 pours \u00b7 1:15.0 \u00b7 3:30 \u00b7 300 g');
  await shot('photoCaption');
  await el('#picker').selectOption({label:'Flair 58 Double'});
  await wait('.recipe[aria-current=true] .hasPhoto');
  await layout(page,320,568,['.recipe[aria-current=true] .caption']);
  assert.match(await caption.innerText(),/1:2 \u00b7 Est\. 32\.5 s \u00b7 36 g$/);
  await shot('photoCaptionMobile');
  await el('#picker').selectOption({label:'Flair PRO3 Short'});
  assert.equal(await caption.innerText(),'Manual espresso \u00b7 1:1.5 \u00b7 24 g');
  await click('#new');
  await el('#name').fill('My wave');
  await el('#brewer').fill('Kalita Wave');
  assert(await el('.choices .flat input').isChecked());
  assert(await el('.choices .iris input').isChecked());
  await el('.choices .cone input').check();
  await el('.choices .blue input').check();
  await el('#brewer').fill('Hario Switch');
  await layout(page,320,568,['#coverPicker','.choices','#photo']);
  await mode('Save recipe');
  await wait('.preparation .art.blue .brewer');
  assert.equal(await el('.preparation img').isVisible(),false);
  await click('#back');
  await wait('.recipe[aria-current=true] .art.blue .curve');
  await shot('fallback',true);
  await page.reload();
  await el('#picker').selectOption(String(defaultCount));
  await click('#prepare');
  await click('#edit');
  assert(await el('.choices .cone input').isChecked());
  assert(await el('.choices .blue input').isChecked());
  await el('.choices .rose input').check();
  await el('#photo').setInputFiles(require.resolve('./external/hoffmann.webp'));
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function(...args) {
      if (this.name !== 'photos') return put.apply(this,args);
      IDBObjectStore.prototype.put = put;
      throw new Error('Storage unavailable');
    };
  });
  await mode('Save recipe');
  await wait('#notice:not(:empty)');
  assert.match(await el('#notice').textContent(),/Recipe saved. Photo not saved/);
  await mode('Save recipe');
  await wait('.preparation .art.rose.hasPhoto');
  assert.equal(await page.evaluate(async () => (await drsBrowserRecipes.read()).length),1);
  await page.route('**/robot-16.webp',route=>route.fulfill({contentType:'image/webp',body:'invalid'}));
  await page.reload();
  await Promise.all([page.waitForResponse('**/robot-16.webp'),el('#picker').selectOption({label:'Robot Classic'})]);
  await page.waitForFunction(()=>{
    const img = document.querySelector('.recipe[aria-current=true] img');
    return img.complete && !img.naturalWidth;
  });
  await wait('.recipe[aria-current=true] .art.amber .brewer');
  await click('#prepare');
  await page.waitForFunction(()=>document.querySelector('#technique img')?.complete);
  await wait('#technique .art.amber .brewer');
  await wait('#technique .art.amber .estimated');
  assert.equal(await el('#technique img').isVisible(),false);
  check();
  console.log('BLE photo captions, cover choices, reload, edit and missing or broken photo fallback passed');
}

async function collisionTest({page,el,click,check,wait,choose,mode}) {
  await page.evaluate(async () => {
    const recipe = {...presets[1],name:'Spiral 350'};
    await drsBrowserRecipes.update(() => [recipe,...Array.from({length:31},(_,i)=>({...recipe,name:'Mine '+i}))]);
    const canvas = document.createElement('canvas');
    canvas.width = 37;
    await photo(recipe.name,await new Promise(resolve=>canvas.toBlob(resolve)));
  });
  await page.reload();
  await choose(defaultCount);
  await page.waitForFunction(() => document.querySelector('.preparation img')?.naturalWidth === 37);
  assert.equal(await el('.facts span').first().textContent(),'20 g');
  await click('#edit');
  await mode('Save recipe');
  await wait('#remove');
  await click('#back');
  assert.equal(await el('#picker').inputValue(),String(defaultCount));
  await choose(3);
  await photo(el,'.preparation img','spiral-350');
  assert.equal(await el('.facts span').first().textContent(),'22 g');
  const download = page.waitForEvent('download');
  await click('#export');
  const path = await (await download).path();
  await click('#back');
  const chooser = page.waitForEvent('filechooser');
  await click('#load');
  await (await chooser).setFiles({name:'spiral.json',mimeType:'application/json',buffer:fs.readFileSync(path)});
  assert.equal(await el('#name').inputValue(),'Spiral 350');
  assert.equal(await el('#rows .stepRow').count(),7);
  await mode('Save recipe');
  await wait('#notice:not(:empty)');
  assert.match(await el('#notice').textContent(),/different name/);
  await click('#back');
  await choose(defaultCount);
  await page.waitForFunction(() => document.querySelector('.preparation img')?.naturalWidth === 37);
  assert.equal(await page.evaluate(async () => (await drsBrowserRecipes.read()).length),32);
  await mode('Pour-over');
  await el('#pourRecipe').selectOption({label:'Spiral 350 · Mine'});
  assert.equal(await el('#pourRecipe optgroup[label="My recipes"] option').count(),32);
  assert.equal(await el('.facts span').first().textContent(),'20 g');
  await el('#pourRecipe').selectOption({label:'Spiral 350'});
  assert.equal(await el('.facts span').first().textContent(),'22 g');
  assert.equal((await writes(page)).length,0);
  check();
  console.log('Full 32-slot library, name collision, original photo and import passed');
}

async function espressoLibraryTest({page,el,click,wait,check,shot,mode,brew,stop}) {
  await click('#connect');
  await click('#pair');
  await wait('#connect.online');
  await click('#filter');
  await click('#methods input[value=pour]');
  assert.equal(await el('#applyFilters').textContent(),'Show '+pourCount+' recipes');
  assert.equal(await el('#byWaterLabel').textContent(),'Hot water');
  await el('#byBrewer').selectOption('Chemex');
  await el('#byWater input').first().press('End');
  await click('#methods input[value=espresso]');
  assert.equal(await el('#byBrewer').inputValue(),'');
  assert.equal(await el('#byWater b').textContent(),'24 \u2013 60 g');
  assert.equal(await el('#byWaterLabel').textContent(),'Espresso yield');
  assert.equal(await el('#applyFilters').textContent(),'Show 6 recipes');
  assert.deepEqual(await el('#byBrewer option').allTextContents(),
    ['All brewers','Cafelat Robot','Flair 58','Flair PRO 2','Flair PRO 3']);
  await el('#byBrewer').selectOption('Flair 58');
  assert.equal(await el('.rangeTrack input:disabled').count(),4);
  await el('#byBrewer').selectOption('Cafelat Robot');
  const low = name => page.getByRole('slider',{name:'Minimum '+name});
  const high = name => page.getByRole('slider',{name:'Maximum '+name});
  await low('coffee dose').press('ArrowRight');
  await high('coffee dose').press('Home');
  assert.equal(await el('#byDose b').textContent(),'16 g');
  await low('espresso yield').press('End');
  assert(await el('#applyFilters').isDisabled());
  await low('espresso yield').press('ArrowLeft');
  await high('espresso yield').press('ArrowLeft');
  assert.equal(await high('espresso yield').getAttribute('aria-valuetext'),'32 g');
  assert.equal(await el('#applyFilters').textContent(),'Show 1 recipe');
  await shot('espressoFilters');
  await layout(page,320,568,['#methods','#byBrewer','#byDose','#byWater','#applyFilters','#modes']);
  await shot('espressoFiltersMobile');
  await click('#applyFilters');
  assert.equal(await el('#picker option').textContent(),'Robot Classic');
  assert(await el('#nextRecipe').isDisabled());
  await click('.recipe[aria-current=true]');
  assert.equal(await el('#lever').inputValue(),'0');
  await layout(page,320,568,['#workspace .title','#back','#lever','#goal','#start']);
  await shot('espressoPrepareMobile',true);
  await click('#back');
  await click('#filter');
  assert.equal(await el('#byWater b').textContent(),'32 g');
  await click('#resetFilters');
  assert.equal(await el('#picker').inputValue(),String(pourCount));
  await click('#filter');
  await click('#methods input[value=espresso]');
  await click('#applyFilters');
  for (const [i,[file,dose,ratio,yieldG]] of levers.entries()) {
    await el('#picker').selectOption(String(i));
    await photo(el,'.recipe[aria-current=true] img',file);
    assert.deepEqual(await el('#totals b').allTextContents(),[dose+' g',yieldG+' g','1:'+ratio]);
    assert.deepEqual(await el('#totals small').allTextContents(),['Dose','Yield','Ratio']);
    assert.equal(await el('.recipe[aria-current=true] .plot').count(),0);
    if (!i) {
      await shot('espressoShelfMobile',true);
      await layout(page,1440,900,['#plan','#totals','#prepare']);
      await shot('espressoShelf');
    }
    await click('#prepare');
    assert.equal(await el('#modes [aria-pressed=true]').textContent(),'Espresso');
    assert.equal(await el('#lever').inputValue(),String(i));
    assert.equal(await el('#send').count(),0);
    await detailPhoto(el,'#technique img',file);
    assert.equal(await el('#technique .facts .estimated').count(),i === 5 ? 0 : 1);
    await click('#back');
    await wait('#picker');
    assert.equal(await el('#picker').inputValue(),String(i));
    assert.equal(await el('.recipe').count(),6);
  }
  assert.deepEqual(await writes(page),[]);
  await el('#picker').selectOption('3');
  await click('#prepare');
  await el('#paceSeconds').fill('601');
  await click('#start');
  assert.deepEqual(await writes(page),[]);
  await el('#paceSeconds').fill('38');
  await brew();
  assert.deepEqual(await writes(page),[[3,1,180,0,20]]);
  await page.waitForFunction(() => frame.first_drop_ms === 500);
  assert.deepEqual(await page.evaluate(() => current.graph.plan.weight),[[500,0],[38500,36]]);
  assert.equal(await el('#reference').textContent(),'Est. pace 38 s');
  await stop();
  await click('#done');
  await mode('Espresso');
  assert.equal(await el('#lever').inputValue(),'');
  assert.equal(await el('#paceSeconds').inputValue(),'');
  await el('#lever').selectOption('3');
  await el('#paceSeconds').fill('');
  await brew();
  assert(await el('#reference').isHidden());
  await stop();
  check();
  console.log('Combined library, device, dose and yield filters, navigation and espresso-only start passed');
}

async function pourPickerTest({page,el,click,mode,wait,check,shot,brew,stop}) {
  await click('#connect');
  await click('#pair');
  await wait('#connect.online');
  await click('#filter');
  await click('#methods input[value=espresso]');
  await click('#applyFilters');
  await mode('Pour-over');
  const picker = el('#pourRecipe');
  assert.equal(await picker.inputValue(),'');
  assert.deepEqual((await el('#pourRecipe option').allTextContents()).sort(),
    ['Manual','Hoffmann 1-Cup','Kasuya 4:6','Howell V60',...filters.map(f=>f.name)].sort());
  assert.equal(await el('#pourRecipe optgroup[label="Hario V60"] option').count(),10);
  for (const width of [320,390,486]) {
    await layout(page,width,844,['.title h1','#practice','#pourRecipe']);
    const aligned = await el('.title').evaluate(title => {
      const [heading,practice,picker] = [...title.querySelectorAll('h1,#practice,#pourRecipe')].map(node => node.getBoundingClientRect());
      const center = rect => rect.top + rect.height / 2;
      return heading.right < practice.left && practice.right < picker.left &&
        [practice,picker].every(rect => Math.abs(center(rect) - center(heading)) < 1);
    });
    assert(aligned,'Pour-over controls should share one row at ' + width + 'px');
  }
  await page.setViewportSize({width:1440,height:900});
  await el('#water').fill('256.1');
  await el('#margin').fill('4');
  await picker.selectOption({label:'Hoffmann 1-Cup'});
  assert.equal(await el('.preparation li').count(),9);
  assert.equal(await el('.customNotice').count(),0);
  await picker.selectOption({label:'Switch Hybrid'});
  await detailPhoto(el,'.preparation img','switch-320');
  await wait('.customNotice');
  await shot('pourRecipe');
  await layout(page,320,568,['.title','#practice','#pourRecipe','.actions','#start','.preparation ol']);
  await shot('pourRecipeMobile',true);
  await click('#practice');
  assert(await picker.isDisabled());
  assert.equal(await el('#send,.preparation').count(),0);
  await el('#goalValue').fill('7');
  await shot('practiceMobile',true);
  await click('#practice');
  assert.equal(await el('#pourRecipe option:checked').textContent(),'Switch Hybrid');
  assert(await picker.isEnabled());
  assert.deepEqual(await writes(page),[]);
  await page.evaluate(() => window.holdAck = 10);
  await click('#send');
  await page.waitForFunction(() => !!window.releaseAck);
  assert(await picker.isDisabled());
  await page.evaluate(() => window.releaseAck());
  await wait('#pourRecipe:enabled');
  assert.equal(await page.evaluate(() => window.plan.recipe.name),'Switch Hybrid');
  await brew();
  assert.deepEqual((await writes(page)).at(-1),[3,0]);
  assert.equal(await el('#runTitle').textContent(),'Switch Hybrid');
  assert.equal(await el('#reference').textContent(),'Plan');
  await stop();
  await click('#done');
  assert.equal(await el('#pourRecipe option:checked').textContent(),'Switch Hybrid');
  await picker.selectOption('');
  assert.equal(await el('#water').inputValue(),'256.1');
  assert.equal(await el('#margin').inputValue(),'4');
  assert.equal(await el('#send').count(),0);
  await brew();
  assert.equal(await page.evaluate(() => window.plan.mode),'free');
  assert.equal(await el('#detail').textContent(),'Target 256.1 g');
  await stop();
  await click('#done');
  await mode('Recipes');
  await wait('#picker');
  assert.equal(await el('#picker option').count(),6);
  check();
  console.log('Pour-over picker, preview, upload, start, manual targets and isolated filters passed');
}

async function leverTest({page,el,click,mode,wait,check,shot,brew,stop}) {
  await click('#connect');
  await click('#pair');
  await wait('#connect.online');
  await mode('Espresso');
  assert.equal(await el('#lever option').count(),7);
  for (const width of [320,390,1440]) {
    await layout(page,width,900,['#gross','#goal','#doseSettings','#readyCup .glass','#start']);
    const beside = await page.evaluate(() => {
      const rect = selector => document.querySelector(selector).getBoundingClientRect();
      const cup = rect('#readyCup .glass'), settings = rect('#doseSettings');
      return cup.left > settings.right && cup.top < settings.bottom && cup.bottom > rect('#gross').top &&
        cup.bottom <= rect('.pace').top;
    });
    assert(beside,'Manual espresso cup at '+width);
  }
  assert.deepEqual(await el('#lever optgroup').evaluateAll(groups => groups.map(g => [g.label,g.children.length])),
    [['Cafelat Robot',3],['Flair',3]]);
  for (const [i,[file,dose,ratio,yieldG,pace]] of levers.entries()) {
    await el('#lever').selectOption(String(i));
    await photo(el,'#technique img',file);
    assert(await el('#readyCup').isHidden());
    await wait('#technique .facts .trace');
    assert.deepEqual(await el('#technique .facts > span').allInnerTexts(),
      ['Dose '+dose+' g','1:'+ratio,'Yield '+yieldG+' g',pace ? 'Est. '+pace+' s' : 'Manual']);
    assert((await el('#technique p').first().textContent()).length > 100);
    if (!i) await shot('robot');
    assert.equal(await el('#review').count(),0);
    assert(await el('#doseSettings').isHidden());
    assert(await el('#start').isEnabled());
    assert.equal(await el('#goal').textContent(),dose+' g coffee · 1:'+ratio+' · '+yieldG+' g target');
    await layout(page,320,568,['#lever','#technique','.facts','.espressoControls','#paceSeconds','#goal','#start']);
    if (i===4) await shot('flairMobile',true);
    await page.setViewportSize({width:1440,height:900});
  }
  assert.deepEqual(await writes(page),[]);
  await page.evaluate(() => { window.rejectOp = 3; window.rejectStatus = 3; });
  await click('#start');
  await wait('#notice:not(:empty)');
  assert.match(await el('#notice').textContent(),/firmware/);
  assert.deepEqual(await writes(page),[[3,1,160,0,15]]);
  assert(await el('#start').isEnabled());
  await page.evaluate(() => window.legacyStart = true);
  await click('#start');
  await page.waitForFunction(() => $('notice').textContent.includes('updated firmware'));
  assert.deepEqual((await writes(page)).slice(1),[[3,1,160,0,15]]);
  await page.evaluate(() => window.legacyStart = false);
  for (const [i,[,dose,ratio,yieldG]] of levers.entries()) {
    await el('#lever').selectOption(String(i));
    const count = (await writes(page)).length;
    if (!i) await page.evaluate(() => window.holdAck = 3);
    await brew();
    if (!i) {
      assert(await el('#start').isDisabled());
      await page.evaluate(() => window.releaseAck());
      await page.waitForFunction(()=>!busy);
    }
    assert.deepEqual((await writes(page)).slice(count),[[3,1,dose*10,0,ratio*10]]);
    assert.deepEqual(await page.evaluate(()=>[frame.dose_g,frame.target,frame.espresso,frame.ratio]),[dose,yieldG,18,2]);
    await stop();
    await click('#done');
  }
  await el('#lever').selectOption('');
  await click('#doseSettings');
  assert.equal(await el('#espresso').inputValue(),'18');
  await click('#close');
  await brew();
  assert.deepEqual((await writes(page)).at(-1),[3,1]);
  assert.deepEqual(await page.evaluate(()=>[frame.dose_g,frame.target]),[18,36]);
  assert((await writes(page)).every(([op])=>op===3 || op===4));
  await stop();
  check();
  console.log('Six one-shot profiles, rejection, ACK ordering and manual defaults passed');
}

async function graphLabels(page) {
  return page.evaluate(() => {
    const ctx = $('graph').getContext('2d');
    const labels = [];
    ctx.fillText = function(...args) {
      if (this.textAlign === 'right') labels.push(Number(args[0]));
      CanvasRenderingContext2D.prototype.fillText.apply(this,args);
    };
    try { drawGraph(); } finally { delete ctx.fillText; }
    return labels;
  });
}

async function graphTest({page,el,click,mode,check,shot,brew,stop}) {
  await page.clock.install();
  await click('#connect');
  await click('#sim');
  await mode('Pour-over');
  await brew();
  assert.equal(await el('#detail').textContent(),'Target 240.0 g');
  assert(await el('#reference').isHidden());
  const expected = [0,75,150,225,300];
  assert.deepEqual(await graphLabels(page),expected);
  await page.clock.fastForward(18000);
  assert(+await el('#weight').textContent() > 40);
  assert.deepEqual(await graphLabels(page),expected);
  await page.clock.fastForward(22000);
  assert.deepEqual(await graphLabels(page),expected);
  await shot('pourRange');
  await page.clock.fastForward(35000);
  const weight = +await el('#weight').textContent();
  assert(weight > 300 && (await graphLabels(page)).at(-1) >= weight);
  assert.equal(await el('#detail').textContent(),'Target 240.0 g');
  await stop();
  await click('#done');
  await el('#water').fill('256.1');
  await brew();
  assert.equal(await el('#detail').textContent(),'Target 256.1 g');
  assert.equal((await graphLabels(page)).at(-1),340);
  await stop();
  await click('#done');
  await mode('Recipes');
  await click('#new');
  await el('#name').fill('Two pours');
  await click('#add');
  await el('.stepRow select').last().selectOption({label:'Pour'});
  for (const [i,total] of [50,400].entries()) {
    const inputs = el('.stepRow').nth(i).locator('input');
    await inputs.nth(0).fill(String(total));
    await inputs.nth(1).fill('0');
    await inputs.nth(2).fill('0');
  }
  await mode('Save recipe');
  await brew();
  assert.equal(await el('#detail').textContent(),'Target 50.0 g');
  assert(await el('#reference').isHidden());
  assert.equal((await graphLabels(page)).at(-1),500);
  await page.clock.fastForward(15000);
  assert.equal(await el('#detail').textContent(),'Target 400.0 g');
  assert.equal((await graphLabels(page)).at(-1),500);
  await stop();
  check();
  console.log('Stable target axis, overrun, manual water and untimed steps passed');
}

async function icedResults({page,el,click,check,brew,stop}) {
  await page.clock.install();
  await click('#connect');
  await click('#sim');
  for (const [name,dose,hot,ice] of [['Orea V3 Ice',13.5,120,105],['Wave on Ice',16,150,140],['Z1 Dara',12,200,0]]) {
    await el('#picker').selectOption({label:name});
    await click('#prepare');
    if (name === 'Orea V3 Ice') {
      await click('#sizeRecipe');
      await el('#sizes button').first().click();
      await click('#applySize');
    }
    const total = '1:'+((hot+ice)/dose).toFixed(1);
    if (ice) assert((await el('.iceTotal').textContent()).endsWith(total));
    await brew();
    await page.clock.fastForward(await page.evaluate(()=>current.plan.durationMs+1500));
    await stop();
    const ratio = '1:'+(hot/dose).toFixed(2);
    assert.equal(await el('#countdown').textContent(),ice ? total+' with ice' : ratio);
    assert.equal(await el('#detail').textContent(),'Target '+hot.toFixed(1)+' g'+(ice ? ' \u00b7 Hot '+ratio : ''));
    assert.equal(await el('#cue').textContent(),'On target');
    assert.deepEqual(await page.evaluate(()=>[shot.result.weight_g,shot.result.ratio]),[hot,hot/dose]);
    await layout(page,320,568,['#cue','#countdown','#detail','#next','#done']);
    await click('#done');
    await click('#back');
  }
  check();
}

async function simulatorTest({page,el,click,mode,wait,check,choose,brew,stop,shot}) {
  await page.clock.install();
  await click('#connect');
  await click('#sim');
  await choose(9);
  await brew();
  const guidance = () => page.evaluate(()=>['cue','next','nextTime','paceStatus'].map(id=>$(id).textContent));
  assert.deepEqual(await guidance(),['Pour to 160 g','Wait with valve open','0:20','On pace']);
  await page.clock.fastForward(26000);
  assert.deepEqual(await guidance(),['Wait with valve open','Close valve, pour to 320 g','0:25','Waiting']);
  await page.clock.fastForward(20000);
  assert.deepEqual(await guidance(),['Close the valve','Pour to 320 g','0:23','Waiting']);
  assert.equal(await el('#weight').textContent(),'160.0');
  assert(await el('#paceTrack').isHidden());
  await page.clock.fastForward(5000);
  assert.deepEqual(await guidance(),['Pour to 320 g','Steep closed','0:50','On pace']);
  assert.equal(await el('#paceGoal').textContent(),'Target 7.0 g/s');
  await page.clock.fastForward(20000);
  assert.deepEqual(await guidance(),['Steep closed','Open valve now','0:05','Steeping']);
  await page.clock.fastForward(50000);
  assert.match(await el('#cue').textContent(),/Open valve now/);
  assert.equal(await el('#next').textContent(),'Drawdown');
  assert.equal(await el('#weight').textContent(),'320.0');
  const continuity = await page.evaluate(() => {
    const {samples,partial} = recorder.visible();
    return [partial, samples.at(-1).segment, samples.filter(s =>
      s.timer_elapsed_ms >= 70000 && s.timer_elapsed_ms <= 80000).length];
  });
  assert.deepEqual(continuity,[false,0,101]);
  await page.clock.fastForward(5000);
  assert.equal(await el('#cue').textContent(),'Drawdown');
  assert(await el('#paceTrack').isHidden());
  await stop();
  await click('#done');
  await click('#back');
  await el('#picker').selectOption({label:'Partners Switch'});
  await click('#prepare');
  await brew();
  for (const [seconds,cue] of [
    [41,'Pour to 140 g'],[35,'Close the valve'],[4,'Pour to 240 g'],
    [18,'Steep closed'],[53,'Open and drain'],[90,'Close and remove'],[5,'Drawdown']
  ]) {
    await page.clock.fastForward(seconds*1000);
    assert.equal(await el('#cue').textContent(),cue);
    if (cue==='Close the valve') assert.equal(await el('#weight').textContent(),'140.0');
    if (cue==='Pour to 240 g') assert.equal(await el('#paceGoal').textContent(),'Target 5.0 g/s');
  }
  assert.equal(await el('#weight').textContent(),'240.0');
  await stop();
  await click('#done');
  await mode('Espresso');
  for (const [i,[,dose,,yieldG,seconds]] of levers.entries()) {
    await el('#lever').selectOption(String(i));
    assert.equal(await el('#paceSeconds').inputValue(),String(seconds ?? ''));
    await wait('#start:enabled');
    await brew();
    assert.deepEqual(await page.evaluate(()=>[frame.dose_g,frame.espresso,frame.ratio]),[dose,18,2]);
    assert.equal(await el('#detail').textContent(),'Target '+yieldG.toFixed(1)+' g');
    assert.equal(await el('#reference').isVisible(),!!seconds);
    assert.equal(await el('#reference.both').count(),0);
    assert.deepEqual(await page.evaluate(() => current.graph.plan?.weight ?? null),seconds ? [[0,0],[seconds*1000,yieldG]] : null);
    if (!i) {
      assert.equal((await graphLabels(page)).at(-1),40);
      assert.equal(await el('#timer').textContent(),'0:00.0');
      assert.equal(await page.evaluate(() => recorder.visible().samples.length),0);
      assert.equal(await el('#countdown').textContent(),'');
      assert.deepEqual(await page.evaluate(() => {
        renderFrame({...frame,weight:-0.8});
        return [$('weight').textContent,$('countdown').textContent];
      }),['-0.8','']);
      const ink = await page.evaluate(() => {
        const c = $('graph'), ctx = c.getContext('2d');
        const pixels = ctx.getImageData(36,14,c.width-68,c.height-40).data;
        let green = 0;
        for (let j=0;j<pixels.length;j+=4) if (pixels[j+1]-pixels[j]>60 && pixels[j+3]>100) green++;
        return green;
      });
      assert(ink > 100);
      await page.clock.fastForward(5000);
      assert.deepEqual(await page.evaluate(() => [frame.timer_start_ms,frame.first_drop_ms]),[3000,3000]);
      assert.equal(await page.evaluate(() => recorder.visible().samples[0].timer_elapsed_ms),0);
      assert(+await el('#weight').textContent() < 5);
      await shot('robotPace');
      for (const width of [1440,941,320]) {
        await layout(page,width,width===320?568:900,['.legend','#reference','#graph','#cue','#detail','#countdown']);
        assert.match(await el('#countdown').textContent(),/^1:/);
        assert(await page.evaluate(() => {
          const cue = $('cue').getBoundingClientRect(), ratio = $('countdown').getBoundingClientRect();
          return cue.right < ratio.left && cue.top < ratio.bottom && ratio.top < cue.bottom &&
            cue.height <= parseFloat(getComputedStyle($('cue')).lineHeight) + 1;
        }),'Espresso ratio beside cue at '+width);
      }
      await shot('robotPaceMobile');
      await page.setViewportSize({width:1440,height:900});
    }
    await stop();
    await click('#done');
  }
  await el('#lever').selectOption('');
  await brew();
  assert.deepEqual(await page.evaluate(()=>[frame.dose_g,frame.target]),[18,36]);
  await stop();
  check();
  console.log('Simulator Switch cues, six espresso yields and manual defaults passed');
}

module.exports = [carouselTest,artworkTest,pourPickerTest,graphTest,simulatorTest,icedResults,collectionTest,collisionTest,espressoLibraryTest,leverTest];
