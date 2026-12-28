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
      sample(399,8);
      sample(400,8);
      for (let t=900;t<=2900;t+=500) sample(t,8);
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
  assert.deepEqual(result.alerts,[400,2900,7400]);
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

async function checkTargetCue(page) {
  const views = await page.evaluate(()=>{
    const recipe = defaults.find(r=>r.name==='Hoffmann 1-Cup');
    current = {mode:'Recipes',recipe,plan:recipePlan(recipe)};
    connected = true;
    shot = drsCapture({id:42},false);
    const base = {id:42,mode:0,phase:2,guide:4,step:1,target:50,trun:1,origin_ms:0,timer_start_ms:0,flow:5};
    mountGauge(base);
    showInstrument(true);
    brewAids.unlock();
    let tones = aidLog.tones.length, pulses = aidLog.vibrations.length;
    const read = (ms,weight,changes={})=>{
      renderFrame({...base,weight,now:ms,sample_ms:ms,remaining:60000-ms,...changes});
      return [$('paceStatus').textContent,aidLog.tones.slice(tones),aidLog.vibrations.slice(pulses)];
    };
    read(5000,25,{remaining:5000});
    const overshot = read(8200,50.2,{remaining:1800,over:true});
    const swirl = read(10000,50.2,{step:2,guide:5,target:0,remaining:35000});
    tones = aidLog.tones.length;
    pulses = aidLog.vibrations.length;
    Object.assign(base,{step:3,target:100,flow:6.7});
    const before = read(57000,99.9);
    const reached = read(57100,100);
    const dip = read(57200,99.9);
    const repeat = read(57300,100.2,{over:true,status:true});
    const wait = read(60000,100.2,{step:4,guide:5,target:0,remaining:10000});
    const pour = read(70000,100.2,{step:5,target:150,remaining:10000});
    const flagged = read(78000,149.9,{step:5,target:150,remaining:2000,reached:true});
    return {overshot,swirl,before,reached,dip,repeat,wait,pour,flagged};
  });
  assert.deepEqual(views.overshot,['Reached',[740,440],[80,150]]);
  assert.deepEqual(views.swirl.slice(1),[[740,440,440],[80,150,150]]);
  assert.deepEqual(views.before.slice(1),[[740],[80]]);
  assert.deepEqual(views.reached,['Reached',[740,440],[80,150]]);
  assert.deepEqual(views.dip,views.reached);
  assert.deepEqual(views.repeat,views.reached);
  assert.deepEqual(views.wait.slice(1),views.reached.slice(1));
  assert.deepEqual(views.pour.slice(1),[[740,440,740],[80,150,80]]);
  assert.deepEqual(views.flagged,['Reached',[740,440,740,440],[80,150,80,150]]);
}

async function checkRecipeFlow(page) {
  const views = await page.evaluate(()=>{
    const recipe = defaults.find(r=>r.name==='Chemex 3-Cup');
    current = {mode:'Recipes',recipe,plan:recipePlan(recipe)};
    practice = null;
    shot = drsCapture({id:42},false);
    const f = {id:42,mode:0,phase:2,guide:4,step:1,target:100,trun:1,origin_ms:0,timer_start_ms:0,interval:100};
    mountGauge(f);
    showInstrument(true);
    return [400,1600].map(tau=>{
      setSmoothing(tau);
      shot.samples = [];
      for (let ms=0;ms<=1500;ms+=100) {
        const weight = ms/150, flow = ms<1200 ? 6.67 : 9.5;
        shot.samples = [...shot.samples,{timestamp:ms,timer_elapsed_ms:ms,weight_g:weight,flow_g_s:flow,segment:0}];
        renderFrame({...f,now:ms,sample_ms:ms,remaining:15000-ms,weight,flow});
      }
      const blue = displaySeries(shot.samples).at(-1).flow_g_s;
      return [blue.toFixed(1),$('flow').textContent,$('paceStatus').textContent];
    });
  });
  assert.deepEqual(views,[['8.5','8.5','Too fast'],['7.3','7.3','On pace']]);
  await page.evaluate(()=>setSmoothing(400));
}

