const startStates = ['idle','taring','awaiting_water','awaiting_drop','tare_failed'];
const guideStates = ['', 'setup','taring','ready','pour','wait','drawdown','finished','tare_failed','awaiting_water'];

function wifiRecipe(f) {
  const plan = drsDevice?.recipe_plan;
  if (f.mode || !plan || plan.name !== f.recipeName || drsGuideStatusStale()) return;
  const steps = drsReadRecipePlanSteps(plan);
  if (!steps || steps.length !== f.count) return;
  const recipe = { name:plan.name, dose_dg:plan.dose_dg, timing:drsRecipeTiming(steps), steps };
  return defaults.find(r => !isEspresso(r) && r.name === plan.name && r.dose_dg === plan.dose_dg &&
    r.steps.length === steps.length && steps.every((s,i) => s.seconds === r.steps[i].seconds &&
    s.target_dg === r.steps[i].target_dg && drsRecipeStepPace(s) === drsRecipeStepPace(r.steps[i]))) || recipe;
}

function wifiReading(message, timing, interval) {
  if (!drsUint32(message?.ms)) return;
  const status = message.type === 'status';
  const d = status ? {
    enabled:Number(message.drs_enabled), mode:message.drs_mode, weight:message.drs_weight,
    dose:message.drs_dose, flow:message.drs_flow, timer:message.timer_seconds,
    trun:Number(message.timer_running), extract:Number(message.drs_extraction),
    start:message.drs_start, guide:message.drs_guide, guide_revision:message.drs_guide_revision,
    shot_id:message.drs_shot?.id, phase:message.drs_shot?.phase
  } : message.drs;
  if (!d || d.enabled !== 1 || ![0,1].includes(d.mode) || !startStates.includes(d.start) ||
      !readDrsPosition(d.shot_id,d.phase) || ![d.weight,d.flow,d.dose].every(Number.isFinite) ||
      ![0,1].includes(d.trun) || ![0,1].includes(d.extract)) return;
  const metadata = status ? readDrsShot(message.drs_shot) : null;
  if (status && !metadata) return;
  const shot = metadata || (timing?.id === d.shot_id && timing.phase === d.phase ? timing : null);
  const g = d.guide;
  const guide = Math.max(0, guideStates.indexOf(g?.phase));
  const grams = value => Number.isFinite(value) && value >= 0 ? value : null;
  const doses = drsReadDefaultDoses(drsDevice);
  return {
    status, metadata, interval, boot:drsCurrentBoot(), now:message.ms,
    id:d.shot_id, phase:d.phase, start:startStates.indexOf(d.start), mode:d.mode, extract:d.extract,
    trun:d.trun, weight:shot?.result?.weight_g ?? d.weight, flow:d.flow, dose_g:shot?.dose_g ?? d.dose,
    origin_ms:shot?.origin_ms, timer_start_ms:shot?.timer_start_ms ?? null,
    first_drop_ms:shot?.first_drop_ms ?? null, sample_ms:drsUint32(d.sample_ms) ? d.sample_ms : null,
    seconds:shot?.result?.timer_seconds ?? d.timer ?? 0, result:shot?.result,
    target:d.mode ? grams(shot?.target_g) : grams(g?.target_g),
    pour:doses ? doses.pour/10 : null, espresso:doses ? doses.espresso/10 : null,
    guide, revision:d.guide_revision, recipeName:g?.name,
    step:drsRecipeInteger(g?.step,1,16) ? g.step : 0, count:drsRecipeInteger(g?.count,1,16) ? g.count : 0,
    cue:typeof g?.cue === 'string' ? g.cue.slice(0,48) : '', remaining:grams(g?.remaining_ms),
    next:grams(g?.next_g), pace:grams(g?.pace_g) ?? -1, missed:g?.missed_any === true,
    reached:g?.reached === true, over:g?.overshot === true
  };
}

