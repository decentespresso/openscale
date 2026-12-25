const assert = require('node:assert/strict');

function installAids() {
  const log = window.aidLog = {requests:0, releases:0, tones:[], vibrations:[]};
  window.paceLog = [];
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
    createBuffer(channels,length,rate) {
      const data = new Float32Array(length);
      return {getChannelData:()=>data,rate};
    }
    createBufferSource() {
      return {
        connect(node){this.output=node;},
        start(){
          const data = this.buffer.getChannelData(0);
          const cycles = start=>{
            const at = Math.round(start*this.buffer.rate);
            return data.slice(at,at+this.buffer.rate/10).filter((v,i,a)=>i && v>0 && a[i-1]<=0).length;
          };
          this.event = {notes:[cycles(.06),cycles(.31)],volume:this.output.gain.value};
          paceLog.push(this.event);
        },
        stop(){this.event.stopped=true;}
      };
    }
    createOscillator() {
      return {frequency:{},connect(){},start(){log.tones.push(this.frequency.value);},stop(){}};
    }
    createGain() {
      return {gain:{setValueAtTime(){},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){}};
    }
  };
}

async function checkPace(page) {
  const result = await page.evaluate(()=>{
    const now = performance.now;
    let ms = 0;
    performance.now = ()=>ms;
    const alerts = [];
    function sample(time,flow) {
      ms = time;
      const count = paceLog.length;
      brewAids.pace(10,flow);
      if (paceLog.length !== count) alerts.push(time);
    }
    try {
      brewAids.run(true);
      sample(0,8);
      sample(500,8);
      sample(799,8);
      sample(800,8);
      for (let t=1300;t<=3300;t+=500) sample(t,8);
      sample(3400,9);
      sample(3900,9);
      sample(4400,9);
      sample(4900,11);
      sample(5400,11);
      sample(5900,11);
      sample(6000,12);
      sample(7000,12);
      sample(7400,12);
      sample(7800,12);
      brewAids.pace(0,12);
      brewAids.run(false);
      sample(7900,8);
      sample(8400,8);
      sample(8900,8);
      return {alerts,played:paceLog};
    } finally { performance.now = now; }
  });
  assert.deepEqual(result.alerts,[800,3300,7800]);
  assert.deepEqual(result.played.map(p=>p.notes),[[50,79],[50,79],[79,50]]);
  assert(result.played.every(p=>p.stopped && p.volume===1));
  assert.deepEqual(await page.evaluate(()=>{
    const frame = {phase:2,guide:4,trun:1,sample_ms:2000,target:50,remaining:43000,flow:3};
    const step = {seconds:45,pace_s:10,target_dg:500};
    const rate = (changes,plan=step)=>pourRate({...frame,step:1,...changes},{steps:[plan]});
    return [rate({}),rate({remaining:35000}),rate({reached:true}),rate({guide:5}),rate({mode:1}),
      rate({flow:0}),rate({sample_ms:null}),rate({target:150}),rate({},{...step,pace_s:0}),
      rate({remaining:35001,weight:12}),pourRate({...frame,step:3,target:110,remaining:100},
        {steps:[step,{seconds:20,target_dg:0},{seconds:15,target_dg:1100}]})];
  }),[5,0,0,0,0,5,5,0,0,5,4]);
  const views = await page.evaluate(()=>{
    const recipe = defaults.find(r=>r.name==='Hoffmann 1-Cup');
    const now = performance.now;
    let ms = 0;
    performance.now = ()=>ms;
    const baseline = paceLog.length;
    const read = (weight,flow,sample=true)=>{
      ms += 500;
      const f = {phase:2,guide:4,step:1,trun:1,target:50,remaining:10000-ms,flow,sample_ms:sample ? ms : null};
      showGuide(f,recipe,recipe.steps[0],weight,flow,false);
      const track = $('paceTrack');
      return [!track.hidden,!track.firstElementChild.hidden,$('paceStatus').textContent,$('paceGoal').textContent];
    };
    try {
      brewAids.run(true);
      const first = read(2.5,5);
      const dip = read(2.3,0);
      const paused = [read(2.3,0),read(2.2,-.1),read(2.2,0)];
      const missing = read(2.2,0,false);
      const resumed = read(4.5,5);
      const reached = read(50,0);
      return {first,dip,paused,missing,resumed,reached,tones:paceLog.slice(baseline).map(p=>p.notes)};
    } finally {
      brewAids.run(false);
      performance.now = now;
    }
  });
  assert.deepEqual(views.first,[true,true,'On pace','Target 5.0 g/s']);
  assert.deepEqual(views.dip,[true,true,'Too slow','Target 5.0 g/s']);
  for (const view of views.paused) assert.deepEqual(view.slice(0,3),[true,true,'Too slow']);
  assert.deepEqual(views.missing.slice(0,3),[true,false,'No data']);
  assert.deepEqual(views.resumed,[true,true,'On pace','Target 5.0 g/s']);
  assert.equal(views.reached[0],false);
  assert.deepEqual(views.tones,[[50,79]]);
  const rates = await page.evaluate(()=>{
    const step = {seconds:10,target_dg:600};
    const measure = (points,remaining)=>{
      const f = {guide:4,phase:2,trun:1,now:3000,sample_ms:3000,target:60,remaining,flow:0};
      return [guidedFlow(f,step,points),pourRate({...f,step:1,weight:points.at(-1).weight_g},{steps:[step]})];
    };
    const pulses = (interval,gap=false)=>{
      return Array.from({length:3000/interval+1},(_,i)=>{
        const t = i*interval;
        const mass = Math.floor(t/1000)*6 + Math.min(6,(t%1000)*.012);
        return {timestamp:t,timer_elapsed_ms:t,weight_g:mass,segment:gap && t===3000 ? 1 : 0};
      });
    };
    const uneven = [[800,4],[1200,8],[1700,8.2],[2070,12.2],[2550,11.9],[3000,17]]
      .map(([timestamp,weight_g])=>({timestamp,timer_elapsed_ms:timestamp,weight_g,segment:0}));
    const bumps = [100,200,500].flatMap(interval=>[0,interval,2000].map(age=>{
      const points = pulses(interval).map(p=>({...p,weight_g:p.timestamp*.006}));
      points.at(-1-age/interval).weight_g += 10;
      return measure(points,7000)[0].toFixed(1);
    }));
    return [measure(pulses(100),7000),measure(pulses(500),7000),measure(pulses(500),9500),
      measure(pulses(100,true),7000),measure(uneven,7000)[0].toFixed(1),bumps];
  });
  assert.deepEqual(rates,[[6,6],[6,6],[0,6],[0,6],'4.8',Array(9).fill('6.0')]);
}

