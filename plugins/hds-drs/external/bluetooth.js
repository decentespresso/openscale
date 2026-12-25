const serviceId = 0xfff0;
const channelId = '8b8dc7c0-6bf7-4bdf-9a2c-0ba9cb9a4a02';
const errors = ['', 'Enable SofronioDRS and select API: BLE on the scale.', 'Scale is busy. Check the menu, tare or brew.',
  'Invalid setting or transfer.', 'Session expired. Reconnect the scale.', 'The scale could not save this setting.'];
const bleSessions = new Map();

function bleSession(device) {
  const key = device.id || device;
  if (bleSessions.has(key)) return bleSessions.get(key);
  const totals = {receivedFrames:0, missingFrames:0, heartbeatMs:null, longestGapMs:null, reconnections:0, lastFailure:null};
  let since, lastAt, lastId, lastBoot, elapsed = 0, recovering = false;
  const gap = now => lastAt == null ? totals.longestGapMs : Math.max(totals.longestGapMs ?? 0, Math.round(now - lastAt));
  const session = {
    start() {
      since = performance.now();
      if (recovering) totals.reconnections++;
      recovering = false;
    },
    stop() {
      const now = performance.now();
      if (since != null) elapsed += now - since;
      totals.longestGapMs = gap(now);
      since = lastAt = null;
    },
    interrupt(reason, at) {
      totals.lastFailure = {reason, at};
      recovering = true;
    },
    frame(id, boot, now, data) {
      if (lastAt != null && boot === lastBoot) {
        const step = (id - lastId) & 255;
        if (!step || step > 127) return;
        totals.missingFrames += step - 1;
        totals.longestGapMs = gap(now);
      }
      totals.receivedFrames++;
      if (data.getUint8(59) & 16) {
        const notifyFailures = data.getUint8(52), bufferFailures = data.getUint8(53);
        if (totals.scale?.notifyFailures !== notifyFailures || totals.scale.bufferFailures !== bufferFailures) {
          totals.scale = {notifyFailures, bufferFailures};
        }
      } else if (totals.scale) delete totals.scale;
      lastId = id;
      lastBoot = boot;
      lastAt = now;
    },
    heartbeat(ms) { totals.heartbeatMs = Math.round(ms); },
    snapshot() {
      const now = performance.now();
      const connectedMs = Math.round(elapsed + (since == null ? 0 : now - since));
      return {...totals, connected:since != null, connectedMs, longestGapMs:gap(now)};
    }
  };
  bleSessions.set(key, session);
  return session;
}

function bleError(bleReason, message) {
  return Object.assign(new Error(message), {bleReason});
}

function checksum(data) {
  let crc = -1;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return ~crc >>> 0;
}

function blePreset(recipe) {
  const index = presets.findIndex(p => p.name === recipe.name);
  if (index < 0 || JSON.stringify(drsRecipeForScale(presets[index])) !== JSON.stringify(recipe)) return null;
  let fingerprint = 2166136261;
  const mix = word => { fingerprint = Math.imul(fingerprint ^ word, 16777619); };
  const text = s => {
    for (const char of s) mix(char.charCodeAt(0));
    mix(0);
  };
  text(recipe.name);
  mix(recipe.dose_dg);
  mix(recipe.steps.length);
  for (const step of recipe.steps) {
    mix(step.target_dg);
    mix(step.seconds);
    mix(drsRecipeStepPace(step));
    text(step.cue || '');
  }
  const packet = new DataView(new ArrayBuffer(5));
  packet.setUint8(0,index + 1);
  packet.setUint32(1,fingerprint,true);
  return new Uint8Array(packet.buffer);
}

