const assert = require('node:assert/strict');

async function transfer({page, click, wait, check}) {
  assert.deepEqual(await page.evaluate(() => scaleGuides.map(recipe => recipe?.name ?? null)),
    ['Hoffmann 1-Cup','Kasuya 4:6','Howell V60',null,null,'Kurasu Wave','Switch Hybrid','Chemex 3-Cup']);
  await page.evaluate(() => { window.fastTransfer = true; });
  await click('#connect');
  await click('#pair');
  await wait('#connect.online');
  const send = i => page.evaluate(async i => {
    const recipe = drsRecipeForScale(presets[Math.abs(i)]);
    if (i < 0) recipe.name += ' 2';
    mock.history.length = 0;
    await transport.send(10, {version:2, mode:'recipe', recipe});
    return mock.history.filter(p => p[1] >= 10).map(p => [p[1],p.length,p[5]]);
  }, i);
  for (let i=0; i<3; i++) assert.deepEqual(await send(i), [[14,10,i+1]]);
  await page.evaluate(() => { window.rejectOp = 14; window.rejectStatus = 3; });
  await assert.rejects(send(0), /Invalid setting/);
  assert.deepEqual(await page.evaluate(() => mock.history.map(p => p[1]).filter(x => x >= 10)), [14]);
  for (const limit of [70,20]) {
    await page.evaluate(small => { window.smallMtu = small; }, limit === 20);
    const packets = await send(-1);
    assert.equal(packets[0][0],10);
    assert.equal(packets.at(-1)[0],12);
    assert(packets.slice(1,-1).every(([op,n]) => op === 11 && n <= limit));
    assert.equal(packets[1][1],limit);
  }
  check();
  console.log('Verified preset selection, rejection without replay and large/small MTU uploads passed');
}

async function presetBrews({page, click, wait, brew, stop, el, check}) {
  await click('#connect');
  await click('#pair');
  await wait('#connect.online');
  for (const [choice,name,dose] of [[6,'Kurasu Wave',15],[7,'Switch Hybrid',20],[8,'Chemex 3-Cup',26]]) {
    await page.evaluate(small => { window.smallMtu = small; }, choice === 7);
    await el('#picker').selectOption({label:name});
    await click('#prepare');
    await brew();
    assert.equal(await page.evaluate(() => frame.choice),choice);
    await page.waitForFunction(() => recorder.visible()?.samples.length >= 3);
    await stop();
    await page.waitForFunction(async ([name,dose]) => {
      const [entry] = await historyDb.list();
      const saved = entry && await historyDb.read(entry.key);
      return saved?.recipe?.name === name && saved.dose_g === dose && saved.result && saved.samples.length;
    }, [name,dose]);
    await click('#done');
    await click('#back');
  }
  assert(await page.evaluate(() => {
    const data = new DataView(new ArrayBuffer(68));
    data.setUint32(0,123,true);
    data.setUint8(60,20);
    data.setUint8(58,9);
    return decodeFrame(data) === null;
  }));
  check();
}

async function espressoGhost({page, click, wait, brew, stop, mode, el, check}) {
  await click('#connect');
  await click('#pair');
  await wait('#connect.online');
  await el('#picker').selectOption({label:'Kurasu Wave'});
  await click('#prepare');
  await click('#send');
  await page.waitForFunction(() => !busy && window.plan?.mode === 'recipe');
  await mode('Espresso');
  await brew();
  await page.waitForFunction(() => recorder.visible()?.samples.length >= 8);
  await stop();
  await click('#done');
  await click('#history');
  await el('[id^=ghost]').first().click();
  assert.equal(await el('#oled,#send').count(),0);
  await page.evaluate(() => { mock.history.length = 0; });
  await brew();
  assert.deepEqual(await page.evaluate(() => [window.plan.mode,frame.choice,frame.mode,mock.history.map(p=>p[1]).filter(op=>op>2)]),
    ['recipe',6,1,[3]]);
  await stop();
  check();
  console.log('Espresso Ghost keeps the selected pour-over guide');
}

async function longTrace({page, click, mode, check}) {
  await page.clock.install();
  await click('#connect');
  await click('#sim');
  await mode('Pour-over');
  await click('#start');
  await page.waitForFunction(()=>frame.phase === 2);
  await page.clock.fastForward(601000);
  await page.waitForFunction(async()=>!!(await historyDb.list()).length);
  const saved = await page.evaluate(async () => {
    const [entry] = await historyDb.list();
    const record = await historyDb.read(entry.key);
    const data = drsTraceJson(record,entry);
    const through = samples => samples.at(-1).timer_elapsed_ms;
    const files = [JSON.stringify(data),drsExportCsv(data)];
    return [entry.partial,!!drsGhostPacket(record,'test'),through(displaySeries(record.samples)),
      ...files.map(text => new Blob([text]).size <= drsTraceFileLimit && through(readDrsTraceFile(text).shot.samples))];
  });
  assert.deepEqual(saved,[false,true,600000,600000,600000]);
  check();
  console.log('Ten-minute trace, graph, JSON, CSV and Ghost passed');
}

module.exports = [transfer,presetBrews,espressoGhost,longTrace];
