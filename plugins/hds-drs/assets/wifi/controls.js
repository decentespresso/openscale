function connections() {
  const title = connected ? 'WiFi · ' + deviceName : 'WiFi disconnected';
  modal('Scale connection', `<p>${esc(title)}</p>
    <div class="stack">${connected && !live ?
      `<button id="extract">${frame?.extract ? 'Exit extraction' : 'Enter extraction'}</button>
       ${frame?.extract && frame.mode ? '<button id="rearm">Reset for next shot</button>' : ''}` : ''}
      ${action('reconnect','rotate-ccw','Reconnect',true)}
      ${!connected && live ? action('leave','arrow-left','Leave live view',true) : ''}</div>`);
  click('reconnect', () => { $('dialog').close(); transport.connect(); });
  if ($('extract')) click('extract',async () => {
    await transport.send('extract',!frame.extract);
    $('dialog').close();
  });
  if ($('rearm')) click('rearm',async () => {
    await transport.send('rearm');
    $('dialog').close();
  });
  if ($('leave')) click('leave', () => { $('dialog').close(); leave(); });
}

function saveScaleSetting(key, amount) {
  if (!Number.isFinite(amount) || amount < 1 || amount > 100 || !Number.isInteger(amount*2))
    throw Error('Use 1 to 100 g in 0.5 g steps.');
  return transport.send(6,[Number(key === 'espresso'),amount*10]);
}

function settings() {
  const dose = (key, name) => `<form id="${key}Form">${number(key,name+' dose (g)',frame[key],1,100,0.5)}
    <button>Save</button></form>`;
  const options = [...smoothingLevels].map(([ms,name]) =>
    `<option value="${ms}" ${ms === smoothingMs ? 'selected' : ''}>${name} · ${ms ? ms+' ms' : 'Scale value'}</option>`).join('');
  const scale = connected && frame?.pour && frame.espresso ?
    dose('pour','Pour-over') + dose('espresso','Espresso') :
    action('connectScale','rotate-ccw','Scale connection',true);
  modal('Settings', `<div class="stack"><label>Dashboard flow smoothing<select id="smoothing">${options}</select></label>
    <small>Scale · WiFi</small>${scale}</div>`);
  $('smoothing').onchange = safe(event => {
    setSmoothing(Number(event.target.value));
    localStorage.setItem(smoothingKey,String(smoothingMs));
  });
  if ($('connectScale')) return click('connectScale',connections);
  for (const key of ['pour','espresso']) {
    $(key+'Form').onsubmit = safe(async event => {
      event.preventDefault();
      if (busy) return;
      if (key === 'pour' && drsScaleGuideMode() !== 'free') throw Error('Select a free pour-over on the scale first.');
      const button = event.currentTarget.querySelector('button');
      busy = button.disabled = true;
      try {
        await saveScaleSetting(key,+$(key).value);
        if (button.isConnected) $('error').textContent = 'Dose saved on scale.';
      } finally { busy = button.disabled = false; }
    });
  }
}

function updateWifiEspresso(p) {
  const dose = connected ? frame?.espresso : null;
  const different = p && dose && dose !== p.settings.espresso;
  $('goal').textContent = !connected ? 'Disconnected' : !dose ? 'Waiting for scale' :
    dose + ' g coffee' + (p ? ' · ' + p.target_g + ' g browser target' : '');
  $('review').hidden = !different;
  $('review').textContent = 'Review dose';
  $('review').disabled = busy;
  $('start').disabled = busy || !!different || !!(connected && p && !dose);
  $('doseSettings').disabled = $('lever').disabled = $('tare').disabled = busy;
}

function reviewWifiDose() {
  const p = leverProfiles[$('lever').value];
  if (!connected || !frame || !p || busy) return;
  const token = connection;
  modal('Save espresso dose?',`<p>Change the espresso dose from ${frame.espresso} g to ${p.settings.espresso} g on the scale?
    The ${p.target_g} g target applies to this dashboard only.</p>
    <div class="tools"><button id="cancelSave">Cancel</button>${action('saveProfile','settings-2','Save dose',true)}</div>`);
  click('cancelSave', () => $('dialog').close());
  click('saveProfile',async () => {
    if (busy || connection !== token || live) return;
    const save = $('saveProfile');
    busy = save.disabled = true;
    try {
      await saveScaleSetting('espresso',p.settings.espresso);
      if (save.isConnected && connection === token) $('dialog').close();
    } finally {
      busy = save.disabled = false;
      if ($('lever')) updateEspresso();
    }
  });
}