function decodeFrame(d) {
  const byte = i => d.getUint8(i);
  const u32 = i => d.getUint32(i, true);
  const time = i => u32(i) === 0xffffffff ? null : u32(i);
  const dg = i => d.getUint16(i, true) / 10;
  const flags = byte(59);
  const dose = dg(38), weight = d.getInt32(32, true) / 100;
  const phase = byte(54), seconds = d.getUint16(46, true);
  if (!u32(0) || phase > 3 || (!phase !== !u32(8)) || byte(56) > 9 || byte(57) > byte(66) ||
      byte(66) > 16 || byte(55) > 4 || byte(58) > 5 || byte(60) < 10 || byte(60) > 40) return null;
  return {
    boot: u32(0), now: u32(4), id: u32(8), phase, origin_ms: u32(12), sample_ms: time(16),
    timer_start_ms: time(20), first_drop_ms: time(24), remaining: u32(28),
    weight, flow: d.getInt16(36, true) / 100, dose_g: dose, target: dg(40), next: dg(42),
    pace: d.getInt16(44, true) / 10, seconds, pour: dg(48), espresso: dg(50),
    start: byte(55), guide: byte(56), step: byte(57), choice: byte(58), count: byte(66),
    mode: flags & 1, trun: flags >> 2 & 1, enabled: !!(flags & 8),
    missed: !!(flags & 32), reached: !!(flags & 64), over: !!(flags & 128), ratio: byte(60) / 10,
    paceState: byte(61), result: phase !== 3 ? null : { weight_g: weight, timer_seconds: seconds,
      ratio: dose ? weight / dose : 0, peak_flow_g_s: d.getInt16(62, true) / 100, average_flow_g_s: d.getInt16(64, true) / 100 }
  };
}