function wifiTransport(receive, link) {
  let socket, retry, watchdog, interval, timing, latest, pending, operation, boot, expected;
  const running = f => f.trun || f.phase === 1 || f.phase === 2 || (f.start > 0 && f.start < 4);

  function check(client) {
    if (!client || client !== socket || client.readyState !== WebSocket.OPEN || !connected ||
        !boot || drsCurrentBoot() !== boot) throw Error('Scale connection changed. Check the scale.');
  }

  function requestStatus() {
    if (socket?.readyState === WebSocket.OPEN) socket.send('status');
  }

  function reset() {
    clearTimeout(watchdog);
    clearTimeout(retry);
    const old = socket;
    socket = null;
    old?.close();
    pending?.fail('Disconnected. Check the scale.');
    drsProbeOnClose();
    recorder.disconnect();
    interval = 500;
    timing = latest = boot = expected = operation = null;
  }

  function disconnected(reason) {
    reset();
    link(reason,false);
    retry = setTimeout(connect,2500);
  }

  function confirm(command, test, error) {
    return new Promise((resolve,reject) => {
      const finish = message => {
        clearTimeout(timeout);
        pending = null;
        if (message) reject(Error(message));
        else resolve();
      };
      const timeout = setTimeout(() => finish(error),3500);
      pending = { test, fail:finish, done:() => finish() };
      try { socket.send(command); } catch { finish(error); }
    });
  }

  function handle(event) {
    let packet;
    try { packet = JSON.parse(event.data); } catch { return; }
    if (!packet || typeof packet !== 'object') return;
    if (packet.type === 'status' && packet.drs_enabled !== true) return disconnected('WiFi DRS unavailable');
    if (packet.type === 'rate' && packet.status === 'ok') return requestStatus();
    if (packet.type === 'status' && [100,200,500].includes(packet.interval_ms)) interval = packet.interval_ms;
    const f = wifiReading(packet,timing,interval);
    if (!f) return;
    if (f.status) timing = f.metadata;
    latest = f;
    drsObserveGuideRevision(f.revision);
    if (!drsCurrentBoot()) return;
    if (boot && boot !== drsCurrentBoot()) return disconnected('Scale restarted');
    clearTimeout(watchdog);
    watchdog = setTimeout(() => disconnected('No scale data'),7500);
    if (!boot) {
      boot = drsCurrentBoot();
      if (interval !== 100) socket.send('rate 10');
      link(location.host,true);
    }
    if (!f.extract) drsObserveDefaultDose(f.mode,f.status ? packet.drs_dose : packet.drs.dose);
    if (pending) {
      if (['busy','disabled','invalid'].includes(packet.status)) pending.fail('Command rejected: ' + packet.status);
      else if (pending.test(f)) pending.done();
    }
    receive(f);
  }

  function connect() {
    reset();
    link('',false);
    const client = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/snapshot');
    socket = client;
    watchdog = setTimeout(() => disconnected('Connection timed out'),7500);
    client.onopen = async () => {
      if (socket !== client) return;
      requestStatus();
      await drsProbeOnConnect();
      if (client !== socket) return;
      if (!drsCurrentBoot() && drsRecipeDeviceIssue().includes('does not support'))
        return disconnected('Scale guidance unavailable');
      requestStatus();
    };
    client.onmessage = event => { if (client === socket) handle(event); };
    client.onclose = () => { if (client === socket) disconnected('WiFi disconnected'); };
    client.onerror = () => client.close();
  }

  async function switchTo(client,method) {
    check(client);
    if (running(latest)) throw Error('A brew is already active.');
    if (method !== latest.mode) {
      await confirm(method ? 'drs espresso' : 'drs pour',f=>f.mode === method,'Method change not confirmed.');
      check(client);
    }
    if (running(latest) || latest.mode !== method) throw Error('Scale mode changed.');
  }

  async function send(op,data) {
    const client = socket;
    check(client);
    if (operation && op !== 4) throw Error('A scale command is pending.');
    if (op === 4 && pending && running(latest)) pending.fail('Start cancelled.');
    if (pending) throw Error('A scale command is pending.');
    const token = {};
    operation = token;
    try {
      if (op === 5) return client.send('drs tare');
      if (op === 'extract') {
        if (running(latest)) throw Error('Finish the current brew first.');
        return await confirm(data ? 'drs on' : 'drs off',f=>!!f.extract === data,'Extraction change not confirmed.');
      }
      if (op === 'rearm' && latest.mode && latest.extract && !running(latest)) return client.send('drs timer zero');
      if (op === 4) return await confirm('drs timer stop',f=>!running(f),'Stop not confirmed. Check the scale.');
      if (op === 10) {
        expected = null;
        await switchTo(client,0);
        await drsTransfer(data);
        check(client);
        expected = {id:drsDevice.id,mode:data.mode};
        return;
      }
      if (op === 6) {
        await switchTo(client,data[0]);
        await drsTransfer({version:2,mode:'default_dose',method:data[0] ? 'espresso' : 'pour',dose_dg:data[1]});
        check(client);
        requestStatus();
        return;
      }
      if (op !== 3) throw Error('Unavailable on WiFi.');
      const method = data[0];
      await switchTo(client,method);
      const state = await drsRefreshDevice();
      check(client);
      if (!state?.ready || state.state === 'pending' || method !== latest.mode || running(latest))
        throw Error('The scale is busy. Check the scale.');
      if (!method && (expected?.id !== state.id || expected.mode !== state.mode))
        throw Error('Guidance changed. Check the scale before starting.');
      expected = null;
      const command = data.length === 3 ? 'drs brew start ' + data[1] + ' ' + data[2] : 'drs brew start';
      await confirm(command,f=>f.mode === method && (running(f) || (f.start === 4 && !f.status)),
        'Start not confirmed. Check the scale.');
    } finally {
      if (operation === token) operation = null;
    }
  }

  return { connect, send, requestStatus, close:reset };
}