async function checkGuidePreview(page) {
  const result = await page.evaluate(()=>{
    const recipe = defaults.find(r=>r.name==='Big Boy Litre');
    selected = {mode:'Recipes',recipe};
    const tare = {id:0,boot:1,now:100,phase:0,mode:0,start:1,guide:2,step:0,weight:250,flow:0,remaining:0,status:true};
    receive(tare);
    const read = f=>{
      renderFrame(Object.freeze(f));
      const positions = ['#guidance','.readings','#graph','#sequence'].map(selector=>{
        const {x,y,width,height} = document.querySelector(selector).getBoundingClientRect();
        return [x,y,width,height];
      });
      return {positions, guided:$('instrument').classList.contains('guided'),
        labels:['cue','detail','countdown','next','nextTime','timer','delta'].map(id=>$(id).textContent),
        progress:Number($('progress').firstChild.style.getPropertyValue('--portion')),
        pace:!$('paceTrack').hidden};
    };
    const waiting = {...tare,start:2,guide:9,step:1,weight:.9,target:160,status:true};
    const before = [read(tare),read(waiting),read({...waiting,now:9000,status:false})];
    const sounds = [aidLog.tones.length,aidLog.vibrations.length,paceLog.length];
    const after = read({...waiting,phase:2,start:0,guide:4,remaining:24000,weight:4,flow:4,
      trun:1,now:10000,origin_ms:9000,timer_start_ms:0,sample_ms:10000,status:false});
    return {before,sounds,after};
  });
  assert.deepEqual(result.sounds,[0,0,0]);
  for (const [i,view] of result.before.entries()) {
    assert(view.guided && !view.pace);
    assert.equal(view.progress,0);
    assert.deepEqual(view.labels,['Pour to 160 g','Wide spiral','0:25','Let bloom','0:35','0:00.0',i?'159.1':'160.0']);
    assert.deepEqual(view.positions,result.after.positions);
  }
  assert(result.after.pace && result.after.progress>0);
  assert.equal(result.after.labels[2],'0:24');
  assert.equal(result.after.labels[5],'0:01.0');
}

