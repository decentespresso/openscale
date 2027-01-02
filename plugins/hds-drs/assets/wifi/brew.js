const onScale = document.documentElement.hasAttribute('data-wifi');
const $ = id => document.getElementById(id);
const workspace = $('workspace');
const brewAids = makeBrewAids();
const icon = name => `<svg aria-hidden="true"><use href="icons.svg#${name}"/></svg>`;
const esc = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const action = (id, symbol, label, show = false) => `<button type="button" id="${id}" title="${label}" aria-label="${label}"
  class="${show ? 'primary' : ''}">${icon(symbol)}${show ? label : ''}</button>`;
const titleBar = (title, items = '') => `<div class="spread title"><h1>${title}</h1><div class="tools">${items}</div></div>`;
const number = (id, label, value, min, max, step = 0.1) => `<label>${label}
  <input type="number" ${id ? 'id="' + id + '"' : ''} value="${value}" required min="${min}" max="${max}" step="${step}"></label>`;
const clock = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
let transport, connected = false, deviceName = '', connection = 0, lastDevice, simulation = false, busy = false;
let mode = 'Recipes', live = false, frame, selected, reference, targets = drsDefaultTargets, noticeTimer;
let waterTarget = null;
try {
  const saved = JSON.parse(localStorage.getItem(drsTargetsKey));
  targets = drsSavedTargets(saved);
  if (drsRecipeInteger(saved.water_dg, 1, drsMaxTargetDg)) waterTarget = saved.water_dg / 10;
} catch {}

function notify(message) {
  if ($('dialog').open) {
    $('error').textContent = message;
    return;
  }
  clearTimeout(noticeTimer);
  $('notice').textContent = message;
  noticeTimer = setTimeout(() => $('notice').textContent = '', 5000);
}
function safe(fn) {
  return async event => {
    try { await fn(event); } catch (error) { notify(error.message || 'Operation failed.'); }
  };
}
function click(id, fn) { $(id).onclick = safe(fn); }
function modal(title, content) {
  $('modalTitle').textContent = title;
  $('modal').innerHTML = content;
  $('error').textContent = '';
  $('dialog').showModal();
}
click('close', () => $('dialog').close());

function askDelete(title, message, actionLabel) {
  const dialog = $('deleteDialog');
  if (dialog.open || live) return false;
  $('deleteTitle').textContent = title;
  $('deleteMessage').textContent = message;
  $('acceptDelete').querySelector('span').textContent = actionLabel;
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise(resolve => dialog.addEventListener('close', () => {
    resolve(dialog.returnValue === 'delete' && !live);
  }, { once: true }));
}

function linkState(name, online) {
  ++connection;
  connected = online;
  deviceName = name;
  if (!online) {
    brewAids.run(false);
    frame = null;
    $('instrument').classList.remove('pouring');
    selected = null;
    if (live && $('done').hidden) {
      interruptedKey = previousKey;
      $('instrument').classList.add('stale');
      $('liveState').textContent = 'Disconnected';
    }
  }
  $('connect').classList.toggle('online', online);
  $('connect').setAttribute('aria-label', online ? 'Connection: ' + name : 'Connect');
  $('connect').title = online ? name : 'Connect';
  $('connect').querySelector('span').textContent = online ? simulation ? 'Simulator' : 'Connected' : 'Connect';
  $('signal').textContent = name || 'Reconnect';
  $('stop').disabled = !online || $('stop').hasAttribute('aria-busy');
  if (!live) updateSetup();
  if (online) {
    $('notice').textContent = '';
    if ($('saved') && $('dialog').open) $('dialog').close();
  }
  if (!online && name && !live) notify(name);
}

click('connect', connections);
click('signal', connections);
click('stop', async () => {
  const stop = $('stop');
  stop.disabled = true;
  stop.setAttribute('aria-busy', 'true');
  try { await transport.send(4); }
  finally {
    stop.disabled = !connected;
    stop.removeAttribute('aria-busy');
  }
});
click('done', leave);

function setTheme(dark) {
  document.documentElement.dataset.dark = dark;
  $('theme').innerHTML = icon(dark ? 'sun' : 'moon');
  try { localStorage.setItem('drs-dark', dark); } catch {}
  if (live) drawGraph();
}
click('theme', () => setTheme(document.documentElement.dataset.dark !== 'true'));
try { setTheme(localStorage.getItem('drs-dark') !== 'false'); } catch { setTheme(true); }

