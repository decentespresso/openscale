const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');
const preview = require('./preview.cjs');
const { pourCount, defaultCount } = require('./test_catalog.cjs');

function mockBluetooth() {
  let seq = 0, id = 0, phase = 0, start = 0, dose = 18, shotMode = 0, ratio = 2;
  let shotDose, shotRatio;
  let time = 0, bytes = [], expected, timer, progress, choice = 0, count = 0, result;
  const device = new EventTarget();
  const channel = new EventTarget();
  const history = [];
  function emit(data) {
    if (data[0] === 129 && data[2] === window.skipFragment) {
      window.skipFragment = null;
      return;
    }
    channel.value = new DataView(Uint8Array.from(data).buffer);
    channel.dispatchEvent(new Event('characteristicvaluechanged'));
  }
  function frame() {
    if (window.silenceFrames) return;
    const data = new Uint8Array(68);
    const d = new DataView(data.buffer);
    const u32 = (offset, x) => d.setUint32(offset, x, true);
    const u16 = (offset, x) => d.setUint16(offset, x, true);
    time += 100;
    const elapsed = time - start;
    u32(0, 123); u32(4, time); u32(8, id); u32(12, start); u32(16, time);
    u32(20, 0); u32(24, shotMode && elapsed > 500 ? 500 : -1); u32(28, 7300);
    u32(32, result?.weight ?? (phase ? elapsed / 2 : 0)); u16(36, 510); u16(38, (shotDose ?? dose) * 10);
    u16(40, shotMode ? shotDose * shotRatio * 10 : choice ? 500 : 0);
    u16(42, choice ? 1000 : 0); u16(44, 80); u16(46, result?.seconds ?? Math.floor(elapsed / 1000));
    u16(48, 160); u16(50, dose * 10);
    data[54] = phase; data[56] = choice && phase && !shotMode ? 4 : 0;
    data[57] = data[56] ? 1 : 0; data[58] = choice; data[59] = 8 | shotMode | (phase === 2 ? 4 : 0);
    if (result) {
      data[56] = 7; data[57] = 0; data[59] |= 32;
    }
    data[60] = ratio * 10; u16(62, 520); u16(64, 500); data[66] = count;
    if (window.scaleStats) {
      data[59] |= 16;
      data[52] = window.scaleStats.notifyFailures;
      data[53] = window.scaleStats.bufferFailures;
      data[67] = 127;
    }
    if (window.fastTransfer) data[67] = 0x81;
    seq++;
    if (!window.smallMtu) {
      const length = window.truncateOne ? 67 : 68;
      window.truncateOne = false;
      emit([130, seq, ...data.subarray(0, length)]);
      return;
    }
    for (let i = 0; i < 4; i++) emit([129, seq, i, ...data.slice(i * 17, i * 17 + 17)]);
  }
  channel.readValue = async () => new DataView(Uint8Array.of(window.api || 1, 1, ...new TextEncoder().encode('3.1.18-main')).buffer);
  channel.startNotifications = async () => channel;
  channel.writeValueWithResponse = async data => {
    const [v, op, tx, lo, hi, arg, a, b] = data;
    const maxWrite = window.fastTransfer && !window.smallMtu && op === 11 ? 70 : 20;
    if (v !== 1 || data.length > maxWrite) throw Error('Protocol mismatch');
    history.push([...data]);
    if (window.legacyStart && op === 3 && data.length !== 6) return;
    if (window.stallWrite === op) {
      window.stallWrite = null;
      return new Promise(() => {});
    }
    if (window.failWrite === op) {
      window.failWrite = null;
      throw new Error('GATT write failed');
    }
    if (window.rejectOp === op) {
      window.rejectOp = null;
      emit([1, 128, tx, lo, hi, window.rejectStatus || 5, op]);
      frame();
      return;
    }
    if (op === 1) {
      clearInterval(timer);
      timer = setInterval(frame, 100);
    }
    if (op === 14) {
      if (!window.fastTransfer || data.length !== 10 || ![1,2,3].includes(arg)) throw Error('Preset');
      const digest = new DataView(data.buffer).getUint32(6, true);
      if (digest !== [1945606327,2396882722,3604092124][arg-1]) throw Error('Fingerprint');
      choice = arg;
      count = presets[choice-1].steps.length;
      window.plan = {mode:'recipe', recipe:presets[choice-1]};
    }
    if (op === 10) {
      expected = new DataView(data.buffer, 5);
      bytes = [];
      progress = 0;
    }
    if (op === 11 || op === 12) {
      if (++progress !== lo + hi * 256) throw Error('Order');
      if (op === 11) bytes.push(...data.slice(5));
      else {
        if (bytes.length !== expected.getUint16(0,true) || checksum(bytes) !== expected.getUint32(2,true)) throw Error('Integrity');
        window.plan = JSON.parse(new TextDecoder().decode(Uint8Array.from(bytes)));
        const preset = scaleGuides.findIndex(r => r &&
          JSON.stringify(drsRecipeForScale(r)) === JSON.stringify(window.plan.recipe));
        choice = preset >= 0 ? preset + 1 : window.plan.recipe ? 4 : 0;
        count = window.plan.recipe?.steps.length || 0;
      }
    }
    if (op === 3) {
      id++; phase = 2; shotMode = arg; start = time; result = null;
      shotDose = data.length === 9 ? (a + b * 256) / 10 : dose;
      if (!shotMode && window.plan?.recipe) shotDose = window.plan.recipe.dose_dg / 10;
      shotRatio = data.length === 9 ? data[8] / 10 : ratio;
    }
    if (op === 4) phase = 3;
    if (op === 6 && arg) dose = (a + b * 256) / 10;
    if (op === 7) ratio = a / 10;
    if (window.dropOn === op) {
      window.dropOn = null;
      window.mock.drop();
      return;
    }
    if (window.holdAck === op) {
      window.holdAck = null;
      window.releaseAck = () => emit([1,128,tx,lo,hi,0,op]);
    } else emit([1, 128, tx, lo, hi, 0, op]);
    if (op !== 11) frame();
  };
  device.name = 'Mock HDS';
  device.gatt = {
    connect: async () => {
      if (window.failReconnect) throw Error('Connection unavailable');
      device.gatt.connected = true;
      return { getPrimaryService: async uuid => {
        if (uuid !== 0xfff0) throw Error('Service');
        return { getCharacteristic: async key => key.endsWith('4a02') ? channel : null };
      }};
    },
    disconnect() { device.gatt.connected = false; clearInterval(timer); }
  };
  window.mock = { history, pauseFrames() { clearInterval(timer); }, finishRecipe() {
    result = { weight: 25134, seconds: Math.floor((time + 100) / 1000) - Math.floor(start / 1000) };
    phase = 3;
    frame();
  }, drop(finish = false) {
    device.gatt.disconnect();
    time += 1300;
    if (finish) {
      time += 1000;
      phase = 3;
    }
    device.dispatchEvent(new Event('gattserverdisconnected'));
  }};
  Object.defineProperty(navigator, 'bluetooth', { value: {
    requestDevice: async () => device, getDevices: async () => [device]
  }});
}

