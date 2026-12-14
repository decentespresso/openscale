function espressoSetup(profile) {
  const group = brand => `<optgroup label="${brand}">${leverProfiles.map((p, i) =>
    p.prep.brewer.startsWith(brand) ? `<option value="${i}">${esc(p.name)}</option>` : '').join('')}</optgroup>`;
  const selector = `<select id="lever" aria-label="Espresso profile">
    <option value="">Manual</option>${group('Cafelat Robot')}${group('Flair')}</select>`;
  const back = profile ? action('back', 'arrow-left', 'Back to recipes') : '';
  workspace.innerHTML = titleBar('Espresso', back + selector) + `<div class="setup espresso">
    <div id="technique"></div>
    <div class="espressoControls">
      <div class="espressoSummary">
        <div><small>Scale weight</small><h1 id="gross"></h1>
          <small>Current settings</small><div id="goal"></div>
          <div class="actions">${action('doseSettings','settings-2','Espresso settings')}
            <button id="review">Review &amp; save profile</button></div>
        </div>
        <div id="readyCup" class="scaleDisplay"></div>
      </div>
      <label class="spread pace">Pace from first drop (s)
        <input id="paceSeconds" type="number" min="1" max="600" step="0.5" placeholder="Off"></label>
      ${startButtons()}</div></div>`;
  if (profile) {
    $('lever').value = String(leverProfiles.indexOf(profile));
    click('back', () => navigate('Recipes'));
  }
  click('doseSettings', settings);
  click('review', onScale ? reviewWifiDose : reviewProfile);
  $('lever').onchange = previewProfile;
  bindStart();
  previewProfile();
}

function previewProfile() {
  const p = leverProfiles[$('lever').value];
  $('paceSeconds').value = p?.pace_s ?? '';
  $('technique').innerHTML = p ? `
    ${recipeArt(p,true)}
    <div class="facts"><span>Dose ${p.settings.espresso} g</span><span>1:${p.settings.ratio}</span><span>Yield ${p.target_g} g</span></div>
    <h2>${esc(p.prep.brewer)}</h2><strong>${esc(p.prep.grind)}</strong>
    <p>${esc(p.notes)}</p>${sources(p)}` : '';
  $('readyCup').innerHTML = p ? '' : glass(true, 'ready');
  if (p && !onScale) bindPhotos([p]);
  $('doseSettings').innerHTML = icon('settings-2') + (p ? '' : 'Espresso settings');
  $('doseSettings').classList.toggle('primary', !p);
  updateSetup();
}

function matchesProfile(p) {
  return connected && frame && frame.espresso === p.settings.espresso &&
    frame.enabled === p.settings.enabled && frame.ratio === p.settings.ratio;
}

function scaleReport() {
  if (!connected) return 'Disconnected';
  if (!frame) return 'Waiting for scale';
  const target = frame.enabled ? (frame.espresso * frame.ratio).toFixed(1) + ' g target' : 'Target off';
  return frame.espresso + ' g coffee · 1:' + frame.ratio + ' · ' + target;
}

function updateEspresso() {
  const p = leverProfiles[$('lever').value];
  if (onScale) return updateWifiEspresso(p);
  const pending = p && !matchesProfile(p);
  $('goal').textContent = scaleReport();
  if ($('reported')) $('reported').textContent = scaleReport();
  $('review').hidden = !pending;
  $('review').disabled = busy || (connected && !frame);
  $('start').disabled = busy || !!(connected && pending);
  $('paceSeconds').disabled = busy || !!(connected && frame && !frame.enabled && !p);
  $('doseSettings').disabled = $('lever').disabled = $('tare').disabled = busy;
}

function reviewProfile() {
  if (!connected || !frame) return connections();
  const profile = leverProfiles[$('lever').value];
  if (!profile || busy || matchesProfile(profile)) return;
  const { espresso, ratio, enabled } = profile.settings;
  const token = connection;
  const device = simulation ? 'simulator' : 'scale';
  modal('Save ' + profile.name + '?', `<small>Current ${device} settings</small>
    <p id="reported">${esc(scaleReport())}</p>
    <p>Save ${espresso} g coffee and 1:${ratio} on the ${device}, with a ${profile.target_g} g target enabled?</p>
    <div class="tools"><button id="cancelSave">Cancel</button>
    ${action('saveProfile','settings-2','Save to ' + device,true)}</div>`);
  click('cancelSave', () => $('dialog').close());
  click('saveProfile', async () => {
    const save = $('saveProfile');
    const active = () => connected && connection === token && save.isConnected && $('dialog').open && !live;
    if (busy || !active()) return;
    busy = save.disabled = true;
    updateEspresso();
    try {
      await saveScaleSetting('espresso', espresso);
      if (!active()) return;
      await saveScaleSetting('target', ratio, enabled);
      if (active()) {
        $('dialog').close();
        notify('Saved on ' + device + '.');
      }
    } catch (error) {
      if (save.isConnected) notify(error.message + ' Check the reported settings before retrying.');
    } finally {
      busy = false;
      if (save.isConnected) save.disabled = connection !== token;
      if ($('lever')) updateEspresso();
    }
  });
}