function syncScaleSettings(initial = false) {
  const fields = $('scaleSettings');
  if (!fields) return;
  const ready = connected && !!(frame?.pour && frame.espresso);
  if (!initial && fields.disabled === !ready) return;
  fields.disabled = !ready;
  $('connectScale').hidden = ready;
  for (const input of fields.querySelectorAll('input[type=number]')) input.value = ready ? frame[input.id] : '';
  if (!onScale) {
    $('enabled').indeterminate = !ready;
    $('enabled').checked = ready && frame.enabled;
  }
}

function settings() {
  const options = smoothingLevels.map(ms =>
    `<option value="${ms}" ${ms === smoothingMs ? 'selected' : ''}>${ms ? ms/1000+' s' : 'Off'}${ms === 400 ? ' · Default' : ''}</option>`).join('');
  const dose = (key,name) => `<form id="${key}Form">${number(key,name+' dose (g)','',1,100,0.5)}<button>Save</button></form>`;
  modal('Settings', `<div class="stack">${action('cueSettings','bell','Sound &amp; brew cues',true)}
    <label>Dashboard flow smoothing<select id="smoothing">${options}</select></label>
    <small>Scale · ${onScale ? 'WiFi' : 'BLE'}</small>
    ${action('connectScale',onScale ? 'rotate-ccw' : 'bluetooth',onScale ? 'Scale connection' : 'Connect scale',true)}
    <fieldset id="scaleSettings" class="stack" disabled aria-label="Scale settings">
      ${dose('pour','Pour-over')}${dose('espresso','Espresso')}${onScale ? '' : espressoTargetForm()}</fieldset></div>`);
  syncScaleSettings(true);
  click('connectScale',connections);
  click('cueSettings', brewAids.open);
  $('smoothing').onchange = safe(event => {
    setSmoothing(Number(event.target.value));
    localStorage.setItem(smoothingKey,String(smoothingMs));
  });
  $('scaleSettings').onsubmit = safe(async event => {
    event.preventDefault();
    if (busy || !connected || event.currentTarget.disabled) return;
    const input = event.target.querySelector('input');
    const button = event.target.querySelector('button');
    busy = button.disabled = true;
    try {
      await saveScaleSetting(input.id,input.valueAsNumber);
      if (button.isConnected) $('error').textContent = simulation ? 'Saved on simulator.' : 'Saved on scale.';
    } finally { busy = button.disabled = false; }
  });
}

click('settings', settings);
click('liveCues', brewAids.open);

function startButtons(loadable = false) {
  const load = loadable ? action('send','upload','Load on scale') : '';
  return `<div class="actions">${load}<button id="tare">${icon('scale')}Tare</button>${action('start','play','Start brew',true)}</div>`;
}

function bindStart(recipe) {
  click('tare', () => connected ? transport.send(5) : connections());
  async function begin(start) {
    if (!connected) return connections();
    if (busy) return;
    if ($('targets') && !$('targets').reportValidity()) return;
    if ($('paceSeconds') && !$('paceSeconds').reportValidity()) return;
    if (start) brewAids.unlock();
    const token = connection;
    const picker = $('pourRecipe');
    const oled = $('oled');
    const button = $(start ? 'start' : 'send');
    const before = button.innerHTML;
    const espresso = mode === 'Espresso' || (mode === 'Ghost' && reference.shot.mode === 1);
    const config = recipe ? { version: 2, mode: 'recipe', recipe: drsRecipeForScale(recipe) } :
      mode === 'Ghost' && oled?.checked ? drsGhostPacket(reference.shot, reference.entry.name) : { version: 2, mode: 'free' };
    if (!config) throw new Error('OLED Ghost needs a complete pour-over trace.');
    busy = button.disabled = true;
    if (mode === 'Espresso') updateEspresso();
    if (picker) picker.disabled = true;
    if (oled) oled.disabled = true;
    if (start) button.textContent = 'Preparing…';
    try {
      if (!espresso) await transport.send(10, config);
      if (token !== connection || !button.isConnected || live) return;
      if (!start) return notify(simulation ? 'Loaded in simulator.' : 'Loaded on scale.');
      selected = { mode: recipe ? 'Recipes' : mode, recipe, reference: mode === 'Ghost' ? reference : null,
        profile: mode === 'Espresso' ? leverProfiles[$('lever').value] : null,
        paceSeconds: mode === 'Espresso' ? Number($('paceSeconds').value) : null };
      const settings = selected.profile?.settings;
      await transport.send(3, settings ? [1, settings.espresso * 10, settings.ratio * 10] : [Number(espresso)]);
    } catch (error) {
      selected = null;
      throw error;
    } finally {
      busy = button.disabled = false;
      if ($('lever')) updateEspresso();
      if (picker) picker.disabled = mode === 'Practice';
      if (oled) oled.disabled = false;
      button.innerHTML = before;
    }
  }
  click('start', () => begin(true));
  if ($('send')) click('send', () => begin(false));
}