async function configure({page,el,click,shot}) {
  await page.addInitScript(installAids);
  await page.reload();
  await el('#picker').waitFor();
  const wifi = await page.evaluate(()=>onScale);
  if (wifi) await el('#connect.online').waitFor();
  await page.getByRole('button',{name:'Espresso',exact:true}).click();
  await click('#doseSettings');
  assert(await el('#cueSettings').isVisible());
  assert.match(await el('#cueSettings').textContent(),/Sound/);
  await click('#close');
  await page.getByRole('button',{name:'Recipes',exact:true}).click();
  await click('#settings');
  assert(await el('#smoothing').isEnabled());
  assert.equal(await el('#connectScale').isVisible(),!wifi);
  assert.equal(await el('#targetForm').count(),wifi ? 0 : 1);
  if (!wifi) {
    for (const control of await el('#scaleSettings input,#scaleSettings button').all()) {
      assert(await control.isVisible() && await control.isDisabled());
    }
    assert.equal(await el('#espresso').inputValue(),'');
    assert(await el('#enabled').evaluate(box=>box.indeterminate));
  }
  await click('#cueSettings');
  assert(await el('#tryCue').isDisabled());
  assert(await el('#cue-awake').isChecked());
  assert(!await el('#cue-pace').isChecked());
  assert(await el('#paceOptions').isHidden());
  await click('#cue-sound');
  await click('#tryCue');
  assert.deepEqual(await page.evaluate(()=>aidLog),{requests:0,releases:0,tones:[740],vibrations:[]});
  await click('#cue-vibration');
  await click('#tryCue');
  assert.deepEqual(await page.evaluate(()=>aidLog.vibrations),[80]);
  await click('#cue-sound');
  await click('#cue-vibration');
  await click('#cue-pace');
  assert(await el('#tryCue').isDisabled());
  assert.equal(await el('#cue-tolerance').inputValue(),'10');
  await checkPace(page);
  await el('#cue-volume').press('ArrowLeft');
  await el('#cue-tolerance').press('ArrowRight');
  await click('#trySlow');
  await click('#tryFast');
  assert.deepEqual(await page.evaluate(()=>paceLog.slice(-2).map(p=>[p.notes,p.volume])),[[[50,79],.99],[[79,50],.99]]);
  assert.deepEqual(await page.evaluate(()=>[aidLog.tones,aidLog.vibrations]),[[740,740],[80]]);
  await click('#cue-pace');
  assert(await page.evaluate(()=>paceLog.at(-1).stopped));
  await click('#cue-pace');
  await click('#cue-sound');
  await click('#cue-vibration');
  await shot('brew-cues');
  await page.reload();
  await el('#picker').waitFor();
  if (wifi) await el('#connect.online').waitFor();
  await checkGuidePreview(page);
  await page.reload();
  await el('#picker').waitFor();
  if (await page.evaluate(()=>onScale)) await el('#connect.online').waitFor();
  assert.deepEqual(await page.evaluate(()=>[brewAids.tolerance,$('liveCues').classList.contains('enabled')]),[.11,true]);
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
  assert(await el('#cue-pace').isChecked());
  assert.equal(await el('#cue-volume').inputValue(),'99');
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
  for (const second of [26,46,48,71,121,126,132]) {
    const elapsed = await page.evaluate(()=>Math.floor(performance.now()-frame.origin_ms));
    await page.clock.fastForward(second*1000-elapsed);
    if (second === 46) assert.equal(await el('#cue').textContent(),'Close the valve');
  }
  await el('#done').waitFor();
  assert.deepEqual(await page.evaluate(()=>paceLog),[]);
  assert.deepEqual((await log()).tones,[740,440,440,740,440,440,660,880]);
  assert.deepEqual((await log()).vibrations,[80,150,150,80,150,150,[100,80,160]]);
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