async function openPage(page, url, output) {
  const failures = [];
  page.on('dialog', async dialog => {
    failures.push('Unexpected browser dialog: ' + dialog.type());
    await dialog.dismiss();
  });
  page.on('pageerror', e => failures.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !m.text().includes('404')) failures.push(m.text()); });
  page.setDefaultTimeout(4500);
  await page.route('**/*', route => route.request().url().startsWith(url) ? route.continue() : route.abort());
  await page.addInitScript(mockBluetooth);
  await page.goto(url);
  const el = selector => page.locator(selector);
  const click = selector => el(selector).click();
  const mode = name => page.getByRole('button', { name, exact:true }).first().click();
  const wait = s => el(s).waitFor();
  const shot = (name,fullPage=false) => output && page.screenshot({path:output + '/' + name + '.png',animations:'disabled',fullPage});
  const check = () => assert.deepEqual(failures, []);
  const stop = async () => { await click('#stop'); await wait('#done'); };
  const brew = async () => { await click('#start'); await wait('#stop'); };
  const choose = async i => {
    const cover = el('.recipe').nth(i);
    await el('#picker').selectOption(String(i));
    assert.equal(await cover.getAttribute('aria-current'), 'true');
    await click('#prepare');
  };
  await wait('.recipe:first-child');
  return { page, el, click, mode, wait, shot, check, stop, brew, choose };
}