function bluetooth(onFrame, onState) {
  let device, characteristic, heartbeat, retry, pending, lastFrame, attempt = 0, serial = 0, epoch = 0;
  let session, frameId, next = 0, writing = false;
  let fastTransfer = false, chunkSize = 15;
  const buffer = new Uint8Array(68);
  const maxRetries = 4;
  const missingPingAck = new Error('No heartbeat acknowledgement.');
  const tx = () => serial = serial % 255 + 1;

  function receive(event) {
    if (event.target !== characteristic) return;
    const d = event.target.value;
    const bytes = new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
    if (bytes.length === 7 && bytes[0] === 1 && bytes[1] === 128 && pending &&
        bytes[2] === pending.id && d.getUint16(3, true) === pending.seq && bytes[6] === pending.op) {
      const status = bytes[5];
      pending.ack(status === 4 ? bleError('Session expired', errors[4]) :
        status ? new Error(errors[status] || 'Command rejected.') : null);
    }
    let data;
    if (bytes.length === 70 && bytes[0] === 130) {
      frameId = bytes[1];
      next = 0;
      data = new DataView(d.buffer, d.byteOffset + 2, 68);
    } else {
      if (bytes.length !== 20 || bytes[0] !== 129) return;
      if (!bytes[2]) {
        frameId = bytes[1];
        next = 0;
      }
      if (frameId !== bytes[1] || bytes[2] !== next || next >= 4) return;
      buffer.set(bytes.subarray(3), 17 * next++);
      if (next !== 4) return;
      data = new DataView(buffer.buffer);
    }
    const frame = decodeFrame(data);
    if (frame) {
      fastTransfer = data.getUint8(67) === 0x81;
      chunkSize = fastTransfer && bytes[0] === 130 ? 65 : 15;
      lastFrame = performance.now();
      session.frame(frameId, frame.boot, lastFrame, data);
      onFrame(frame);
    }
  }

  function packet(op, payload = [], id = tx(), seq = 0) {
    if (pending || !characteristic) throw new Error('Scale unavailable.');
    const data = Uint8Array.of(1, op, id, seq & 255, seq >> 8, ...payload);
    return new Promise((resolve, reject) => {
      let written = false, confirmed = false, sentAt;
      const timeout = setTimeout(() => {
        if (op === 2 && !written) return finish(bleError('Bluetooth write failed', 'GATT write timed out.'));
        finish(op === 2 ? missingPingAck : new Error('No acknowledgement. Check the scale before retrying.'));
      }, 2500);
      function finish(error) {
        if (pending?.finish !== finish) return;
        clearTimeout(timeout);
        pending = null;
        if (error) reject(error);
        else resolve();
      }
      const channel = characteristic;
      pending = { id, seq, op, finish, ack(error) {
        if (sentAt != null && !confirmed && !error) session.heartbeat(performance.now() - sentAt);
        confirmed = true;
        if (error || written) finish(error);
      }};
      const write = channel.writeValueWithResponse || channel.writeValue;
      Promise.resolve().then(() => {
        if (pending?.finish !== finish || characteristic !== channel) throw new Error('Disconnected.');
        if (op === 2) sentAt = performance.now();
        return write.call(channel, data);
      }).then(() => {
        written = true;
        if (confirmed) finish();
      }, error => finish(bleError('Bluetooth write failed', error?.message || 'GATT write failed.')));
    });
  }

  function checkHeartbeat(token) {
    const done = packet(2).catch(error => {
      if (error !== missingPingAck || token !== epoch || !device.gatt.connected ||
          performance.now() - lastFrame > 1000) throw error;
      const verification = packet(2);
      pending.done = done;
      return verification;
    });
    pending.done = done;
    done.catch(error => {
      if (epoch !== token) return;
      if (!device.gatt.connected) return disconnected();
      lost(error.bleReason || 'Heartbeat verification failed', error);
    });
  }

  async function send(op, data = []) {
    if (writing || !heartbeat) throw new Error('Scale unavailable.');
    const token = epoch;
    writing = true;
    try {
      if (pending) await pending.done;
      if (token !== epoch) throw new Error('Disconnected.');
      if (op !== 10) return await packet(op, data);
      const preset = fastTransfer && data.mode === 'recipe' && blePreset(data.recipe);
      if (preset) return await packet(14, preset);
      const bytes = new TextEncoder().encode(JSON.stringify(data));
      if (bytes.length > 4096) throw new Error('Transfer exceeds 4096 bytes.');
      const head = new DataView(new ArrayBuffer(6));
      head.setUint16(0, bytes.length, true);
      head.setUint32(2, checksum(bytes), true);
      const id = tx();
      await packet(10, new Uint8Array(head.buffer), id);
      let seq = 1;
      const size = chunkSize;
      for (let i = 0; i < bytes.length; i += size) {
        if (token !== epoch) throw new Error('Transfer interrupted.');
        await packet(11, bytes.subarray(i, i + size), id, seq++);
      }
      if (token !== epoch) throw new Error('Transfer interrupted.');
      await packet(12, [], id, seq);
    } finally {
      writing = false;
    }
  }

  function clear() {
    ++epoch;
    session?.stop();
    clearTimeout(retry);
    clearInterval(heartbeat);
    heartbeat = null;
    fastTransfer = false;
    chunkSize = 15;
    next = 0;
    pending?.finish(new Error('Connection lost. Command not repeated.'));
    characteristic?.removeEventListener('characteristicvaluechanged', receive);
    characteristic = null;
    device?.removeEventListener('gattserverdisconnected', disconnected);
    if (device?.gatt.connected) device.gatt.disconnect();
  }

  function disconnected() {
    lost('Bluetooth connection lost');
  }

  function lost(reason, error) {
    const at = new Date();
    session.interrupt(reason, at);
    console.warn('[SofronioDRS BLE] ' + reason, {
      at: at.toISOString(), lastFrameAgeMs: Math.round(performance.now() - lastFrame),
      operation: pending?.op, detail: error?.message
    });
    reconnect();
  }

  function reconnect() {
    clear();
    if (++attempt > maxRetries) return onState('Disconnected', false);
    onState('Reconnecting…', false);
    retry = setTimeout(() => open(true), 1000 * attempt);
  }

  async function open(again = false) {
    const token = ++epoch;
    try {
      const gatt = await device.gatt.connect();
      const service = await gatt.getPrimaryService(serviceId);
      const c = await service.getCharacteristic(channelId).catch(() => {
        throw new Error('This HDS firmware has no DRS Bluetooth API.');
      });
      const capabilities = await c.readValue();
      const firmware = new TextDecoder().decode(new Uint8Array(capabilities.buffer, capabilities.byteOffset + 2,
        capabilities.byteLength - 2)).split('\0')[0];
      const version = /^(\d+)\.(\d+)\.(\d+)(?:-|$)/.exec(firmware);
      if (capabilities.getUint8(0) !== 1 || !version ||
          +version[1] < 3 || (+version[1] === 3 && (+version[2] < 1 || (+version[2] === 1 && +version[3] < 18)))) {
        throw new Error('Unsupported DRS firmware or API.');
      }
      if (!capabilities.getUint8(1)) throw new Error(errors[1]);
      if (token !== epoch) return;
      session = bleSession(device);
      characteristic = c;
      c.addEventListener('characteristicvaluechanged', receive);
      await c.startNotifications();
      if (token !== epoch) return;
      await packet(1);
      if (token !== epoch) return;
      session.start();
      device.addEventListener('gattserverdisconnected', disconnected);
      attempt = 0;
      lastFrame = performance.now();
      heartbeat = setInterval(() => {
        if (performance.now() - lastFrame > 4000) return lost('Telemetry timeout');
        if (!pending && !writing) checkHeartbeat(token);
      }, 1500);
      onState(device.name + ' · ' + firmware, true);
    } catch (error) {
      if (epoch !== token) return;
      if (again) {
        console.warn('[SofronioDRS BLE] Reconnect failed', {attempt, detail:error.message});
        return reconnect();
      }
      clear();
      throw error;
    }
  }

  return {
    async connect(saved) {
      if (!isSecureContext) throw new Error('Bluetooth needs HTTPS or localhost.');
      if (!navigator.bluetooth) throw new Error('Use Chrome, Edge or Safari with Beacio enabled.');
      clear();
      const token = epoch;
      device = saved || await navigator.bluetooth.requestDevice({ filters: [{ services: [serviceId] }] });
      if (token === epoch) await open();
    },
    get diagnostics() { return session?.snapshot(); },
    get reconnecting() { return attempt > 0 && attempt <= maxRetries; },
    close() {
      clear();
      if (attempt) {
        attempt = 0;
        onState('', false);
      }
    },
    send
  };
}

