const elements = {
  connection: document.getElementById('connection'),
  weight: document.getElementById('weight'),
  timer: document.getElementById('timer'),
  flow: document.getElementById('flow'),
  ratio: document.getElementById('ratio'),
  dose: document.getElementById('dose'),
  extraction: document.getElementById('extraction'),
  modePour: document.getElementById('mode-pour'),
  modeEspresso: document.getElementById('mode-espresso'),
  timerStart: document.getElementById('timer-start'),
  shotStatus: document.getElementById('shot-status'),
  shotResult: document.getElementById('shot-result'),
  exportCsv: document.getElementById('export-csv'),
  exportJson: document.getElementById('export-json'),
};
const controls = document.querySelectorAll('[data-command]');
const recorder = makeDrsRecorder();

const state = {
  enabled: false,
  weight: 0,
  timer: 0,
  timerRunning: false,
  extraction: false,
  mode: 0,
  flow: 0,
  ratio: 0,
  dose: 0,
};

let socket = null;
let retryTimer = null;
let chartShot;

function formatMinutes(seconds, minDigits = 2) {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${String(minutes).padStart(minDigits, '0')}:${String(rest).padStart(2, '0')}`;
}

function formatHeldTimer(seconds) {
  return seconds < 60 ? `${seconds}s` : formatMinutes(seconds, 1);
}

function showShot() {
  const shot = recorder.visible();
  if (chartShot !== shot) {
    chartShot = shot;
    window.renderDrsCharts(shot);
  }
  const result = shot?.result;
  const canExport = Boolean(result && shot.samples.length);
  elements.exportCsv.disabled = !canExport;
  elements.exportJson.disabled = !canExport;
  const status = !shot ? 'No recorded shot' : result ?
    (canExport ? (shot.partial ? 'Partial recording' : 'Shot complete') : 'No curve recorded') :
    (shot.phase === DrsPhase.waiting ? 'Waiting for first drop' :
      shot.phase === DrsPhase.finished ? 'Waiting for result' :
        shot.partial ? 'Recording partial shot' : 'Recording');
  if (elements.shotStatus.textContent !== status) elements.shotStatus.textContent = status;
  const detail = result ? `${result.weight_g.toFixed(shot.precision)} g | ${formatHeldTimer(result.timer_seconds)} | ` +
    `1:${result.ratio.toFixed(shot.precision)} | Avg ${result.average_flow_g_s.toFixed(2)} g/s | ` +
    `Peak ${result.peak_flow_g_s.toFixed(2)} g/s` : '';
  if (elements.shotResult.textContent !== detail) elements.shotResult.textContent = detail;
  elements.shotResult.hidden = !result;
}

function render() {
  elements.weight.innerHTML = `${state.weight.toFixed(1)}<span class="unit">g</span>`;
  elements.timer.textContent = state.mode === 1 ? `${state.timer}s` : formatMinutes(state.timer);
  elements.flow.textContent = `${state.flow.toFixed(1)} g/s`;
  elements.ratio.textContent = `1:${state.ratio.toFixed(1)}`;
  elements.dose.textContent = `${state.dose.toFixed(1)} g`;
  elements.extraction.textContent = !state.enabled ? 'DRS unavailable'
    : state.extraction ? 'Extraction on' : 'Extraction off';
  elements.modePour.classList.toggle('active', state.mode === 0);
  elements.modeEspresso.classList.toggle('active', state.mode === 1);
  elements.timerStart.classList.toggle('active', state.timerRunning);
  controls.forEach(button => {
    button.disabled = !state.enabled || (!state.extraction && button.dataset.command.startsWith('drs timer '));
  });
  showShot();
}

function setConnection(connected) {
  elements.connection.textContent = connected ? 'online' : 'offline';
  elements.connection.classList.toggle('online', connected);
  elements.connection.classList.toggle('offline', !connected);
}

function applyStatus(message) {
  state.enabled = message.drs_enabled === true;
  const weight = state.enabled ? message.drs_weight : message.grams;
  if (Number.isFinite(weight)) state.weight = weight;
  if (Number.isFinite(message.timer_seconds)) state.timer = message.timer_seconds;
  if (typeof message.timer_running === 'boolean') state.timerRunning = message.timer_running;
  if (typeof message.drs_extraction === 'boolean') state.extraction = message.drs_extraction;
  if (typeof message.drs_mode === 'number') state.mode = message.drs_mode;
  if (Number.isFinite(message.drs_flow)) state.flow = message.drs_flow;
  if (Number.isFinite(message.drs_ratio)) state.ratio = message.drs_ratio;
  if (Number.isFinite(message.drs_dose)) state.dose = message.drs_dose;
  if (state.enabled) {
    recorder.status(message.drs_shot, message.interval_ms);
  } else {
    recorder.disable();
  }
}

function applyWeight(message) {
  if (!Number.isFinite(message.grams)) return;
  state.weight = message.grams;
  const drs = message.drs;
  state.enabled = drs?.enabled === 1;
  if (!state.enabled) {
    recorder.disable();
    return;
  }
  if (Number.isFinite(drs.weight)) state.weight = drs.weight;
  state.extraction = drs.extract === 1;
  state.mode = drs.mode;
  if (Number.isFinite(drs.flow)) state.flow = drs.flow;
  if (Number.isFinite(drs.ratio)) state.ratio = drs.ratio;
  if (Number.isFinite(drs.dose)) state.dose = drs.dose;
  if (Number.isFinite(drs.timer)) state.timer = drs.timer;
  state.timerRunning = drs.trun === 1;
  if (recorder.weight(drs, message.ms) && socket?.readyState === WebSocket.OPEN) socket.send('status');
}

function handleMessage(event) {
  let message;
  try {
    message = JSON.parse(event.data);
  } catch (error) {
    return;
  }
  if (!message || typeof message !== 'object') return;
  if (message.type === 'status') {
    applyStatus(message);
  } else {
    applyWeight(message);
  }
  render();
}

function connect() {
  const connection = new WebSocket(`${location.protocol === 'https:' ? 'wss://' : 'ws://'}${location.host}/snapshot`);
  socket = connection;
  connection.addEventListener('open', () => {
    if (socket !== connection) return;
    setConnection(true);
    connection.send('status');
  });
  connection.addEventListener('message', event => {
    if (socket === connection) handleMessage(event);
  });
  connection.addEventListener('close', () => {
    if (socket !== connection) return;
    setConnection(false);
    state.enabled = false;
    recorder.disconnect();
    render();
    scheduleReconnect();
  });
  connection.addEventListener('error', () => connection.close());
}

function scheduleReconnect() {
  if (retryTimer) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    connect();
  }, 2000);
}

function downloadShot(format) {
  const shot = recorder.visible();
  if (!shot?.result || !shot.samples.length) return;
  const data = drsExportData(shot);
  const csv = format === 'csv';
  const body = csv ? drsExportCsv(data) : JSON.stringify(data, null, 2);
  const file = new Blob([body], { type: csv ? 'text/csv;charset=utf-8' : 'application/json' });
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = `drs-shot-${shot.id}.${format}`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

controls.forEach(button => {
  button.addEventListener('click', () => {
    if (!button.disabled && socket?.readyState === WebSocket.OPEN) socket.send(button.dataset.command);
  });
});
elements.exportCsv.addEventListener('click', () => downloadShot('csv'));
elements.exportJson.addEventListener('click', () => downloadShot('json'));

render();
connect();