async function heartbeatTest({page,click,mode,wait,check}) {
  const start = new Date('2026-01-01T00:00:00Z');
  await page.clock.install({time:start});
  await page.clock.pauseAt(new Date(start.getTime()+1000));
  const advance = ms => page.clock.runFor(ms);
  const ops = () => page.evaluate(() => mock.history.map(packet => packet[1]));
  const online = () => page.evaluate(() => connected);
  const reset = () => page.evaluate(async () => {
    mock.history.length = 0;
    await connect(false);
  });
  const missPing = async () => {
    await page.evaluate(() => { window.holdAck = 2; });
    await advance(1500);
  };
  await mode('Espresso');
  await click('#connect');
  await click('#pair');
  await wait('#connect.online');
  await missPing();
  await page.evaluate(() => { window.late = window.releaseAck; window.holdAck = 2; });
  await click('#tare');
  await advance(2500);
  assert.deepEqual(await ops(),[1,2,2]);
  assert(await online());
  await page.evaluate(() => window.late());
  assert.deepEqual(await ops(),[1,2,2]);
  await page.evaluate(() => window.releaseAck());
  assert.deepEqual(await ops(),[1,2,2,5]);
  await advance(500);
  assert.deepEqual(await ops(),[1,2,2,5,2]);

  await reset();
  await missPing();
  await page.evaluate(() => { window.holdAck = 2; });
  await advance(2500);
  await click('#tare');
  await advance(2500);
  assert(!await online());
  await advance(1000);
  assert(await online());
  assert.deepEqual(await ops(),[1,2,2,1]);

  await reset();
  await missPing();
  await page.evaluate(() => mock.pauseFrames());
  await advance(2500);
  assert(!await online());
  assert.deepEqual(await ops(),[1,2]);
  for (const fault of ['failWrite','stallWrite','rejectOp','dropOn']) {
    await reset();
    await page.evaluate(key => { window[key] = 2; },fault);
    await advance(fault==='stallWrite'?4000:1500);
    assert(!await online(),fault);
    assert.deepEqual(await ops(),[1,2]);
  }
  for (const [op,data] of [[5,[]],[6,[1,180,0]],[7,[1,20]],[10,{version:2,mode:'free'}],[3,[1]],[4,[]]]) {
    await reset();
    await page.evaluate(([op,data]) => {
      window.holdAck = op;
      window.command = transport.send(op,data).then(() => 'accepted',error => error.message);
    },[op,data]);
    await advance(2500);
    assert.match(await page.evaluate(() => window.command),/No acknowledgement/);
    assert.deepEqual(await ops(),[1,op]);
  }
  check();
  console.log('Heartbeat verification, stale telemetry, late replies, write failures and no command replay passed');
}

async function connectionTest({page,el,click,mode,wait,check,brew,shot}) {
  const start = new Date('2026-01-01T00:00:00Z');
  await page.clock.install({time:start});
  await page.clock.pauseAt(new Date(start.getTime()+1000));
  const warnings = [];
  page.on('console',message => {
    if (message.type()==='warning' && message.text().includes('SofronioDRS')) warnings.push(message.text());
  });
  const advance = ms => page.clock.runFor(ms);
  const reason = () => el('#lastFailure b').textContent();
  await mode('Espresso');
  await click('#connect');
  await click('#pair');
  await wait('#connect.online');
  await click('#connect');
  assert.equal(await el('#lastFailure').count(),0);
  await click('#close');
  for (const [fault,label,ms] of [
    [{failWrite:2},'Bluetooth write failed',1500],
    [{stallWrite:2},'Bluetooth write failed',4000],
    [{rejectOp:2,rejectStatus:4},'Session expired',1500],
    [{silenceFrames:true},'Telemetry timeout',4500],
    [{holdAck:2},'Heartbeat verification failed',6500]
  ]) {
    await page.evaluate(fault => { Object.assign(window,fault); },fault);
    if (fault.holdAck) {
      await advance(1500);
      await page.evaluate(() => { window.holdAck = 2; });
    }
    await advance(ms-(fault.holdAck?1500:0));
    assert.match(await el('#connect span').textContent(),/Reconnecting/);
    assert.equal(await el('#notice').textContent(),'');
    await click('#connect');
    assert.equal(await reason(),label);
    assert(warnings.at(-1)?.includes(label),label);
    await page.evaluate(() => { window.silenceFrames = false; });
    await advance(1000);
    assert(await el('#dialog').isHidden());
    await click('#connect');
    assert.equal(await reason(),label);
    await click('#close');
  }
  await brew();
  await page.evaluate(() => { window.failReconnect = true; mock.drop(); });
  assert.match(await el('#signal').textContent(),/Reconnecting/);
  assert(await el('#stop').isDisabled());
  await click('#signal');
  assert.equal(await reason(),'Bluetooth connection lost');
  await shot('bleReconnecting');
  await advance(1000);
  assert.equal(await reason(),'Bluetooth connection lost');
  await page.evaluate(() => { window.failReconnect = false; });
  await advance(2000);
  assert(await el('#dialog').isHidden());
  assert(await el('#stop').isEnabled());
  await page.setViewportSize({width:320,height:568});
  await click('#signal');
  assert.equal(await reason(),'Bluetooth connection lost');
  assert(await el('#modal').evaluate(node => node.scrollWidth <= node.clientWidth));
  await shot('bleRestoredMobile');
  await page.evaluate(() => { window.failReconnect = true; mock.drop(); });
  assert.equal(await el('#modalTitle').textContent(),'Reconnecting');
  await wait('#saved button');
  await shot('bleReconnectingMobile');
  await advance(10000);
  assert.equal(await el('#modalTitle').textContent(),'Connect');
  assert.equal(await reason(),'Bluetooth connection lost');
  await page.evaluate(() => { window.failReconnect = false; });
  await click('#saved button');
  await wait('#stop:enabled');
  await click('#signal');
  assert.equal(await reason(),'Bluetooth connection lost');
  const count = warnings.length;
  await click('#disconnect');
  assert.equal(warnings.length,count);
  check();
  console.log('BLE disconnect reasons, live reconnect status and retained failure details passed');
}