async function checkPracticePace(page) {
  const result = await page.evaluate(()=>{
    const now = performance.now;
    let ms = 0, grams = 0;
    performance.now = ()=>ms;
    try {
      connected = true;
      targets = {...targets,flow:{enabled:true,target:10,tolerance:2}};
      current = {mode:'Practice'};
      practice = makeDrsFlowPractice(targets.flow);
      shot = drsCapture({id:42},false);
      plottedId = shot.id;
      const base = {id:42,mode:0,phase:2,step:0,trun:1,origin_ms:0,timer_start_ms:0,interval:100};
      mountGauge(base);
      showInstrument(true);
      brewAids.unlock();
      const read = ()=>[$('paceStatus').textContent,$('flow').textContent,paceLog.length];
      const pour = (seconds,rate)=>{
        for (let i=0;i<seconds*10;i++) {
          ms += 100;
          grams += rate/10;
          const sample = {timestamp:ms,timer_elapsed_ms:ms,weight_g:grams,flow_g_s:rate,segment:0};
          shot.samples = [...shot.samples,sample];
          renderFrame({...base,now:ms,sample_ms:ms,weight:grams,flow:rate});
          const blue = displaySeries(shot.samples).at(-1).flow_g_s;
          if ($('flow').textContent!==blue.toFixed(1)) throw Error('Meter and chart disagree');
          const expected = blue<8 ? 'slow' : blue>12 ? 'fast' : 'right';
          if ($('livePace').dataset.pace!==expected) throw Error('Pace and chart disagree');
        }
        return read();
      };
      for (ms=0;ms<=1500;ms+=100)
        renderFrame({...base,now:ms,id:0,phase:0,trun:0,start:2,flow:0,weight:0});
      const waiting = [!$('reference').hidden,$('reference').textContent,paceLog.length,current.graph.plan];
      ms = 0;
      const steady = pour(4,10);
      const wide = pour(4,11.5);
      const stopped = pour(2,0);
      const inBand = pour(4,10);
      const fast = pour(2,15);
      const missing = {...base,now:ms+500,weight:grams,sample_ms:null,flow:0};
      renderFrame(missing);
      const gap = read();
      const trace = displaySeries(shot.samples).map(p=>p.flow_g_s);
      shot = {...shot,samples:shot.samples.map(p=>({...p}))};
      renderFrame({...missing,phase:3,trun:0,seconds:16,result:{average_flow_g_s:9.75,peak_flow_g_s:15}});
      return {waiting,steady,wide,stopped,inBand,fast,gap,notes:paceLog.map(p=>p.notes),
        same:displaySeries(shot.samples).every((p,i)=>p.flow_g_s===trace[i]),
        raw:shot.samples.at(-1).flow_g_s,hidden:$('livePace').hidden};
    } finally { performance.now = now; }
  });
  assert.deepEqual(result.waiting,[true,'Ideal',0,{durationMs:30000,weight:[[0,0],[30000,300]],flow:[[0,10],[30000,10]]}]);
  assert.deepEqual(result.steady,['On pace','10.0',0]);
  assert.deepEqual(result.wide,['On pace','11.5',0]);
  assert.deepEqual(result.stopped,['Too slow','0.1',1]);
  assert.deepEqual(result.inBand,['On pace','10.0',1]);
  assert.deepEqual(result.fast,['Too fast','15.0',2]);
  assert.equal(result.gap[0],'No data');
  assert.deepEqual(result.notes,[[50,79],[79,50]]);
  assert(result.same && result.hidden && result.raw===15);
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
  await checkRecipeFlow(page);
  await checkTargetCue(page);
  await checkPracticePace(page);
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