function setup(profile) {
  if (mode === 'Espresso') return espressoSetup(profile);
  const ghost = mode === 'Ghost';
  workspace.innerHTML = titleBar(mode, ghost ? action('back','arrow-left','Back to history') :
    `<button id="practice" aria-pressed="false">${icon('waves')}Practice</button>
    <select id="pourRecipe" aria-label="Pour-over recipe"><option value="">Manual</option></select>`);
  showSetup();
  if (ghost) click('back', () => navigate('History'));
  else safe(bindPourPicker)();
}

function showSetup() {
  const practice = mode === 'Practice', free = mode === 'Pour-over';
  const oledAvailable = mode === 'Ghost' && !!drsGhostPacket(reference.shot, '');
  const t = targets[practice ? 'flow' : 'pour'];
  workspace.insertAdjacentHTML('beforeend', `<div class="setup"><div class="scaleDisplay">
    ${glass(mode === 'Ghost' && reference.shot.mode === 1, 'ready')}
    <small>Scale weight</small><h1 id="gross"></h1><h2 id="goal"></h2></div><div>
    ${free || practice ? `<form id="targets" class="fields">${practice ?
      number('goalValue','Flow (g/s)',t.target,2,20,1) + number('margin','Tolerance (g/s)',t.tolerance,1,10,1) :
      number('goalValue','Water ratio',t.ratio,0.1,50) + number('water','Water (g)',waterTarget ?? 1,0.1,1500) +
      number('margin','Tolerance (g)',t.below,0,100)}</form>` :
      `<h2>${esc(reference.entry.name || 'Reference')}</h2><p>${summary(reference.entry)}</p>
      ${oledAvailable ? '<label class="spread">OLED Ghost<input type="checkbox" id="oled" checked></label>' : ''}`}
    ${startButtons(oledAvailable)}</div></div>`);
  if ($('targets')) {
    $('targets').onsubmit = e => e.preventDefault();
    $('targets').oninput = safe(event => {
      let exact = waterTarget;
      if (free && event?.target === $('water')) {
        exact = +$('water').value;
        if (frame?.pour) $('goalValue').value = (exact / frame.pour).toFixed(1);
      } else if (free && event?.target === $('goalValue')) {
        exact = null;
        if (frame?.pour) $('water').value = (frame.pour * +$('goalValue').value).toFixed(1);
      }
      if (!$('targets').checkValidity()) return;
      const goal = +$('goalValue').value, margin = +$('margin').value;
      targets = drsCheckedTargets({ ...targets, ...(practice ? { flow: { enabled: true, target: goal, tolerance: margin } } :
        { pour: { enabled: true, ratio: goal, below: margin, above: margin } }) });
      waterTarget = exact;
      updateSetup();
      if (event) localStorage.setItem(drsTargetsKey, JSON.stringify({ ...targets,
        water_dg: exact === null ? undefined : Math.round(exact * 10) }));
    });
    $('targets').oninput();
  }
  bindStart();
  if ($('send')) $('oled').onchange = () => { $('send').hidden = !$('oled').checked; };
  updateSetup();
}