async function historyTest({page, el, click, mode, wait, shot, check, brew, stop}) {
  assert.deepEqual(await el('#modes button').allTextContents(),['Recipes','Espresso','Pour-over','History']);
  assert.equal(await el('header nav').count(),0);
  for (const width of [320,390]) {
    await page.setViewportSize({width,height:844});
    await el('#theme').focus();
    await page.keyboard.press('Tab');
    const clear = await el('#settings').evaluate(button => {
      const style = getComputedStyle(button);
      const ring = parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth);
      const box = button.getBoundingClientRect();
      return button.matches(':focus-visible') && ring > 0 && box.width >= 44 &&
        button.previousElementSibling.getBoundingClientRect().right <= box.left - ring &&
        box.right + ring <= button.nextElementSibling.getBoundingClientRect().left &&
        document.querySelector('.brand').getBoundingClientRect().bottom <= box.bottom;
    });
    assert(clear, 'Header keyboard focus at '+width);
    await shot('focus'+width);
  }
  await page.setViewportSize({width:1440,height:900});
  await click('#history');
  await wait('#deleteAll:disabled');
  await click('#connect');
  await click('#sim');
  await mode('Pour-over');
  for (let i=0; i<3; i++) {
    await brew();
    await page.waitForFunction(() => recorder.visible().samples.length >= 3);
    await stop();
    await click('#done');
  }
  await click('#history');
  await el('[id^=ghost]').first().click();
  assert.equal(await el('#modes [aria-pressed=true]').textContent(),'History');
  await click('#back');
  await wait('#deleteAll:enabled');
  const keys = await page.evaluate(async () => (await historyDb.list()).map(row=>row.key));
  assert.equal(keys.length,3);
  const key = keys[1];
  await click('[data-open="' + key + '"]');
  const name = 'Test <b> & café';
  await el('#newName').fill(name);
  await click('#rename button');
  await page.getByText(name,{exact:true}).waitFor();
  for (const [width,height] of [[1440,900],[320,568]]) {
    await page.setViewportSize({width,height});
    const buttons = await page.evaluate(() => {
      const positions = selector => [...document.querySelector(selector).querySelectorAll('button')].map(e=>e.getBoundingClientRect());
      const ordered = rects => rects.every((r,i) => r.right <= innerWidth && (!i || r.left >= rects[i-1].right));
      return [ordered(positions('.title')),ordered(positions('.entry')),
        document.documentElement.scrollWidth <= innerWidth];
    });
    assert.deepEqual(buttons,[true,true,true]);
    assert.equal(await el('.title #deleteAll + #load').count(),1);
    assert.equal(await el('#delete'+key+' + #export'+key+' + #ghost'+key).count(),1);
    await shot('history'+width);
    await click('#deleteAll');
    await wait('#deleteDialog[open]');
    assert.match(await el('#deleteMessage').textContent(),/3 brews/);
    assert.equal(await el('#deleteDialog :focus').textContent(),'Cancel');
    await shot('deleteAll'+width);
    await page.keyboard.press('Escape');
    assert(await el('#deleteAll').evaluate(node => node === document.activeElement));
    assert.equal(await el('.entry').count(),3);
  }
  let exported;
  for (const ext of ['csv','json']) {
    await click('#export'+key);
    await wait('#dialog[open] .formats');
    assert.equal(await el('#modal b').textContent(),name);
    await shot('formatPicker');
    const file = page.waitForEvent('download');
    await click('#'+ext);
    const download = await file;
    assert.equal(download.suggestedFilename(),'brew.'+ext);
    exported = fs.readFileSync(await download.path(),'utf8');
    assert(await page.evaluate(async ({key,exported}) => {
      const parsed = readDrsTraceFile(exported);
      const original = await historyDb.read(key);
      return parsed.traceId === makeDrsTraceId(original) && parsed.shot.samples.length === original.samples.length;
    },{key,exported}));
    assert(await el('#dialog').isHidden());
  }
  await click('#delete'+key);
  assert((await el('#deleteMessage').textContent()).startsWith(name));
  await click('#deleteDialog [value=cancel]');
  assert.equal(await el('.entry').count(),3);
  await click('#delete'+key);
  await click('#acceptDelete');
  await el('#delete'+key).waitFor({state:'detached'});
  assert.equal(await el('.entry').count(),2);
  assert.equal(await page.evaluate(key=>historyDb.read(key),key),undefined);
  await click('#deleteAll');
  await page.evaluate(async text => {
    const {shot,traceId,name} = readDrsTraceFile(text);
    await historyDb.save(shot,traceId,name);
  },exported);
  await click('#acceptDelete');
  await page.waitForFunction(() => document.querySelectorAll('.entry').length === 1);
  assert.equal(await el('.entry b').textContent(),name);
  assert(await page.evaluate(async keys => (await Promise.all(keys.map(key=>historyDb.read(key)))).every(x=>!x),keys));
  await click('#deleteAll');
  await click('#acceptDelete');
  await wait('#deleteAll:disabled');
  await page.reload();
  await click('#history');
  await wait('#deleteAll:disabled');
  assert.equal(await el('.entry').count(),0);
  assert(await el('#load').isEnabled());
  check();
  console.log('History row exports, cancellation, single and bulk deletion, concurrent addition and reload passed');
}