function bleLinkState(name, online) {
  const reconnecting = transport.reconnecting;
  linkState(reconnecting ? '' : name, online);
  const button = $('connect');
  $('signal').title = 'Connection details';
  button.querySelector('use').setAttribute('href', 'icons.svg#' + (reconnecting ? 'rotate-ccw' : 'bluetooth'));
  if (reconnecting) {
    button.title = 'Reconnecting · Connection details';
    button.setAttribute('aria-label', button.title);
    button.querySelector('span').textContent = name;
    $('signal').textContent = name;
  }
  if (!online && $('dialog').open && $('disconnect')) connections();
  if (!online && !reconnecting && $('saved')) $('modalTitle').textContent = 'Connect';
}

async function connect(sim, saved) {
  transport?.close();
  simulation = sim;
  const client = sim ? simulator(receive, linkState, () => mode === 'Practice' ? targets.flow.target : 4,
    sample => recorder.weight(sample, sample.now), () => selected) : bluetooth(receive, bleLinkState);
  transport = client;
  frame = null;
  if (sim) recorder = makeDrsRecorder();
  await client.connect(saved);
  $('dialog').close();
}

function showDiagnostics() {
  const panel = $('bleDiagnostics');
  if (!panel) return;
  panel.style.margin = '0';
  const client = transport;
  const row = (id, label) => `<div class="spread"><span>${label}</span><b id="${id}"></b></div>`;
  panel.innerHTML = `<summary><b>Diagnostics</b></summary><div class="stack">
    <div>${row('connectedMs','Connected time')}${row('reconnections','Reconnections')}</div>
    <div>${row('receivedFrames','Received frames')}${row('missingFrames','Missing frames')}</div>
    <div>${row('heartbeatMs','Heartbeat latency')}${row('longestGapMs','Longest gap')}</div>
    <div id="scaleDiagnostics" hidden title="Notification and buffer failures since the scale last restarted">
      ${row('notifyFailures','Failed notifications')}${row('bufferFailures','Buffer failures')}
    </div>
    <button id="exportDiagnostics" type="button">${icon('download')}Export JSON</button></div>`;
  let timer;
  function update() {
    clearTimeout(timer);
    if (!panel.open || !panel.isConnected || !$('dialog').open || client !== transport) return;
    const data = client.diagnostics;
    const seconds = Math.floor(data.connectedMs / 1000);
    $('connectedMs').textContent = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
      .map(value => String(value).padStart(2,'0')).join(':');
    for (const id of ['receivedFrames','missingFrames','reconnections']) $(id).textContent = data[id].toLocaleString();
    for (const id of ['heartbeatMs','longestGapMs']) $(id).textContent = data[id] == null ? '–' : data[id] + ' ms';
    $('scaleDiagnostics').hidden = !data.scale;
    if (data.scale) {
      for (const id of ['notifyFailures','bufferFailures']) $(id).textContent = data.scale[id] === 255 ? '255+' : data.scale[id];
    }
    if (data.connected) timer = setTimeout(update, 500);
  }
  panel.ontoggle = update;
  click('exportDiagnostics', () => download('ble-diagnostics.json',
    JSON.stringify({version:1, exportedAt:new Date(), ...client.diagnostics}, null, 2)));
}