function updateSetup() {
  if ($('dialog').open) syncScaleSettings();
  const mass = connected && frame ? frame.weight.toFixed(1) + ' g' : '– g';
  if ($('scaleNow')) $('scaleNow').textContent = mass;
  if (!$('gross')) return;
  $('gross').textContent = mass;
  if ($('lever')) return updateEspresso();
  const dose = frame?.pour;
  const goal = waterTarget ?? drsWeightTarget(targets.pour, dose)?.target_g;
  if ($('water')) {
    $('water').disabled = !dose;
    if (dose && waterTarget === null && document.activeElement !== $('water')) $('water').value = (dose * targets.pour.ratio).toFixed(1);
    if (dose && waterTarget !== null && document.activeElement !== $('goalValue') && document.activeElement !== $('water'))
      $('goalValue').value = (waterTarget / dose).toFixed(1);
  }
  $('goal').textContent = mode === 'Practice' ? targets.flow.target + ' g/s' :
    !dose ? '' : dose + ' g coffee' + (goal && mode !== 'Ghost' ? ' / ' + goal.toFixed(1) + ' g target' : '');
}

const summary = e => `${e.mode ? 'Espresso' : 'Pour-over'} · ${e.weight.toFixed(1)} g · ${clock(e.duration)}${e.partial ? ' · Data gap' : ''}`;
const brewName = e => e.name || new Date(e.savedAt).toLocaleString('en-GB');
const formats = '<button id="csv">CSV</button><button id="json">JSON</button>';

const unsavedBrews = new Map();
function guardUnsaved(event) {
  event.preventDefault();
  event.returnValue = true;
}

function showRecovery() {
  const bar = $('recovery');
  const item = unsavedBrews.values().next().value;
  bar.hidden = !item || (live && $('done').hidden);
  if (live && !$('done').hidden) requestAnimationFrame(() => drawGraph());
  if (!item) window.removeEventListener('beforeunload', guardUnsaved);
  if (bar.hidden) return;
  const { name, traceId, shot } = item;
  if (live) $('foot').prepend(bar);
  else workspace.before(bar);
  $('unsavedBrew').textContent = name + ' · ' + shot.result.weight_g.toFixed(1) + ' g · In this tab only';
  $('retrySave').disabled = !!item.saving;
  $('discardBrew').hidden = live;
  $('discardBrew').disabled = !!item.saving;
  click('retrySave', () => saveBrew(item));
  click('rescueExport', () => download('brew.json', JSON.stringify(drsTraceJson(shot, item))));
  click('discardBrew', async () => {
    if (!await askDelete('Discard unsaved brew?', name + ' will be lost. This cannot be undone.', 'Discard')) return;
    unsavedBrews.delete(traceId);
    showRecovery();
  });
}

async function saveBrew(item) {
  const { shot, traceId, name } = item;
  const retry = unsavedBrews.has(traceId);
  item.saving = true;
  if (retry) showRecovery();
  try {
    await historyDb.save(shot, traceId, name, item.recipeId);
  } catch {
    item.saving = false;
    unsavedBrews.set(traceId, item);
    window.addEventListener('beforeunload', guardUnsaved);
    showRecovery();
    if (retry) notify('Still not saved. Export a copy before closing this tab.');
    return;
  }
  if (unsavedBrews.delete(traceId)) {
    showRecovery();
    notify('Brew saved.');
    if (!live && mode === 'History') await historyView();
  }
}

function bindExport(shot, entry, closeAfter = false) {
  const json = drsTraceJson(shot, entry);
  for (const ext of ['csv', 'json']) click(ext, () => {
    download('brew.' + ext, ext === 'csv' ? drsExportCsv(json) : JSON.stringify(json));
    if (closeAfter) $('dialog').close();
  });
}

async function deleteBrew(entry) {
  const message = brewName(entry) + '\n' + summary(entry) + '\n\nThis cannot be undone.';
  if (!await askDelete('Delete brew?', message, 'Delete brew')) return;
  await historyDb.remove(entry.key);
  $('dialog').close();
  await historyView();
}

async function deleteAllBrews(rows) {
  const count = rows.length + (rows.length === 1 ? ' brew' : ' brews');
  const message = 'This permanently removes ' + count + ' from this browser, including all recorded weights and flows. Recipes will be kept.';
  if (!rows.length || !await askDelete('Delete all brews?', message, 'Delete all')) return;
  const results = await Promise.allSettled(rows.map(entry => historyDb.remove(entry.key)));
  await historyView();
  if (results.some(result => result.status === 'rejected')) notify('Some brews could not be deleted. Please try again.');
}

