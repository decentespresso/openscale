const assert = require('node:assert/strict');

function installAids() {
  const log = window.aidLog = {requests:0, releases:0, tones:[], vibrations:[]};
  Object.defineProperty(navigator,'vibrate',{value:pattern=>{
    log.vibrations.push(pattern);
    return true;
  }});
  Object.defineProperty(navigator,'wakeLock',{value:{request:async type=>{
    if (type !== 'screen') throw Error('Wrong lock type');
    log.requests++;
    if (log.block) throw Error('Permission denied');
    if (log.delay) await new Promise(resolve=>window.finishRequest=resolve);
    const sentinel = new EventTarget();
    sentinel.release = async ()=>{
      log.releases++;
      sentinel.dispatchEvent(new Event('release'));
    };
    return sentinel;
  }}});
  window.AudioContext = class {
    state = 'running';
    currentTime = 0;
    createOscillator() {
      return {frequency:{},connect(){},start(){log.tones.push(this.frequency.value);},stop(){}};
    }
    createGain() {
      return {gain:{setValueAtTime(){},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){}};
    }
  };
}

async function configure({page,el,click,shot}) {
  await page.addInitScript(installAids);
  await page.reload();
  await el('#picker').waitFor();
  await click('#settings');
  await click('#cueSettings');
  assert(await el('#tryCue').isDisabled());
  assert(await el('#cue-awake').isChecked());
  await click('#cue-sound');
  await click('#tryCue');
  assert.deepEqual(await page.evaluate(()=>aidLog),{requests:0,releases:0,tones:[740],vibrations:[]});
  await click('#cue-vibration');
  await click('#tryCue');
  assert.deepEqual(await page.evaluate(()=>aidLog.vibrations),[80]);
  await shot('brew-cues');
  await page.reload();
  await el('#picker').waitFor();
  if (await page.evaluate(()=>onScale)) await el('#connect.online').waitFor();
}

async function aidTest({page,el,click,shot,choose,brew,stop,check}) {
  await configure({page,el,click,shot});
  await page.clock.install();
  await click('#connect');
  await click('#sim');
  await choose(9);
  await brew();
  const log = ()=>page.evaluate(()=>aidLog);
  assert.deepEqual(await log(),{requests:1,releases:0,tones:[740],vibrations:[80]});
  await click('#liveCues');
  assert.equal(await el('#awakeState').textContent(),'Active');
  await click('#cue-awake');
  assert.equal((await log()).releases,1);
  await click('#cue-awake');
  await click('#closeAids');
  const hide = hidden=>page.evaluate(value=>{
    Object.defineProperty(document,'hidden',{configurable:true,value});
    document.dispatchEvent(new Event('visibilitychange'));
  },hidden);
  await hide(true);
  assert.equal((await log()).releases,2);
  await hide(false);
  assert.equal((await log()).requests,3);
  await page.clock.fastForward(26000);
  await page.clock.fastForward(20000);
  await page.clock.fastForward(25000);
  await page.clock.fastForward(50000);
  await page.clock.fastForward(5000);
  await page.clock.fastForward(6000);
  await el('#done').waitFor();
  assert.deepEqual((await log()).tones,[740,440,740,440,440,660,880]);
  assert.deepEqual((await log()).vibrations,[80,150,80,150,150,[100,80,160]]);
  assert.equal((await log()).releases,3);
  await click('#done');
  await page.evaluate(()=>aidLog.delay=true);
  await brew();
  await stop();
  await page.evaluate(()=>finishRequest());
  await page.waitForFunction(()=>aidLog.releases===4);
  await click('#done');
  await page.evaluate(()=>aidLog.block=true);
  await brew();
  await click('#liveCues');
  assert.equal(await el('#awakeState').textContent(),'Blocked by device');
  await click('#closeAids');
  await stop();
  check();
  console.log('Optional cues, visibility, delayed wake lock, teardown and unavailable lock passed');
}

module.exports = aidTest;
module.exports.configure = configure;
