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
          <small id="goalLabel"></small><div id="goal"></div>
          <div class="actions">${action('doseSettings','settings-2','Espresso settings',true)}</div>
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
  $('lever').onchange = previewProfile;
  bindStart();
  previewProfile();
}

function previewProfile() {
  const p = leverProfiles[$('lever').value];
  recipeFavorite(p);
  $('paceSeconds').value = p?.pace_s ?? '';
  $('technique').innerHTML = p ? `
    ${recipeArt(p,true)}
    <div class="facts"><span>Dose ${p.settings.espresso} g</span><span>1:${p.settings.ratio}</span><span>Yield ${p.target_g} g</span></div>
    <h2>${esc(p.prep.brewer)}</h2><strong>${esc(p.prep.grind)}</strong>
    <p>${esc(p.notes)}</p>${sources(p)}` : '';
  $('readyCup').innerHTML = p ? '' : glass(true, 'ready');
  if (p && !onScale) bindPhotos([p]);
  $('doseSettings').hidden = !!p;
  $('goalLabel').textContent = p ? 'This brew' : 'Manual settings';
  updateSetup();
}

function scaleReport() {
  if (!connected) return 'Disconnected';
  if (!frame?.espresso) return 'Waiting for scale';
  if (onScale) return frame.espresso + ' g coffee';
  const target = frame.enabled ? (frame.espresso * frame.ratio).toFixed(1) + ' g target' : 'Target off';
  return frame.espresso + ' g coffee · 1:' + frame.ratio + ' · ' + target;
}

function updateEspresso() {
  const p = leverProfiles[$('lever').value];
  $('goal').textContent = p ?
    p.settings.espresso + ' g coffee · 1:' + p.settings.ratio + ' · ' + p.target_g + ' g target' : scaleReport();
  $('start').disabled = busy;
  $('paceSeconds').disabled = busy || !!(!onScale && connected && frame && !frame.enabled && !p);
  $('doseSettings').disabled = $('lever').disabled = $('tare').disabled = busy;
}
