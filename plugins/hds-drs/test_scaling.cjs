const assert = require('node:assert/strict');

const schedules = [
  ['Kasuya 4:6',16,[40,96,144,192,240],[0,45,90,130,160]],
  ['Hoffmann 1-Cup',12,[40,80,120,160,200],[0,45,70,90,110]],
  ['Origami Cone',18,[40,120,200,280],[0,30,60,90]],
  ['Origami Cone',20,[50,120,220,300],[0,30,70,105]],
  ['Origami Cone',25,[50,160,220,280,340,400],[0,30,45,65,90,120]],
  ['Chemex for Two',26,[130,260,390],[0,60,120]],
  ['V60 for Two',24,[48,160,240,320,400],[0,30,60,90,120]],
  ['Flash Brew',24,[24,80,160,240,268],[0,30,60,90,120]],
  ['Orea V3 Wide',12,[60,150,240],[0,60,120]],
  ['Orea V3 Ice',13.5,[30,60,90,120],[0,40,60,80]],
  ['Z1 Dara',12,[40,90,150,200],[0,40,80,120]],
  ['Z1 Dara',18,[60,135,225,300],[0,40,80,120]],
  ['Z1 Easy Does It',18,[60,110,160,210,260],[0,40,75,105,135]],
  ['Z1 Lazy Sunday',17,[50,150,250],[0,40,105]],
  ['V60 Show Horse',18,[72,144,288],[0,45,90]],
  ['V60 Drip-Assist',17,[60,134.2,268.4],[0,50,75]],
  ['Melodrip Clean',18,[54,126,198,288],[0,48,85,122]],
  ['Switch on Ice',20,[40,140],[0,40]],
  ['Kyoto Flash',16,[40,100,150],[0,40,70]],
  ['Kurasu Wave',12,[24,120,200],[0,35,105]],
  ['Hasami 101',12,[72,144,192],[0,45,75]],
  ['B75 Quick Flow',18,[54,150,300],[0,45,75]],
  ['B75 Quick Flow',21,[63,175,350],[0,45,75]],
  ['FLO Light',13.5,[45,135,225],[0,40,80]],
  ['April 60-40',14.3,[110,220],[0,30]],
  ['Lazy Kono',12.8,[40,120,200],[0,40,90]],
  ['Orea O2 for Two',18,[90,300],[0,40]],
  ['Big Boy Litre',40,[100,350,600],[0,45,120]],
  ['Big Boy Litre',70,[160,410,660,910,1160],[0,60,120,180,240]],
  ['Stagg X Nest',22,[57.2,136.4,215.6,294.8,374],[0,45,85,125,165]],
  ['Stagg X Nest',22.5,[58.5,139.5,220.5,301.5,382.5],[0,45,85,125,165]],
  ['Pulsar Low Bed',24.3,[72.9,413.1],[0,60]],
  ['Pulsar Low Bed',30,[90,510],[0,60]],
  ['Tricolate 1:20',18.5,[55.5,212.8,370],[0,60,240]],
  ['Tricolate 1:20',22,[66,253,440],[0,60,240]],
  ['Nel Light',26,[52,416],[0,40]],
  ['Orea V4 Easy',25,[100,175,250,325,400],[0,40,85,120,165]]
];

