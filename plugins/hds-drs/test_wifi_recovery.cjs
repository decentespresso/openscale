const assert = require('node:assert/strict');
const preview = require('./preview_wifi.cjs');

module.exports = async function recovery(browser, data) {
  const scale = preview(data);
  const a = await browser.newPage();
  const b = await browser.newPage();
  try {
    await new Promise(resolve => scale.server.listen(0,'127.0.0.1',resolve));
    const host = 'http://127.0.0.1:' + scale.server.address().port;
    const url = host + '/apps/hds-drs/';
    const started = Date.now();
    let failures = 0, frames = 0, attempts = 0;
    const errors = [];
    for (const page of [a,b]) {
      page.setDefaultTimeout(10000);
      page.on('pageerror',e => errors.push(e.message));
      await page.route('**/*',route => {
        const path = route.request().url();
        if (!path.startsWith(host+'/')) return route.abort();
        if (page === a && path.endsWith('/dashboard.js') && !attempts++) return route.fulfill({status:503});
        if (path.endsWith('/api/drs/brew-config') && Date.now() - started < 5500) {
          failures++;
          return route.fulfill({status:503,body:'{}',contentType:'application/json'});
        }
        return route.continue();
      });
    }
    a.on('websocket',s=>s.on('framereceived',()=>frames++));
    await a.goto(url);
    await a.waitForSelector('#connect.online',{timeout:18000});
    assert(failures > 0 && attempts === 2 && frames > 5);
    await a.waitForFunction(()=>frame?.interval===100);
    assert.deepEqual(scale.commands,['rate 10']);
    scale.drop();
    await a.waitForSelector('#connect:not(.online)',{state:'attached'});
    await a.waitForFunction(()=>connected && frame?.interval===100);
    assert.deepEqual(scale.commands,['rate 10','rate 10']);
    const smoothing = await a.evaluate(()=>[100,200,500].map(ms => {
      const samples = [0,10,0].map((flow_g_s,i)=>({timer_elapsed_ms:i*ms,segment:Number(i===2),flow_g_s,weight_g:0}));
      const rates = [0,200,400,800].map(value=>{
        setSmoothing(value);
        return displaySeries(samples).map(p=>p.flow_g_s);
      });
      setSmoothing(400);
      return rates.every(([a,b,c],i)=>a===0 && c===0 && b>0 && (!i ? b===10 : b<rates[i-1][1]));
    }));
    assert.deepEqual(smoothing,[true,true,true]);
    await a.getByRole('button',{name:'Pour-over',exact:true}).click();
    await a.click('#practice');
    await a.click('#start');
    await a.waitForFunction(()=>recorder.visible()?.samples.length>4);
    assert(await a.evaluate(()=>{
      const points = recorder.visible().samples.slice(-5);
      return points.at(-1).timestamp - points[0].timestamp < 800;
    }));
    await a.click('#stop');
    await a.waitForSelector('#done');
    assert.equal(await a.evaluate(async()=>(await historyDb.list()).length),0);
    await b.goto(url);
    await b.waitForSelector('#connect.online');
    await b.getByRole('button',{name:'Espresso',exact:true}).click();
    await b.click('#start');
    await a.waitForFunction(()=>frame.mode===1 && frame.phase===2 && recorder.visible()?.samples.length>4);
    await b.click('#stop');
    for (const page of [a,b]) {
      await page.waitForSelector('#done');
      assert.equal(await page.textContent('#runTitle'),'Espresso');
      await page.waitForFunction(async()=>(await historyDb.list()).length===1);
      assert.equal(await page.evaluate(async()=>(await historyDb.list())[0].mode),1);
    }
    assert.deepEqual(errors,[]);
    console.log('WiFi bundle retry, HTTP recovery with active telemetry, smoothing and second-client espresso after Practice passed');
  } finally {
    await a.close();
    await b.close();
    scale.close();
  }
};