async function connections() {
  const diagnostics = transport?.diagnostics;
  const failure = diagnostics?.lastFailure;
  const details = (failure ? `<div id="lastFailure"><small>Last interruption · ${esc(failure.at.toLocaleTimeString())}</small>
    <br><b>${esc(failure.reason)}</b></div>` : '') + (diagnostics ? '<details class="sources" id="bleDiagnostics"></details>' : '');
  if (connected) {
    modal('Connection', `<div class="stack"><b>${esc(deviceName)}</b>${details}
      ${action('disconnect','unplug','Disconnect',true)}</div>`);
    showDiagnostics();
    click('disconnect', () => {
      transport.close();
      linkState('', false);
      $('dialog').close();
    });
    return;
  }
  modal(transport?.reconnecting ? 'Reconnecting' : 'Connect', `<div class="stack">${details}
    ${action('pair','bluetooth','Choose scale',true)}
    <div id="saved"></div>${live ? action('leave','arrow-left','Leave live view',true) : action('sim','monitor-play','Simulator',true)}</div>`);
  showDiagnostics();
  if (live) click('leave', () => {
    transport?.close();
    $('dialog').close();
    leave();
  });
  click('pair', () => connect(false));
  if (!live) click('sim', () => connect(true));
  const saved = $('saved');
  const devices = await navigator.bluetooth?.getDevices?.().catch(() => []) || [];
  for (const device of devices) {
    const button = document.createElement('button');
    button.textContent = 'Reconnect · ' + (device.name || 'HDS');
    button.onclick = safe(() => connect(false, device));
    saved.append(button);
  }
}
function saveScaleSetting(key, amount, enabled) {
  const value = Math.round(amount * 10);
  return key === 'target' ? transport.send(7, [Number(enabled), value]) :
    transport.send(6, [Number(key === 'espresso'), value & 255, value >> 8]);
}

function settings() {
  const online = connected && frame;
  const options = [...smoothingLevels].map(([ms, name]) =>
    `<option value="${ms}" ${ms === smoothingMs ? 'selected' : ''}>${name} · ${ms ? ms + ' ms' : 'Scale value'}</option>`).join('');
  const dose = (key, name) => `<form id="${key}Form">${number(key, name + ' dose (g)', frame[key], 1, 100, 0.5)}
    <button>Save</button></form>`;
  const scale = online ? `${dose('pour','Pour-over')}${dose('espresso','Espresso')}
    <form id="targetForm">${number('ratio','Espresso ratio', frame.ratio, 1, 4)}
    <label>Target<input type="checkbox" id="enabled" ${frame.enabled ? 'checked' : ''}></label><button>Save</button></form>` :
    action('connectScale','bluetooth','Connect scale',true);
  modal('Settings', `<div class="stack"><label>Dashboard flow smoothing<select id="smoothing">${options}</select></label>
    <small>Scale</small>${scale}</div>`);
  $('smoothing').onchange = safe(event => {
    setSmoothing(Number(event.target.value));
    localStorage.setItem(smoothingKey, String(smoothingMs));
  });
  if (!online) {
    click('connectScale', connections);
    return;
  }
  for (const key of ['pour','espresso','target']) {
    $(key + 'Form').onsubmit = safe(async event => {
      event.preventDefault();
      await saveScaleSetting(key, +$(key === 'target' ? 'ratio' : key).value, $('enabled').checked);
      $('error').textContent = 'Saved on ' + (simulation ? 'simulator.' : 'scale.');
    });
  }
}
