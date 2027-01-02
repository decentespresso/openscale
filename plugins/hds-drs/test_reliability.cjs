const assert = require('node:assert/strict');
const fs = require('node:fs');

module.exports = async function reliability({page, shot, scale, check}) {
  const el = selector => page.locator(selector);
  const click = selector => el(selector).click();
  const mode = name => page.getByRole('button',{name,exact:true}).first().click();
  const select = name => el('#picker').selectOption({label:name});
  const widths = [[390,844],[1280,800],[320,568]];
  const views = async (label, selector) => {
    for (const [width,height] of widths) {
      await page.setViewportSize({width,height});
      await page.evaluate(() => document.fonts.ready);
      assert(await el(selector).evaluate(node => {
        const box = node.getBoundingClientRect();
        return document.documentElement.scrollWidth <= innerWidth && box.left >= 0 && box.right <= innerWidth &&
          node.scrollWidth <= node.clientWidth && (!document.body.classList.contains('focused') ||
            (box.bottom <= innerHeight && $('graph').getBoundingClientRect().height > 30));
      }), label + ' at ' + width);
      await shot(label + '-' + width);
    }
  };
  await page.emulateMedia({reducedMotion:'reduce'});
  await select('Switch on Ice');
  await click('#prepare');
  await click('#edit');
  await el('#name').fill('Iced Switch');
  await el('#notes').fill('My lighter roast');
  await el('#rows .stepRow').first().locator('input').nth(1).fill('9');
  await click('#add');
  await el('#rows .stepRow').last().locator('input').last().fill('Let drain');
  await el('#dose').fill('');
  await mode('History');
  await mode('Recipes');
  await click('#resumeDraft');
  assert.equal(await el('#dose').inputValue(),'');
  await el('#dose').fill('15');
  await click('#back');
  await page.reload();
  await el('#resumeDraft').waitFor();
  await views('resume','#draftBar');
  await click('#resumeDraft');
  assert.equal(await el('#name').inputValue(),'Iced Switch');
  assert.equal(await el('#rows .stepRow').count(),5);
  assert.equal(await el('#rows .stepRow').last().locator('input').last().inputValue(),'Let drain');
  await mode('Save recipe');
  await el('#remove').waitFor();
  assert.match(await el('.ice').textContent(),/150 g ice after brewing/);
  await click('#back');
  await el('#picker').waitFor();
  assert(await el('#draftBar').isHidden());
  await click('#filter');
  await el('#byCategory').selectOption('iced');
  await el('#byBrewer').selectOption('Hario Switch');
  await click('#applyFilters');
  assert.deepEqual(await el('#picker option').allTextContents(),['Switch on Ice','Iced Switch · Mine']);
  await select('Iced Switch · Mine');
  await click('#prepare');
  await click('#edit');
  await el('#name').fill('Cold Switch');
  await click('#back');
  await click('#discardDraft');
  await click('#acceptDelete');
  await el('#draftBar').waitFor({state:'hidden'});

  const connect = async () => {
    if (!scale) {
      await click('#connect');
      await click('#pair');
    }
    await el('#connect.online').waitFor();
    await page.waitForFunction(()=>connected && frame?.pour === 16);
  };
  await connect();
  await mode('Pour-over');
  await el('#water').fill('250');
  await el('#margin').fill('0.2');
  await mode('Recipes');
  await mode('Pour-over');
  assert.equal(await el('#water').inputValue(),'250');
  await click('#practice');
  await click('#practice');
  await page.reload();
  await connect();
  await mode('Pour-over');
  assert.equal(await el('#water').inputValue(),'250');
  await click('#start');
  await page.waitForFunction(()=>recorder.visible()?.samples.length>4);
  assert.equal(await el('#detail').textContent(),'Target 250.0 g');
  await click('#stop');
  await click('#done');
  await el('#goalValue').fill('16');
  assert.equal(await el('#water').inputValue(),'256.0');
  if (scale) scale.drop();
  else await page.evaluate(()=>mock.drop());
  await page.waitForFunction(()=>!connected);
  assert.equal(await el('#gross').textContent(),'– g');
  await page.waitForFunction(()=>connected && !!frame);
  await el('#pourRecipe').selectOption({label:'Iced Switch · Mine'});
  await click('#start');
  await page.waitForFunction(()=>recorder.visible()?.samples.length>4 && frame.phase===2);
  const config = scale ? scale.commands.find(command=>command.recipe?.name==='Iced Switch').recipe :
    await page.evaluate(()=>window.plan.recipe);
  assert.equal(config.name,'Iced Switch');
  assert.equal(config.guide,undefined);
  assert.equal(config.notes,undefined);
  if (scale) scale.drop();
  else await page.evaluate(()=>mock.drop());
  await el('#instrument.stale').waitFor();
  assert(await el('#stop').isDisabled());
  assert.equal(await el('#liveState').textContent(),'Disconnected');
  await shot('interrupted');
  await page.waitForFunction(()=>connected && !$('instrument').classList.contains('stale') && !$('stop').disabled);
  await page.evaluate(()=>{
    const save = historyDb.save;
    historyDb.save = async () => {
      historyDb.save = save;
      throw new Error('Storage full');
    };
  });
  await click('#stop');
  await el('#recovery').waitFor();
  const [hot,dose] = await page.evaluate(()=>[shot.result.weight_g,shot.dose_g]);
  assert(hot < 140);
  assert.equal(await el('#countdown').textContent(),'1:'+((hot+150)/dose).toFixed(1)+' with ice');
  assert((await el('#detail').textContent()).endsWith('Hot 1:'+(hot/dose).toFixed(2)));
  await views('recovery','#recovery');
  const file = page.waitForEvent('download');
  await click('#rescueExport');
  const json = fs.readFileSync(await (await file).path(),'utf8');
  const data = JSON.parse(json);
  assert.deepEqual(data.recipe,config);
  const roundTrip = await page.evaluate(text=>readDrsTraceFile(text).shot.recipe,json);
  assert.deepEqual(roundTrip,config);
  await assert.rejects(page.evaluate(text=>{
    const data = JSON.parse(text);
    data.recipe.steps[0].target_dg = -1;
    readDrsTraceFile(JSON.stringify(data));
  },json),/Step 1/);
  await click('#done');
  await mode('History');
  await click('#theme');
  await views('unsaved','#recovery');
  await click('#retrySave');
  await el('#recovery').waitFor({state:'hidden'});
  await page.waitForFunction(async id=>(await historyDb.list()).some(entry=>entry.traceId===id),data.trace_id);
  assert.equal(await page.evaluate(async id=>{
    const entry = await historyDb.find(id);
    return (await historyDb.read(entry.key)).recipe.name;
  },data.trace_id),'Iced Switch');
  await page.evaluate(async id=>historyDb.rename((await historyDb.find(id)).key,'My morning brew'),data.trace_id);
  await mode('Recipes');
  await click('[data-scope=recent]');
  assert.deepEqual(await el('#picker option').allTextContents(),['Iced Switch · Mine']);
  await click('[data-scope=all]');
  check?.();
  console.log('Recipe drafts, iced copies, exact targets, disconnects, recovery and trace plans passed');
};