async function historyView() {
  const rows = await historyDb.list();
  if (live || mode !== 'History') return;
  if (reference && !rows.some(entry => entry.key === reference.entry.key)) reference = null;
  const clear = `<button id="deleteAll" ${rows.length ? '' : 'disabled'}>${icon('trash-2')}Delete all</button>`;
  workspace.innerHTML = titleBar(mode, clear + action('load','upload','Import trace',true)) +
    (rows.length ? rows.map(e => `<div class="spread entry"><button data-open="${e.key}">
      <b>${esc(brewName(e))}</b><span>${summary(e)}</span></button>
      <div class="tools" role="group" aria-label="${esc(brewName(e))}">
      ${action('delete' + e.key,'trash-2','Delete brew')}${action('export' + e.key,'download','Export trace')}
      ${action('ghost' + e.key,'layers','Use Ghost')}</div></div>`).join('') : '<p>No recorded brews yet.</p>');
  click('deleteAll', () => deleteAllBrews(rows));
  click('load', () => importFile('.csv,.json', drsTraceFileLimit, async text => {
    const { shot, traceId, name } = readDrsTraceFile(text);
    await historyDb.save(shot, traceId, name);
    await historyView();
  }));
  for (const entry of rows) {
    const use = async () => {
      const shot = await historyDb.read(entry.key);
      if (live || mode !== 'History') return;
      $('dialog').close();
      if (!shot) return historyView();
      reference = { entry, shot };
      navigate('Ghost');
    };
    click('ghost' + entry.key, use);
    click('delete' + entry.key, () => deleteBrew(entry));
    click('export' + entry.key, async event => {
      const button = event.currentTarget;
      const shot = await historyDb.read(entry.key);
      if (live || !button.isConnected || $('dialog').open) return;
      if (!shot) return historyView();
      modal('Export trace', `<b>${esc(brewName(entry))}</b><p>${summary(entry)}</p>
        <div class="tools formats" role="group" aria-label="File format">${formats}</div>`);
      bindExport(shot, entry, true);
    });
    document.querySelector('[data-open="' + entry.key + '"]').onclick = safe(async () => {
      const shot = await historyDb.read(entry.key);
      if (live || mode !== 'History') return;
      if (!shot) return historyView();
      const packet = drsGhostPacket(shot, entry.name);
      modal('Brew details', `<p>${summary(entry)}</p><div class="chart"><canvas id="archive"></canvas></div>
        <form id="rename"><label>Name<input id="newName" maxlength="60" value="${esc(entry.name)}"></label><button>Save</button></form>
        <div class="tools">${action('delete','trash-2','Delete brew')}${formats}
        <button id="use">Use Ghost</button>${packet ? '<button id="derive">Create recipe</button>' : ''}</div>`);
      plot($('archive'), shot.samples, null, { recipe: shot.recipe, plan: shot.recipe && recipePlan(shot.recipe),
        targetG: shot.target_g });
      $('rename').onsubmit = safe(async event => {
        event.preventDefault();
        await historyDb.rename(entry.key, $('newName').value);
        $('dialog').close();
        await historyView();
      });
      click('delete', () => deleteBrew(entry));
      bindExport(shot, entry);
      click('use', use);
      if (packet) click('derive', () => {
        const recipe = drsRecipeFromGhost(packet.ghost, shot.dose_g);
        $('dialog').close();
        mode = 'Recipes';
        nav();
        editor(recipe);
      });
    });
  }
}

function nav() {
  const tab = mode === 'Ghost' ? 'History' : mode === 'Practice' ? 'Pour-over' : mode;
  for (const button of $('modes').children) button.setAttribute('aria-pressed', button.textContent === tab);
}
function navigate(next, {profile} = {}) {
  mode = next;
  nav();
  workspace.innerHTML = '';
  if (next === 'Recipes') return safe(library)();
  if (next === 'History') return safe(historyView)();
  setup(profile);
}
for (const [name, symbol] of Object.entries({ Recipes: 'book-open', Espresso: 'coffee', 'Pour-over': 'droplet', History: 'history' })) {
  const button = document.createElement('button');
  if (name === 'History') button.id = 'history';
  button.innerHTML = icon(symbol) + name;
  button.onclick = () => navigate(name);
  $('modes').append(button);
}
window.addEventListener('resize', () => drawGraph());
navigate(mode);
if (onScale) {
  transport = wifiTransport(receive, linkState);
  transport.connect();
}