function checkRules(schedules) {
  const originals = JSON.stringify(pourRecipes);
  const stats = {published:0,method:0,strength:0,fixed:0,plans:0};
  const get = name => pourRecipes.find(r => r.name === name);
  for (const base of pourRecipes) {
    const rule = sizeRule(base);
    const kind = rule?.[0] || 'fixed';
    stats[kind]++;
    if (sizeRule({...base}) || sizeRule({...base,guide:base.name})) throw Error('Copy matched '+base.name);
    if (!rule) {
      stats.plans++;
      continue;
    }
    if (sizedRecipe(base,base.dose_dg) !== base) throw Error('Original replaced '+base.name);
    const sizes = new Set(recipeSizes(base).map(r => r.dose_dg));
    for (let d=1;d<=3000;d++) {
      if (sizes.has(d) !== (sizeIndex(rule,d)>=0)) throw Error('Undiscoverable size '+base.name+' '+d);
      if (sizeIndex(rule,d)<0) continue;
      const r = sizedRecipe(base,d);
      const payload = drsRecipeForScale(r);
      const [match] = matchingRecipes([base],{dose:[d/10,d/10],amount:[water(r),water(r)]});
      if (match?.dose_dg !== d || water(match) !== water(r)) throw Error('Wrong filter match '+base.name+' '+d);
      if (payload.dose_dg !== d || libraryId(r) !== libraryId(base) || originalGuide(r) !== base)
        throw Error('Invalid recipe identity '+base.name);
      if (kind === 'strength' && JSON.stringify(base.steps)!==JSON.stringify(payload.steps))
        throw Error('Strength changed water or timing '+base.name);
      if (kind === 'method' && Math.abs(water(base)*d/base.dose_dg-water(r))>.051)
        throw Error('Ratio changed '+base.name);
      if (base.name === 'B75 Quick Flow' && d >= 180 && !r.notes.includes('185 paper'))
        throw Error('B75 needs tall paper');
      if (base.name.startsWith('Z1 ')) {
        let previous = 0;
        for (const step of r.steps.filter(s=>s.target_dg)) {
          if (step.target_dg-previous !== 50*drsRecipeStepPace(step)) throw Error('Z1 pace '+base.name);
          previous = step.target_dg;
        }
        if (inCategory(r,'valve') || !inCategory(r,'disc') || !inCategory(r,'diffuser')) throw Error('Z1 gear '+base.name);
        if (kind === 'strength' && r !== base && !/coarser/i.test(r.prep.grind)) throw Error('Z1 grind '+base.name);
      }
      if (base.name === 'Switch Hybrid') {
        const [first,wait,second,steep,release] = r.steps;
        const close = first.seconds+wait.seconds;
        const open = close+second.seconds+steep.seconds;
        if (first.target_dg!==8*d || second.target_dg!==16*d || valveTime(second)!==2 || release.seconds!==5 ||
            close!==(d===300?60:d===450?90:45) || open!==(d===300?150:d===450?165:120) ||
            !inCategory(r,'valve') || r.steps.some(s=>s.seconds<=0)) throw Error('Valve times '+d);
      }
      stats.plans++;
    }
  }
  for (const [name,d] of [['Switch Hybrid',149],['Switch Hybrid',251],['Switch Hybrid',275],
    ['Switch Hybrid',200.5],['Orea V4 Easy',200],['Flash Brew',250],['Tricolate 1:20',179],
    ['Tricolate 1:20',221],['Pulsar Low Bed',199],['Pulsar Low Bed',301],['Stagg X Nest',261],
    ['B75 Quick Flow',240],['Origami Cone',210],['Kyoto Flash',170],
    ['Stagg XF Batch',420],['Chemex Kone',450],['Z1 Micro',120],['Z1 Dara',150],
    ['Z1 Easy Does It',170],['Z1 Lazy Sunday',180]]) {
    try { sizedRecipe(get(name),d); } catch { continue; }
    throw Error('Unexpected size '+name+' '+d);
  }
  if (JSON.stringify(pourRecipes)!==originals) throw Error('Modified library');
  const pulsar = sizedRecipe(get('Pulsar Low Bed'),300);
  if (pulsar.timing!=='mixed' || pulsar.steps.at(-1).seconds || pulsar.steps.some(drsRecipeStepPace))
    throw Error('Pulsar should follow the water level');
  const actual = schedules.map(([name,grams]) => {
    const r = sizedRecipe(get(name),grams*10);
    const targets = [], starts = [];
    let t = 0;
    for (const step of r.steps) {
      if (step.target_dg) {
        targets.push(step.target_dg/10);
        starts.push(t);
      }
      t += step.seconds;
    }
    return [name,grams,targets,starts];
  });
  return {stats,actual};
}

async function checkBrewBar(page,last) {
  const bar = page.locator('.recipeActions,.espressoControls > .actions');
  const position = () => bar.evaluate(node=>getComputedStyle(node).position);
  await page.setViewportSize({width:1024,height:768});
  assert.equal(await position(),'static');
  await page.setViewportSize({width:320,height:568});
  assert.equal(await position(),'fixed');
  await page.evaluate(()=>document.fonts.ready);
  const result = await bar.evaluate((node,last)=>{
    scrollTo(0,0);
    const top = node.getBoundingClientRect().top;
    scrollTo(0,document.documentElement.scrollHeight);
    const rect = node.getBoundingClientRect();
    const buttons = [...node.querySelectorAll('button')].every(button=>{
      const box = button.getBoundingClientRect();
      return box.left>=0 && box.right<=innerWidth && box.height>=44 &&
        button.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2));
    });
    const clear = document.querySelector(last).getBoundingClientRect().bottom<=rect.top;
    const fixed = scrollY>0 && rect.top===top && rect.bottom===innerHeight;
    scrollTo(0,0);
    return {buttons,clear,fixed};
  },last);
  assert.deepEqual(result,{buttons:true,clear:true,fixed:true});
}

