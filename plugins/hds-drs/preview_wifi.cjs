const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { WebSocketServer } = require(process.env.WS_MODULE_PATH || 'ws');

const mime = { '.js':'text/javascript', '.css':'text/css', '.svg':'image/svg+xml', '.html':'text/html' };
const base = '/apps/hds-drs/';

function previewWifi(data, intervalMs = 500, clock = () => performance.now()) {
  if (![100,200,500].includes(intervalMs)) throw Error('Unsupported WiFi sample interval.');
  const root = path.join(data,'apps/hds-drs');
  const files = new Map(fs.readdirSync(root).filter(name=>mime[path.extname(name)])
    .map(name=>[base+name,path.join(root,name)]));
  const state = { version:2, device_id:'Local_Simulator', boot_id:42, id:0, state:'idle', ready:true,
    default_doses_dg:{pour:160,espresso:180}, dose_update:{id:0,state:'idle'}, idle_recipe_switch:true,
    recipe_steps:2, recipe_plan:null, mode:'free', name:null, custom_recipe:null };
  const commands = [];
  let mode = 0, extract = false, started, shotId = 0, weight = 0, interval, plan, seq = 0, revision = 1;
  let shot = {id:0,phase:0}, start = 'idle', guide, profile;
  const now = () => Math.floor(clock()) + 500;
  const dose = () => extract && shot.dose_g || state.default_doses_dg[mode ? 'espresso' : 'pour']/10;

  function apply(config) {
    if (config.mode === 'default_dose') {
      if (config.method !== (mode ? 'espresso' : 'pour')) return;
      state.default_doses_dg[config.method] = config.dose_dg;
      state.dose_update = {id:++seq,state:'applied'};
    } else {
      plan = config.recipe;
      state.mode = config.mode;
      state.name = plan?.name || config.ghost?.name || null;
      state.recipe_plan = plan && {...plan,steps:plan.steps.map(s=>({...s,pace_s:s.pace_s ?? (s.target_dg ? s.seconds : 0)}))} || null;
      state.state = 'applied';
      state.id = ++seq;
    }
    revision++;
    return {id:seq};
  }

  const server = http.createServer((req,res)=>{
    const url = req.url.split('?')[0];
    const json = (obj,status=200) => res.writeHead(status,{'Content-Type':'application/json'}).end(JSON.stringify(obj));
    if (url === '/api/drs/brew-config') {
      if (req.method === 'GET') return json(state);
      if (req.method !== 'POST' || req.headers['x-hds-device-id'] !== state.device_id) return json({},403);
      if (!state.ready) return json({},409);
      let body = '';
      req.on('data',data=>{ if (body.length < 4097) body += data; });
      req.on('end',()=>{
        if (body.length > 4096) return json({},413);
        try {
          const config = JSON.parse(body);
          const receipt = apply(config);
          commands.push(config);
          json(receipt || {},receipt ? 202 : 400);
        } catch { json({},400); }
      });
      return;
    }
    if (url === '/') return res.writeHead(302,{Location:base}).end();
    const file = files.get(url === base ? base+'index.html' : url);
    if (!file || req.method !== 'GET') return res.writeHead(404).end();
    const zipped = fs.existsSync(file+'.gz') && /\bgzip\b/.test(req.headers['accept-encoding']);
    res.writeHead(200,{'Content-Type':mime[path.extname(file)]+'; charset=utf-8','Cache-Control':'no-store',
      ...(zipped ? {'Content-Encoding':'gzip'} : {})});
    res.end(fs.readFileSync(file+(zipped?'.gz':'')));
  });
  const ws = new WebSocketServer({server,path:'/snapshot',maxPayload:200});
  const running = () => shot.phase === 2;
  const elapsed = () => running() ? (now()-started)/1000 : shot.result?.timer_seconds || 0;
  const status = client => client.send(JSON.stringify({type:'status',status:'ok',ms:now(),interval_ms:intervalMs,
    drs_enabled:true,drs_mode:mode,drs_extraction:extract,drs_start:start,drs_guide:guide,drs_guide_revision:revision,
    drs_shot:shot,drs_dose:dose(),drs_weight:weight,drs_flow:0,timer_running:running(),timer_seconds:Math.floor(elapsed())}));

  function pourAt(time) {
    const rate = 5;
    const count = plan.steps.length;
    let grams = 0;
    for (const [i,s] of plan.steps.entries()) {
      const target = s.target_dg/10;
      const duration = s.seconds || (target-grams)/rate;
      if (time < duration) {
        weight = target ? Math.min(target,grams+time*rate) : grams;
        guide = {name:plan.name,phase:target?'pour':'wait',step:i+1,count,cue:s.cue || '',
          target_g:target || grams,remaining_ms:s.seconds ? Math.round((duration-time)*1000) : 0};
        return weight < target ? rate : 0;
      }
      if (target) grams = Math.min(target,grams+duration*rate);
      time -= duration;
    }
    weight = grams;
    guide = {name:plan.name,phase:'drawdown',step:0,count,target_g:plan.steps.at(-1).target_dg/10,remaining_ms:0};
    return 0;
  }

  function sample() {
    if (start === 'taring' && now()-started>350) {
      started = now();
      start = 'idle';
      const coffee = mode ? profile?.dose || dose() : plan?.dose_dg/10 || dose();
      const target = mode ? coffee * (profile?.ratio || 2) : null;
      shot = {id:++shotId,phase:2,mode,precision:1,dose_g:coffee,
        origin_ms:started,timer_start_ms:0,first_drop_ms:mode?0:null,result:null,
        target_g:target,target_min_g:mode?Math.max(0,target-2):null};
    }
    let flow = 0;
    if (running()) {
      if (!mode && plan) {
        flow = pourAt(elapsed());
      } else {
        flow = mode ? 1.15 : 5;
        weight = Math.round((weight+flow*intervalMs/1000)*100)/100;
      }
    }
    const ms = now();
    const frame = JSON.stringify({grams:weight,ms,drs:{enabled:1,mode,extract:+extract,start,weight,flow,dose:dose(),
      timer:Math.floor(elapsed()),trun:+running(),shot_id:shot.id,phase:shot.phase,sample_ms:running()?ms:null,
      guide,guide_revision:revision}});
    for (const client of ws.clients) if (client.readyState===1) client.send(frame);
  }

  const defaultInterval = intervalMs;
  ws.on('connection',client=>{
    if (!interval) interval = setInterval(sample,intervalMs);
    client.on('close',()=>{ if (!ws.clients.size) {clearInterval(interval);interval=null;intervalMs=defaultInterval;} });
    client.on('message',bytes=>{
      const cmd = bytes.toString();
      if (cmd === 'status') return status(client);
      commands.push(cmd);
      if (cmd === 'rate 10') {
        clearInterval(interval);
        intervalMs = 100;
        interval = setInterval(sample,intervalMs);
        return client.send(JSON.stringify({type:'rate',status:'ok',interval_ms:intervalMs,hz:10}));
      }
      if (cmd === 'drs timer stop') {
        if (running()) {
          const result = {weight_g:weight,timer_seconds:Math.floor(elapsed()),ratio:weight/shot.dose_g,
            average_flow_g_s:weight/Math.max(elapsed(),0.1),peak_flow_g_s:5};
          shot = {...shot,phase:3,result};
          if (guide) guide.phase = 'finished';
        }
        state.ready = true;
        start = 'idle';
      } else if (state.ready) {
        if (cmd === 'drs on' || cmd === 'drs off') extract = cmd === 'drs on';
        if (cmd === 'drs tare') weight = 0;
        const args = mode && /^drs brew start (\d{2,4}) (\d{2})$/.exec(cmd);
        const brew = cmd === 'drs brew start' || (args && args[1]>=10 && args[1]<=1000 &&
          args[1]%5===0 && args[2]>=10 && args[2]<=40);
        if (brew || ['drs pour','drs espresso','drs timer zero'].includes(cmd)) {
          shot = {id:0,phase:0};
          guide = null;
          if (cmd === 'drs espresso' || cmd === 'drs pour') mode = Number(cmd==='drs espresso');
          if (brew) {
            profile = args ? {dose:args[1]/10,ratio:args[2]/10} : null;
            weight = 0;
            extract = true;
            start = 'taring';
            state.ready = false;
            started = now();
          }
        }
      }
      sample();
    });
  });
  return {server,commands,state,drop:()=>{for(const client of ws.clients) client.terminate();},
    close:()=>{clearInterval(interval); ws.close();server.close();}};
}

module.exports = previewWifi;
if (require.main === module) previewWifi(process.argv[2]).server.listen(8307,'127.0.0.1');