async function test(page, url, output) {
  const { el, click, mode, wait, shot, check, stop, brew, choose } = await openPage(page,url,output);
  assert.equal(await el('.recipe').count(), defaultCount);
  assert((await el('.recipe[aria-current=true]').boundingBox()).width > 500);
  await page.waitForFunction(() => document.querySelectorAll('#covers .hasPhoto').length === 3);
  assert.equal(await el('#covers img[src]').count(),3);
  assert(await page.evaluate(() => [...document.images].slice(0,2).every(img => img.naturalWidth > 900)));
  await shot('library');
  await page.getByRole('button',{name:/^Hoffmann 1-Cup/}).press('ArrowRight');
  assert.equal(await el('#totals b').first().textContent(), '20 g');
  assert(await page.getByRole('button',{name:/^Kasuya 4:6/}).evaluate(node=>node===document.activeElement));
  await page.keyboard.press('Tab');
  assert.equal(await el(':focus').getAttribute('aria-label'),'Favorite: Kasuya 4:6');
  await click('#prev');
  await page.setViewportSize({width:320,height:568});
  await page.waitForFunction(() => document.querySelector('.recipe[aria-current=true]').getBoundingClientRect().width > 230);
  await shot('mobile');
  await page.mouse.move(220,360);
  await page.mouse.down();
  await page.mouse.move(90,360,{steps:6});
  await page.mouse.up();
  assert.equal(await el('#position').textContent(), '02 / ' + defaultCount);
  await click('#prev');
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= 320));
  await click('#settings');
  assert.equal(await el('#smoothing').inputValue(), '400');
  await shot('smoothing320');
  const rates = [];
  await page.evaluate(() => {
    window.flowStep = [0,10].map((flow_g_s,i) => ({timer_elapsed_ms:i*100,weight_g:i,flow_g_s,segment:0}));
  });
  for (const ms of [0,200,400,800,1200,1600]) {
    await el('#smoothing').selectOption(String(ms));
    rates.push(await page.evaluate(() => displaySeries(window.flowStep)[1].flow_g_s));
  }
  assert(rates[0] === 10 && rates.every((v,i) => v > 0 && (!i || v < rates[i-1])));
  assert.deepEqual(await page.evaluate(() => {
    const point = (i, weight_g, segment = 0) => ({timer_elapsed_ms:i*100,weight_g,flow_g_s:0,segment});
    const dip = Array.from({length:31}, (_,i) => point(i, i ? 249.7 : 250));
    const weights = samples => displaySeries(samples).map(p => p.weight_g);
    return {
      held: weights(dip).every(g => g === 250),
      recovered: weights([...dip.slice(0,27), point(27,250)]).every(g => g === 250),
      sustained: weights([...dip, point(31,249.7)]).slice(0,2),
      large: weights([point(0,250),point(1,249.8),point(2,249.69)]),
      gap: weights([point(0,250), point(1,249.9,1), point(8,249.8,1)]),
      raw: dip[1].weight_g
    };
  }), {held:true,recovered:true,sustained:[250,249.7],large:[250,249.8,249.69],gap:[250,249.9,249.8],raw:249.7});
  await page.reload();
  await click('#settings');
  assert.equal(await el('#smoothing').inputValue(), '1600');
  await click('#connectScale');
  await page.setViewportSize({width:1440,height:900});
  await page.evaluate(() => window.api = 2);
  await click('#pair');
  await wait('#error:not(:empty)');
  assert.match(await el('#error').textContent(), /Unsupported/);
  assert(!await el('#connect.online').count());
  await page.evaluate(() => window.api = 1);
  await click('#saved button');
  await wait('#connect.online');
  await click('#settings');
  await el('#smoothing').selectOption('400');
  await shot('settings');
  assert(await page.evaluate(() => window.mock.history.every(d => d[1] <= 2)));
  await el('#espresso').fill('19.5');
  await click('#espressoForm button');
  await el('#ratio').fill('2.4');
  await click('#targetForm button');
  assert.equal(await el('#capture,#subtract,#mass').count(),0);
  assert(!await page.evaluate(() => window.mock.history.some(d => d[1] === 8 || d[1] === 9)));
  await click('#close');
  await click('#settings');
  assert.equal(await el('#espresso').inputValue(), '19.5');
  assert.equal(await el('#ratio').inputValue(), '2.4');
  await click('#close');
  for (const [i, name] of ['Hoffmann 1-Cup','Kasuya 4:6','Howell V60'].entries()) {
    await choose(i);
    await shot('prep' + i);
    if (!i) {
      await page.evaluate(() => window.dropOn = 11);
      await click('#send');
      await page.waitForFunction(() => window.mock.history.filter(d => d[1] === 1).length === 2);
      await wait('#connect.online');
      assert.deepEqual(await page.evaluate(() => window.mock.history.filter(d => d[1] >= 10).map(d => d[1])), [10,11]);
    }
    await click('#tare');
    await brew();
    assert.equal(await page.evaluate(() => window.plan.recipe.name), name);
    if (!i) {
      assert.deepEqual(await page.evaluate(() => {
        const recipe = current.recipe, plan = recipePlan(recipe);
        const range = graphRange([], [], current.graph);
        const signal = [0,5,30,4,0].map((flow_g_s,i) =>
          ({timer_elapsed_ms:i*100, weight_g:20-i, flow_g_s, segment:Number(i === 4)}));
        const smoothed = displaySeries(signal);
        const f = { origin_ms: 1780, timer_start_ms: 0, seconds: 228 };
        return [
          missingTail(f, 227230), missingTail(f, 226800),
          recipeResult(1.12), recipeResult(-2), recipeResult(2.1), recipeResult(-2.1),
          range.duration, range.high >= 250, plan.flow.slice(0,4),
          graphRange(signal.slice(0,3), [], current.graph, 0.5).rate,
          smoothed[2].flow_g_s < 10, signal[2].flow_g_s, smoothed[4].flow_g_s,
          movingTip(smoothed.slice(0,3),0.5).weight_g,
          movingTip(smoothed,0.5).weight_g
        ];
      }), [false,true,'On target','On target','Above target','Below target',120000,true,
        [[0,5],[10000,5],[10000,0],[45000,0]],22,true,30,0,18.5,16]);
      assert(await el('#reference.both').isVisible());
      await page.waitForFunction(() => recorder.visible().samples.length > 10);
      assert(await page.evaluate(() => document.querySelector('.stream').getAnimations().some(a => a.animationName === 'drip')));
      const level = await el('#vessel').evaluate(node => node.style.getPropertyValue('--fill'));
      await page.waitForFunction(last => document.querySelector('#vessel').style.getPropertyValue('--fill') !== last, level);
      await page.emulateMedia({reducedMotion:'reduce'});
      assert.equal(await el('.stream').evaluate(node => node.getAnimations().length), 0);
      await page.emulateMedia({reducedMotion:'no-preference'});
      for (const [width,height] of [[320,568],[375,667],[390,844],[430,932],[768,1024],[1440,900]]) {
        await page.setViewportSize({width,height});
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        const layout = await page.evaluate(() => {
          const fits = id => {
            const e = document.getElementById(id);
            const r = e.getBoundingClientRect();
            return r.height > 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth && e.scrollWidth <= e.clientWidth + 1;
          };
          const c = document.querySelector('#graph');
          const pixels = c.getContext('2d').getImageData(0,0,c.width,c.height).data;
          if (!pixels.some((v,i) => i % 4 === 3 && v > 0)) return ['blank graph'];
          return ['weight','flow','timer','delta','cue','detail','next','countdown','graph','stop'].filter(id => !fits(id));
        });
        await shot('live' + width);
        assert.deepEqual(layout, [], String(width));
      }
    }
    await page.waitForFunction(() => recorder.visible().samples.length > 12);
    if (i === 2) {
      await page.evaluate(() => window.mock.drop());
      await page.waitForFunction(() => recorder.visible().samples.at(-1)?.segment === 1);
      assert.equal(await page.evaluate(() => window.mock.history.filter(d => d[1] === 3).length), 3);
    }
    if (!i) {
      await page.evaluate(() => window.mock.finishRecipe());
      await wait('#done');
      assert.equal(await el('#liveState').textContent(), 'Result');
      assert.equal(await el('#cue').textContent(), 'On target');
      assert.equal(await el('#delta').textContent(), '+1.3');
      assert.match(await el('#comparison').textContent(), /deadline/);
      await page.waitForFunction(async () => {
        const [entry] = await historyDb.list();
        return entry && !entry.partial && (await historyDb.read(entry.key)).recipe?.steps.length === 9;
      });
    } else await stop();
    if (i === 2) assert.match(await el('#liveState').textContent(), /gap/);
    await click('#done');
    await click('#back');
  }
  await mode('Espresso');
  await brew();
  assert(await el('#reference').isHidden());
  await page.waitForFunction(() => document.querySelector('#cue').textContent.includes('First drop'));
  assert.equal(await el('#next').textContent(), '');
  assert.equal(await el('#progress i').count(), 1);
  assert.match(await el('#countdown').textContent(), /^1:/);
  await shot('espresso');
  await page.evaluate(() => window.mock.drop(true));
  await wait('#done');
  assert.match(await el('#liveState').textContent(), /gap/);
  await shot('result');
  await page.waitForFunction(() => historyDb.list().then(rows => rows[0].mode === 1 && rows[0].partial));
  assert.equal(await page.evaluate(() => window.mock.history.filter(d => d[1] === 4).length), 2);
  await click('#done');
  await mode('Pour-over');
  await mode('Practice');
  assert.equal(await el('#practice').getAttribute('aria-pressed'),'true');
  assert.equal(await el('#modes [aria-pressed=true]').textContent(),'Pour-over');
  await brew();
  assert.equal(await page.evaluate(() => current.graph.targetG), null);
  await page.waitForFunction(() => document.querySelector('#comparison').textContent.includes('in range'), null, {timeout:7000});
  await stop();
  await click('#done');
  await mode('Practice');
  assert.equal(await el('#practice').getAttribute('aria-pressed'),'false');
  assert.equal(await el('#workspace .title h1').textContent(), 'Pour-over');
  await el('#goalValue').fill('16');
  assert.equal(await el('#water').inputValue(), '256.0');
  await el('#water').fill('272');
  assert.equal(await el('#goalValue').inputValue(), '17.0');
  await brew();
  assert.equal(await el('#runTitle').textContent(), 'Pour-over');
  assert.equal(await page.evaluate(() => graphRange([], [], current.graph).high), 340);
  assert.equal(await page.evaluate(() => window.plan.mode), 'free');
  await page.waitForFunction(() => recorder.visible().samples.length > 23);
  await stop();
  await click('#done');
  await click('#history');
  await wait('[data-open] >> nth=0');
  await el('[data-open]').first().click();
  await el('#newName').fill('My pour');
  await click('#rename button');
  await page.getByText('My pour', {exact:true}).click();
  const exports = [];
  for (const ext of ['csv','json']) {
    const download = page.waitForEvent('download');
    await click('#' + ext);
    const content = fs.readFileSync(await (await download).path(), 'utf8');
    assert((await page.evaluate(t => readDrsTraceFile(t).shot.samples.length, content)) > 20);
    exports.push({name:'trace.' + ext, mimeType:'text/plain', buffer:Buffer.from(content)});
  }
  await click('#derive');
  await el('#name').fill('My recipe');
  await el('#photo').setInputFiles(__dirname + '/external/hoffmann.webp');
  await mode('Save recipe');
  await wait('#export');
  const file = page.waitForEvent('download');
  await click('#export');
  const recipe = fs.readFileSync(await (await file).path(), 'utf8');
  assert(!recipe.includes('photo'));
  await page.reload();
  await choose(defaultCount);
  await page.waitForFunction(() => document.querySelector('.picture img').naturalWidth === 1200);
  await click('#remove');
  assert.equal(await el('#deleteTitle').textContent(),'Delete recipe?');
  await click('#deleteDialog [value=cancel]');
  assert.equal(await el('#workspace h1').textContent(),'My recipe');
  await click('#remove');
  await click('#acceptDelete');
  const importer = page.waitForEvent('filechooser');
  await click('#load');
  await (await importer).setFiles({name:'recipe.json', mimeType:'application/json', buffer:Buffer.from(recipe)});
  await wait('#name');
  assert.equal(await el('#name').inputValue(), 'My recipe');
  await mode('Save recipe');
  await wait('#export');
  await click('#history');
  await page.getByText('My pour', {exact:true}).click();
  await click('#use');
  await click('#connect');
  await click('#pair');
  await wait('#connect.online');
  await brew();
  assert.equal(await page.evaluate(() => window.plan.mode), 'ghost');
  assert.equal(await el('#reference').textContent(), 'Ghost');
  assert.equal(await page.evaluate(() => current.graph.targetG), null);
  await stop();
  await click('#done');
  await click('#history');
  await page.getByText('My pour', {exact:true}).click();
  await el('#newName').fill('Unsaved edit');
  await click('#delete');
  await page.keyboard.press('Escape');
  assert.equal(await el('#newName').inputValue(),'Unsaved edit');
  assert(await el('#dialog').isVisible());
  await click('#delete');
  await click('#acceptDelete');
  await page.getByText('My pour', {exact:true}).waitFor({state:'hidden'});
  for (const file of exports) {
    const chooser = page.waitForEvent('filechooser');
    await click('#load');
    await (await chooser).setFiles(file);
    await page.waitForFunction(() => historyDb.list().then(rows => rows.length === 7));
    const imported = await page.evaluate(async () => {
      const entry = (await historyDb.list())[0];
      return (await historyDb.read(entry.key)).samples;
    });
    assert(imported.length > 20);
    if (file === exports[0]) {
      await el('[data-open]').first().click();
      await click('#delete');
      await click('#acceptDelete');
      await page.waitForFunction(() => historyDb.list().then(rows => rows.length === 6));
    }
  }
  await click('#connect');
  await click('#disconnect');
  await click('#connect');
  await click('#sim');
  await mode('Recipes');
  await click('#theme');
  await shot('light');
  for (let i=0; i<pourCount; i++) {
    await choose(i);
    await brew();
    await stop();
    await click('#done');
    await click('#back');
  }
  for (const name of ['Espresso','Pour-over','Practice','History']) {
    await mode(name);
    if (name === 'History') await el('[id^="ghost"]').first().click();
    await brew();
    if (name === 'Espresso') assert.equal(await el('#next').textContent(), '');
    await stop();
    await click('#done');
  }
  check();
  console.log('Chrome DRS workflows and layouts passed');
}

(async () => {
  const server = preview().listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const browser = await chromium.launch({channel:'chrome'});
  const url = 'http://127.0.0.1:' + server.address().port + '/';
  const output = process.env.DRS_SCREENSHOTS;
  let page;
  try {
    for (const suite of [require('./test_scaling.cjs'),require('./test_brew_aids.cjs'),require('./test_discovery.cjs'),require('./test_reliability.cjs'),
        heartbeatTest,connectionTest,require('./test_ble_diagnostics.cjs'),historyTest,
        ...require('./test_brew_regressions.cjs'), require('./test_categories.cjs'), ...require('./test_collection.cjs')]) {
      page = await browser.newPage({viewport:{width:1440,height:900}});
      await suite(await openPage(page,url,output));
      await page.close();
    }
    page = await browser.newPage({viewport:{width:1440,height:900}});
    await test(page, url, output);
  }
  catch (error) {
    console.error((await page.locator('body').innerText()).slice(0,900));
    throw error;
  } finally { await browser.close(); server.close(); }
})().catch(error => { console.error(error); process.exit(1); });