async function checkZ1(page,packet) {
  const el = s => page.locator(s);
  const click = s => el(s).click();
  const stored = () => page.evaluate(()=>localStorage.getItem('sofronio.size/v1:Z1 Dara'));
  await el('#picker').selectOption({label:'Z1 Micro'});
  assert.equal(await el('#quickSize').count(),0);
  await click('#prev');
  assert.equal(await el('#quickSize').getAttribute('title'),'Adjust strength: 15 / 17 g');
  await el('#picker').selectOption({label:'Z1 Dara'});
  assert.equal(await el('#quickSize').getAttribute('title'),'Scale recipe: 12 / 18 g');
  await el('#quickSize').press('Enter');
  assert.equal(await el('#batchFixed').textContent(),'12');
  await page.keyboard.press('Escape');
  assert(await el('#quickSize').evaluate(n=>n===document.activeElement));
  await click('#filter');
  await el('#byBrewer').selectOption('Orea Z1');
  assert.equal(await el('#applyFilters').textContent(),'Show 4 recipes');
  await el('#byDose input').first().press('End');
  assert.equal(await el('#byDose b').textContent(),'18 g');
  assert.equal(await el('#applyFilters').textContent(),'Show 2 recipes');
  await el('#byWater input').last().press('Home');
  assert(await el('#applyFilters').isDisabled());
  await el('#byWater input').last().press('End');
  await el('#byWater input').first().press('End');
  assert.equal(await el('#byWater b').textContent(),'300 g');
  assert.equal(await el('#applyFilters').textContent(),'Show 1 recipe');
  await click('#applyFilters');
  assert.equal(await el('#picker option').textContent(),'Z1 Dara');
  assert.deepEqual(await el('#totals b').allTextContents(),['18 g','300 g','2:15']);
  await click('#prepare');
  assert.equal(await el('#batchFixed').textContent(),'18');
  assert.deepEqual(await el('#batchRows td:nth-child(3)').allTextContents(),['60 g','75 g','90 g','75 g']);
  await click('#close');
  assert.equal(await stored(),null);
  await click('#quickSize');
  await click('#applySize');
  assert.equal(await stored(),'180');
  assert.equal(await el('#sizeRecipe b').textContent(),'12 / 18 g');
  assert.deepEqual((await el('.facts span').allTextContents()).slice(0,2),['18 g','300 g']);
  await click('#send');
  const {recipe} = await packet();
  assert.equal(recipe.name,'Z1 Dara');
  assert.equal(recipe.dose_dg,180);
  assert.deepEqual(recipe.steps.map(s=>[s.target_dg,s.seconds]),
    [[600,12],[0,28],[1350,15],[0,25],[2250,18],[0,22],[3000,15]]);
  await click('#back');
  await click('#clearFilters');
  await el('#searchRecipes').fill('Z1 Dara');
  await click('#prepare');
  assert.equal(await el('.facts span').first().textContent(),'18 g');
  await click('#back');
  await el('#searchRecipes').fill('Z1 12/200');
  await click('#prepare');
  assert.equal(await el('#batchFixed').textContent(),'12');
  await click('#close');
  assert.equal(await stored(),'180');
  await click('#prepare');
  await click('#applySize');
  assert.equal(await stored(),null);
  await click('#back');
  await el('#searchRecipes').fill('');
}

async function scaling({page,scale,check}) {
  const el = s => page.locator(s);
  const click = s => el(s).click();
  const open = async name => {
    await el('#picker').selectOption({label:name});
    await click('#prepare');
  };
  const batch = i => el('#sizes button').nth(i).click();
  const output = process.env.DRS_SCREENSHOTS;
  const shot = async (name,width,height) => {
    await page.setViewportSize({width,height});
    await page.evaluate(()=>document.fonts.ready);
    await page.waitForFunction(()=>document.querySelector('#sizeRecipe svg').getBBox().width>0);
    if (output) await page.screenshot({path:output+'/scaling-'+name+'.png',animations:'disabled'});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth &&
      (!$('dialog').open || $('dialog').scrollWidth <= $('dialog').clientWidth)),name);
  };
  const {stats,actual} = await page.evaluate(checkRules,schedules);
  assert.deepEqual(stats,{published:9,method:20,strength:8,fixed:23,plans:648});
  assert.deepEqual(actual,schedules);
  await click('#filter');
  for (const [size,count] of Object.entries(stats).slice(0,4)) {
    await el('#bySize').selectOption(size);
    assert.equal(await el('#picker option').count(),count);
  }
  await el('#bySize').selectOption('published');
  await el('#byStyle').selectOption('valve');
  assert.deepEqual(await el('#picker option').allTextContents(),['Switch Hybrid']);
  await click('#applyFilters');
  await page.reload();
  await el('#picker').waitFor();
  assert.equal(await el('#picker option').count(),1);
  await click('#clearFilters');
  await open('Robot Classic');
  await checkBrewBar(page,'.espressoControls .pace');
  await el('#lever').selectOption('');
  assert.equal(await el('#start').evaluate(node=>getComputedStyle(node.parentElement).position),'static');
  await click('#back');
  await open('Wave on Ice');
  assert.equal(await el('#sizeRecipe').count(),0);
  await checkBrewBar(page,'.preparation li:last-child');
  assert(await el('.recipeActions .customNotice').isVisible());
  await click('#back');
  await open('Switch Hybrid');
  await click('#sizeRecipe');
  const input = el('#batchDose');
  for (const invalid of ['14.9','25.1','30','45','15.14','']) {
    await input.fill(invalid);
    assert(await el('#applySize').isDisabled());
  }
  await input.fill('15');
  assert(await el('#lessDose').isDisabled());
  await click('#moreDose');
  assert.equal(Number(await input.inputValue()),16);
  await input.fill('24.9');
  assert.equal(await el('#batchWater').textContent(),'398.4');
  await shot('desktop',1440,940);
  await shot('phone',390,844);
  await batch(2);
  assert(await el('#applySize').isDisabled());
  assert.match(await el('#batchHint').textContent(),/requires a Switch 03/);
  await shot('blocked',320,568);
  await el('#switchSize').selectOption({label:'Switch 03'});
  assert.deepEqual(await el('#batchRows td:nth-child(2)').allTextContents(),['0:00','1:30','1:32','2:45']);
  await click('#applySize');
  assert.match(await el('.preparation').innerText(),/Hario Switch 03/);
  await click('#sizeRecipe');
  await click('#originalSize');
  assert.equal(await input.inputValue(),'20');
  await page.keyboard.press('Escape');
  assert.equal(await el('.facts span').nth(1).textContent(),'720 g');
  await page.reload();
  await open('Switch Hybrid');
  assert.match(await el('.preparation').innerText(),/Hario Switch 03/);
  assert.equal(await el('.facts span').nth(1).textContent(),'720 g');
  await click('#sizeRecipe');
  assert.equal(await el('#switchSize option:checked').textContent(),'Switch 03');
  await click('#originalSize');
  await click('#applySize');
  assert.equal(await el('.facts span').nth(1).textContent(),'320 g');
  await click('#back');
  await open('Howell V60');
  assert.equal(await el('#sizeRecipe span').textContent(),'Adjust strength');
  assert.equal(await el('#sizeRecipe b').textContent(),'25\u201328 g');
  await click('#sizeRecipe');
  await input.fill('27.5');
  await shot('strength',320,568);
  await click('#applySize');
  assert.equal(await el('.facts span').nth(1).textContent(),'390 g');
  await click('#back');
  await open('Orea V3 Ice');
  await click('#sizeRecipe');
  await batch(0);
  await shot('ice',390,844);
  await click('#applySize');
  assert.match(await el('.ice').textContent(),/105 g ice before tare .* 120 g hot water/);
  await el(scale ? '.preparation .art.blue .curve' : '.preparation .art.hasPhoto').waitFor();
  if (!scale) assert.equal(await el('.preparation img').getAttribute('src'),'orea-ice.webp');
  await shot('prepared',390,844);
  const download = page.waitForEvent('download');
  await click('#export');
  const file = await (await download).path();
  const {recipe} = JSON.parse(require('node:fs').readFileSync(file,'utf8'));
  assert.equal(recipe.dose_dg,135);
  assert.equal(recipe.guide,'Orea V3 Ice');
  await click('#edit');
  assert.equal(await el('#dose').inputValue(),'13.5');
  await el('#name').fill('Small ice');
  await click('#editForm .primary:not(#add)');
  await el('.ice').waitFor();
  assert.match(await el('.ice').textContent(),/105 g ice/);
  assert.equal(await el('#sizeRecipe').count(),0);
  await click('#back');
  await page.setViewportSize({width:1280,height:840});
  await open('Kasuya 4:6');
  assert.equal(await el('.customNotice').count(),0);
  await click('#sizeRecipe');
  await batch(0);
  await click('#applySize');
  assert(await el('.customNotice').isVisible());
  if (scale) assert.deepEqual(scale.commands,[]);
  else {
    await page.evaluate(()=>{window.fastTransfer=true;});
    await click('#connect');
    await click('#pair');
  }
  await el('#connect.online').waitFor();
  const packet = async () => {
    await page.waitForFunction(()=>!busy);
    return scale ? scale.commands.at(-1) : page.evaluate(()=>window.plan);
  };
  await click('#send');
  const payload = await packet();
  assert.deepEqual(payload,{version:2,mode:'recipe',recipe:{name:'Kasuya 4:6',dose_dg:160,timing:'time',
    steps:[400,960,1440,1920,2400].map((target_dg,i)=>({target_dg,seconds:[45,45,40,30,50][i],pace_s:0}))}});
  await click('#back');
  assert.equal(await el('#picker option:checked').textContent(),'Kasuya 4:6');
  await checkZ1(page,packet);
  await open('Origami Cone');
  await click('#sizeRecipe');
  for (const [i,grind,temp,water] of [[1,740,95.6,280],[2,646,94.4,300],[3,725,96.1,400]]) {
    await batch(i);
    assert.equal(await el('#batchPrep').textContent(),grind+' microns / '+temp+'\u00b0C');
    assert.equal(await el('#batchWater').textContent(),String(water));
  }
  await shot('origami',320,568);
  await click('#applySize');
  assert.equal(await el('#workspace h1').textContent(),'Origami Geometry');
  assert.match(await el('.sources').textContent(),/Onyx Coffee Lab, Geometry/);
  assert.doesNotMatch(await el('.sources').textContent(),/Tropical Weather/);
  await click('#send');
  const {recipe:cone} = await packet();
  assert.equal(cone.name,'Origami Geometry');
  assert.equal(cone.dose_dg,250);
  assert.deepEqual(cone.steps.filter(s=>s.target_dg).map(s=>s.target_dg),[500,1600,2200,2800,3400,4000]);
  await click('#back');
  await open('Kyoto Flash');
  await click('#sizeRecipe');
  await batch(1);
  assert.equal(await el('#batchPrep').textContent(),'70 g ice before tare / Medium-fine / 91\u00b0C');
  await click('#applySize');
  assert.match(await el('.iceTotal').textContent(),/220 g water including ice/);
  assert.match(await el('.sources a').first().getAttribute('href'),/japanese-brew-guide-on-iced/);
  await click('#send');
  const {recipe:kyoto} = await packet();
  assert.deepEqual(kyoto.steps.map(s=>s.seconds),[10,30,10,20,10]);
  await click('#back');
  await open('Stagg X Pulse');
  assert.equal(await el('.facts span').nth(2).textContent(),'By weight');
  await click('#send');
  const {recipe:stagg} = await packet();
  assert.equal(stagg.timing,'weight');
  assert.equal(stagg.steps[1].seconds,30);
  assert.deepEqual(stagg.steps.filter(s=>s.target_dg).map(s=>[s.target_dg,s.seconds,s.pace_s]),
    [[400,0,8],[920,0,10],[1440,0,10],[1960,0,10],[2480,0,10],[3000,0,10]]);
  await click('#back');
  for (const [name,kind,dose,targets,rest] of [
    ['Stagg XF Batch','Published sizes',40,[80,132,184,236,288,340,392,444,496,548,600],30],
    ['Chemex Kone','Method-based estimate',40,[80,600],40],
    ['Flash Brew','Method-based estimate',24,[24,80,160,240,268]]
  ]) {
    await open(name);
    await click('#sizeRecipe');
    assert.equal(await el('#batch .spread b').textContent(),kind);
    assert.equal(await el('#sizes button').nth(1).getAttribute('aria-pressed'),'true');
    await batch(0);
    assert.deepEqual(await el('#batchRows td:last-child').allTextContents(),targets.map(g=>g+' g'));
    if (rest) assert.equal(await el('#batchRows tr:nth-child(2) td:nth-child(2)').textContent(),'After '+rest+' s rest');
    else assert.equal(await el('#batchPrep').textContent(),'132 g ice before tare / Medium-fine / 93.3\u00b0C');
    const key = name.split(' ')[0].toLowerCase();
    await shot(key+'-desktop',1280,900);
    await shot(key+'-phone',390,844);
    await click('#applySize');
    if (name==='Stagg XF Batch') {
      assert.equal(await el('.sources a[href$="/stagg-xf-pour-over-set"]').count(),1);
      assert.match(await el('.preparation').innerText(),/Medium-fine/);
    } else assert.match(await el('.preparation').innerText(),/Method-based estimate/);
    if (!rest) {
      assert.match(await el('.ice').textContent(),/132 g ice before tare .* 268 g hot water/);
      assert.doesNotMatch(await el('.preparation').innerText(),/Last 35 g|165 g ice/);
    }
    await click('#send');
    const {recipe:sent} = await packet();
    assert.equal(sent.dose_dg,dose*10);
    assert.deepEqual(sent.steps.filter(s=>s.target_dg).map(s=>s.target_dg/10),targets);
    if (rest) {
      assert.equal(sent.timing,'weight');
      assert.equal(sent.steps[1].seconds,rest);
      assert(sent.steps.every(s=>!s.target_dg || !s.seconds && s.pace_s>0));
      if (!scale) {
        const points = await page.evaluate(({sent,rest})=>[1,17,17+rest,170].map(t=>{
          const {step,guide,target,remaining} = simulatedPour(sent,t);
          return [step,guide,target,remaining];
        }),{sent,rest});
        assert.deepEqual(points,[[1,4,80,0],[2,5,80,(rest-1)*1000],[3,4,targets[1],0],[0,6,600,0]]);
      }
    }
    await click('#back');
  }
  await page.getByRole('button',{name:'Pour-over',exact:true}).click();
  await el('#pourRecipe').selectOption({label:'Orea V4 Easy'});
  await click('#sizeRecipe');
  await batch(1);
  await shot('orea',390,844);
  await click('#applySize');
  await click('#practice');
  assert.equal(await el('#favorite').count(),0);
  await click('#practice');
  assert.equal(await el('#pourRecipe option:checked').textContent(),'Easy for Two');
  await click('#favorite');
  assert.equal(await el('.facts span').nth(1).textContent(),'400 g');
  await click('#start');
  await page.waitForFunction(()=>recorder.visible()?.samples.length>3);
  assert(await el('#start').isHidden() && await el('#tare').isHidden());
  assert.equal(await el('#runTitle').textContent(),'Easy for Two');
  const plan = scale ? scale.commands.at(-2) : await page.evaluate(()=>window.plan);
  assert.equal(plan.recipe.dose_dg,250);
  assert.deepEqual(plan.recipe.steps.filter(s=>s.target_dg).map(s=>s.target_dg),[1000,1750,2500,3250,4000]);
  assert.deepEqual(await page.evaluate(()=>drsRecipeForScale(current.recipe)),plan.recipe);
  await click('#stop');
  await el('#done').waitFor();
  await page.waitForFunction(async()=> (await historyDb.list()).length===1);
  await click('#done');
  await el('#pourRecipe').selectOption({label:'Melodrip Clean'});
  assert.equal(await el('#pourRecipe option:text-is("Orea V4 Easy")').count(),1);
  await click('#sizeRecipe');
  assert.equal(await el('#batchRows tr:last-child td:nth-child(2)').textContent(),'1 cm');
  await click('#close');
  await page.getByRole('button',{name:'Recipes',exact:true}).click();
  await click('[data-scope=recent]');
  assert.deepEqual(await el('#picker option').allTextContents(),['Orea V4 Easy']);
  await page.reload();
  await el('#picker').waitFor();
  assert.equal(await el('[data-scope=recent]').getAttribute('aria-pressed'),'true');
  assert.deepEqual((await el('#totals b').allTextContents()).slice(0,2),['25 g','400 g']);
  assert.doesNotMatch(await el('.caption').innerText(),/Mine/);
  if (!scale) await el('.recipe .art.hasPhoto').waitFor();
  await click('#list');
  assert.deepEqual(await el('.amounts span').allTextContents(),['25 g','400 g']);
  await click('.openRecipe');
  assert.equal(await el('#favorite').getAttribute('aria-pressed'),'true');
  if (!scale) {
    await click('#connect');
    await click('#pair');
  }
  await el('#connect.online').waitFor();
  await click('#send');
  assert.deepEqual(await packet(),plan);
  await click('#sizeRecipe');
  await click('#originalSize');
  await click('#applySize');
  assert.equal(await el('#favorite').getAttribute('aria-pressed'),'true');
  await click('#back');
  await click('#carousel');
  await page.reload();
  await el('#picker').waitFor();
  assert.equal(await el('#totals b').first().textContent(),'16 g');
  await click('[data-scope=all]');
  await open('Howell V60');
  assert.deepEqual((await el('.facts span').allTextContents()).slice(0,2),['27.5 g','390 g']);
  await click('#back');
  await open('Switch Hybrid');
  assert.equal(await el('.facts span').nth(1).textContent(),'320 g');
  await page.getByRole('button',{name:'Pour-over',exact:true}).click();
  await el('#pourRecipe').selectOption({label:'Orea V3 Ice'});
  assert.match(await el('.ice').textContent(),/105 g ice before tare .* 120 g hot water/);
  await el('#pourRecipe').selectOption({label:'Flash Brew'});
  assert.match(await el('.ice').textContent(),/132 g ice before tare .* 268 g hot water/);
  await click('#sizeRecipe');
  await click('#originalSize');
  await click('#applySize');
  assert.match(await el('.ice').textContent(),/165 g ice before tare .* 335 g hot water/);
  await el('#pourRecipe').selectOption({label:'Kasuya 4:6'});
  assert.equal(await el('.facts span').first().textContent(),'16 g');
  await page.evaluate(()=>localStorage.setItem('sofronio.size/v1:Kasuya 4:6','9999'));
  await page.reload();
  await open('Kasuya 4:6');
  assert.equal(await el('.facts span').first().textContent(),'20 g');
  if (check) check();
  console.log(stats.plans+' recipe plans, size filters, mobile preview, copies, brewing, remembered sizes and Recent transfers passed');
}

module.exports = scaling;
module.exports.wifi = async (browser,data) => {
  let offset = 0;
  const scale = require('./preview_wifi.cjs')(data,100,()=>performance.now()+offset);
  const page = await browser.newPage({reducedMotion:'reduce'});
  const errors = [];
  try {
    page.setDefaultTimeout(5000);
    page.on('pageerror',e=>errors.push(e.message));
    await new Promise(resolve=>scale.server.listen(0,'127.0.0.1',resolve));
    const host = 'http://127.0.0.1:'+scale.server.address().port;
    await page.route('**/*',r=>r.request().url().startsWith(host+'/') ? r.continue() : r.abort());
    await page.goto(host+'/apps/hds-drs/');
    await page.waitForSelector('#connect.online');
    await page.waitForSelector('#picker');
    await scaling({page,scale});
    await page.click('#back');
    await page.selectOption('#picker',{label:'Stagg XF Batch'});
    await page.click('#prepare');
    await page.click('#start');
    await page.waitForFunction(()=>frame.step===1 && frame.dose_g===40 && frame.target===80);
    for (const [seconds,step,target] of [[17,2,80],[31,3,132],[11,4,184],[93,0,600]]) {
      offset += seconds*1000;
      await page.waitForFunction(([s,g])=>frame.step===s && frame.target===g,[step,target]);
    }
    assert.equal(await page.textContent('#cue'),'Drawdown');
    assert.equal(await page.textContent('#weight'),'600.0');
    await page.click('#stop');
    assert.deepEqual(errors,[]);
  } finally { await page.close(); scale.close(); }
};
