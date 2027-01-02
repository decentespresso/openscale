const historyDb = makeDrsHistory();
const presets = drsRecipePresets.map(validateDrsRecipe);
const photos = ['hoffmann.webp', 'kasuya.webp', 'howell.webp'];
const collection = new Map([...brewCollection.pour_over, ...brewerGuides].map(entry =>
  [readDrsRecipeFile(JSON.stringify(entry.document)), entry]));
const presetSetup = {group:'Hario V60', categories:['cone']};
const pourGuides = new Map([...presets.map(r => [r, presetSetup]), ...collection]);
const brewerSetups = new Map([...pourGuides].map(([r, entry]) => [r.prep.brewer, entry]));
const leverProfiles = brewCollection.espresso;
const isEspresso = r => leverProfiles.includes(r);
const pourRecipes = [...pourGuides.keys()];
const scaleGuides = [...presets, null, null, ...['Kurasu Wave','Switch Hybrid','Chemex 3-Cup']
  .map(name => pourRecipes.find(recipe => recipe.name === name))];
const defaults = [...pourRecipes, ...leverProfiles];
const recipeKey = r => defaults.includes(batchBase(r)) ? batchBase(r) : 'saved:' + r.name;

function sources(entry, adjusted = false) {
  const link = (url, label) => `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`;
  const guides = entry.sources || [entry.source];
  const guideLinks = guides.map((url,i) => link(url, 'Guide ' + (i + 1))).join(' · ');
  const notes = (adjusted ? 'Original recipe: ' : '') + esc(entry.adaptation);
  if (onScale) return `<details class="sources"><summary>Brewing guides</summary>
    <p>${notes}</p>${guideLinks}</details>`;
  const { photo } = entry;
  const credit = photo.source
    ? link(photo.source, 'Photo: ' + photo.credit) + ' · ' + link(photo.license_url, photo.license)
    : esc(photo.credit);
  return `<details class="sources"><summary>Guide &amp; image credits</summary>
    <p>${notes}</p>
    ${guideLinks} ·
    ${credit}</details>`;
}

async function photo(name, blob) {
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open('sofronio-photos', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('photos');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return new Promise((resolve, reject) => {
    const tx = db.transaction('photos', blob === undefined ? 'readonly' : 'readwrite');
    const store = tx.objectStore('photos');
    const request = blob ? store.put(blob, name) : blob === null ? store.delete(name) : store.get(name);
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error);
    db.close();
  });
}

async function shrink(file) {
  if (!/^image\/(jpeg|png|webp|heic|heif|avif)$/.test(file.type) || file.size > 20000000) {
    throw new Error('Choose a photo under 20 MB.');
  }
  const image = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  const factor = Math.min(1, 1200 / Math.max(image.width, image.height));
  canvas.width = Math.max(1, image.width * factor);
  canvas.height = Math.max(1, image.height * factor);
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) :
    reject(new Error('Photo could not be resized.')), 'image/jpeg', 0.84));
}

function showPhoto(art, recipe) {
  const plot = art.querySelector('.plot');
  const axis = plot.querySelector('.axis');
  art.classList.add('hasPhoto');
  plot.remove();
  if (art.closest('.result')) return;
  if (art.classList.contains('detail')) {
    const trace = plot.querySelector('.trace');
    if (isEspresso(recipe)) axis.lastElementChild.remove();
    else axis.remove();
    if (trace.childElementCount) {
      trace.classList.add(coverFor(recipe).color);
      art.parentElement.querySelector('.facts').append(trace);
    }
    return;
  }
  if (isEspresso(recipe) && !recipe.pace_s) axis.firstElementChild.remove();
  for (const label of axis.children) label.prepend(' \u00b7 ');
  art.closest('.recipe').querySelector('.caption small').append(axis);
}

function bindPhotos(recipes) {
  workspace.querySelectorAll('[data-photo]').forEach(image => bindPhoto(image, recipes));
}

async function bindPhoto(image, recipes) {
  if (image.dataset.requested) return;
  image.dataset.requested = 'true';
  const recipe = batchBase(recipes[+image.dataset.photo]);
  const entry = isEspresso(recipe) ? recipe : collection.get(recipe);
  const asset = entry?.photo?.file || photos[presets.indexOf(recipe)];
  if (asset && image.closest('.result')) image.loading = 'lazy';
  const file = defaults.includes(recipe) ? null : await photo(recipe.name).catch(() => null);
  if (!image.isConnected || (!asset && !file)) return;
  const url = asset || URL.createObjectURL(file);
  image.onload = image.onerror = event => {
    if (file) URL.revokeObjectURL(url);
    if (event.type === 'load' && image.isConnected) showPhoto(image.closest('.art'), recipe);
  };
  image.src = url;
}

function download(name, text) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], { type: name.endsWith('.csv') ? 'text/csv' : 'application/json' }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}

function importFile(accept, limit, consume) {
  const file = document.createElement('input');
  file.type = 'file';
  file.accept = accept;
  file.onchange = safe(async () => {
    if (!file.files.length) return;
    if (file.files[0].size > limit) throw new Error('File too large.');
    await consume(await file.files[0].text());
  });
  file.click();
}

const water = r => Math.max(...r.steps.map(s => s.target_dg)) / 10;

function originalGuide(r) {
  if (pourGuides.has(r)) return r;
  if (r.guide === 'Switch Hybrid' && r.prep?.brewer === 'Hario Switch 03') return pourRecipes.find(item => item.name === r.guide);
  return pourRecipes.find(original => r.prep?.brewer === original.prep.brewer &&
    (r.guide ? r.guide === original.name : r.notes && r.notes === original.notes &&
      JSON.stringify(r.steps) === JSON.stringify(original.steps)));
}

function guideFor(r) {
  const base = originalGuide(r);
  const entry = pourGuides.get(base);
  if (base?.name === 'Origami Cone') {
    const profile = onyxCones[r.dose_dg];
    if (profile && water(r) === profile.targets.at(-1)) return {...entry,
      adaptation:'Onyx Coffee Lab, ' + profile.coffee + '. Published starts, water, grind and temperature. Pour speeds are suggestions.'};
  }
  if (base?.name === 'Kyoto Flash' && r.dose_dg === 160 && water(r) === 150) return {...entry,
    source:'https://kurasu.kyoto/blogs/recipe/japanese-brew-guide-on-iced-pour-over-coffee',
    adaptation:'Kosuke, Kurasu Kyoto, iced V60. Published hot water, ice, timing and grind for a light roast.'};
  if (base?.name === 'Orea V3 Ice' && r.dose_dg === 135 && water(r) === 120) return {...entry, ice_g:105};
  if (base?.name === 'Flash Brew' && r.dose_dg === 240 && water(r) === 268) return {...entry, ice_g:132};
  if (base?.name === 'Stagg XF Batch' && r.dose_dg === 400 && water(r) === 600)
    return {...entry,sources:[entry.source,'https://fellowproducts.com/products/stagg-xf-pour-over-set']};
  return entry;
}

function iceLabel(entry) {
  if (entry?.ice_g) return entry.ice_g + ' g ice before tare';
  return entry?.ice_after_g ? entry.ice_after_g + ' g ice after brewing' : '';
}

function icedTotal(entry, hot, dose) {
  const ice = entry?.ice_g || entry?.ice_after_g;
  if (!ice || !dose) return null;
  const grams = hot + ice;
  return { grams, ratio:'1:' + (grams / dose).toFixed(1) };
}

function pourCount(r) {
  const original = originalGuide(r);
  const count = pourGuides.get(original)?.pour_count;
  if (count && r.steps.length === original.steps.length &&
      r.steps.every((s,i) => !!s.target_dg === !!original.steps[i].target_dg)) return count;
  return r.steps.filter(s => s.target_dg).length;
}
function pours(r) {
  const count = pourCount(r);
  return count + (count === 1 ? ' pour' : ' pours');
}
const duration = r => r.steps.reduce((sum, s) => sum + s.seconds, 0);
const recipeTime = r => r.timing === 'time' ? clock(duration(r)) : 'By weight';
const facts = r => `<div class="facts"><span>${icon('coffee')}${r.dose_dg / 10} g</span>
  <span>${icon('droplet')}${water(r)} g</span><span>${icon('timer')}${recipeTime(r)}</span></div>`;

function recipePlan(r) {
  return drsBuildRecipePlan({ ...r, steps: r.steps.map(s => ({ ...s, pace_s: drsRecipeStepPace(s) })) });
}

function stepsList(r) {
  return r.steps.map((s, i) => `<li><span>${i + 1}</span><b>${esc(s.cue || (s.target_dg ? 'Pour' : 'Wait'))}</b>
    <span>${s.target_dg ? s.target_dg / 10 + ' g' : ''}</span><span>${s.seconds ? clock(s.seconds) : 'Auto'}</span></li>`).join('');
}

const recipeDose = r => isEspresso(r) ? r.settings.espresso : r.dose_dg / 10;

function brewerName(r) {
  const brewer = r.prep?.brewer || 'Unspecified';
  if (isEspresso(r)) return brewer.split(',')[0];
  return brewerSetups.get(brewer)?.group ||
    ['Hario V60','Hario Switch','Chemex','Kalita Wave','Origami','Orea V3','Orea V4','Pour-over dripper']
      .find(name => brewer.startsWith(name)) || brewer;
}

function recipeCaption(r) {
  if (isEspresso(r)) return 'Manual espresso · 1:' + r.settings.ratio;
  const detail = iceLabel(guideFor(r)) || '1:' + (water(r) / recipeDose(r)).toFixed(1);
  return (defaults.includes(batchBase(r)) ? '' : 'Mine · ') + pours(r) + ' · ' + detail;
}

function recipeGroup(recipes, name, matches) {
  const options = recipes.map(batchBase).map((r,i) => matches(r) ?
    `<option value="${i}">${esc(r.name)}${defaults.includes(r) ? '' : ' · Mine'}</option>` : '').join('');
  return options ? `<optgroup label="${esc(name)}">${options}</optgroup>` : '';
}

async function bindPourPicker() {
  const picker = $('pourRecipe');
  const manual = workspace.querySelector('.setup');
  const recipes = [...pourRecipes];
  let adjustedOption;
  for (const brewer of new Set(recipes.map(brewerName))) {
    picker.insertAdjacentHTML('beforeend', recipeGroup(recipes, brewer, r => brewerName(r) === brewer));
  }
  function showPour() {
    workspace.querySelector('.setup, .preparation').remove();
    if (mode === 'Practice' || picker.value === '') recipeFavorite();
    if (mode === 'Practice') return showSetup();
    if (picker.value !== '') {
      const base = recipes[picker.value];
      const recipe = preferredSize(base);
      if (recipe !== base) {
        adjustedOption = picker.selectedOptions[0];
        adjustedOption.textContent = recipe.name;
      }
      return showPreparation(recipe,picker.onchange);
    }
    workspace.append(manual);
    updateSetup();
  }
  picker.onchange = () => {
    if (adjustedOption) {
      adjustedOption.textContent = recipes[adjustedOption.value].name;
      adjustedOption = null;
    }
    showPour();
  };
  click('practice', () => {
    if (busy) return;
    const active = mode !== 'Practice';
    mode = active ? 'Practice' : 'Pour-over';
    $('practice').setAttribute('aria-pressed', active);
    picker.disabled = active;
    showPour();
  });
  const saved = await drsBrowserRecipes.read();
  if (!picker.isConnected || !saved.length) return;
  recipes.push(...saved);
  picker.insertAdjacentHTML('beforeend', recipeGroup(recipes, 'My recipes', r => !defaults.includes(r)));
}

function showCarousel(recipes, openRecipe) {
  const group = (name, matches) => recipeGroup(recipes, name, matches);
  const options = discovery.scope === 'recent' ? group('Recently brewed', () => true) :
    group('Pour-over',r => pourGuides.has(r)) +
    group('Manual espresso',isEspresso) + group('My recipes',r => !defaults.includes(r));
  $('shelf').innerHTML = `<div class="deck" role="region" aria-roledescription="carousel" aria-label="Recipes">
      <div id="covers">${recipes.map((r, i) =>
        `<div class="recipe" role="group" data-i="${i}">
          <button class="openCover" aria-labelledby="coverName${i} coverInfo${i}"></button>
          ${recipeArt(r, false, i)}
          <span class="caption"><small id="coverInfo${i}">${recipeCaption(r)}</small>
            <span class="coverTitle"><strong id="coverName${i}">${esc(r.name)}</strong></span>
          </span></div>`).join('')}</div>
      <div class="paging">${action('prev','arrow-left','Previous recipe')}
        <select id="picker" aria-label="Choose recipe">${options}</select>
        <span id="position" aria-live="polite"></span>${action('nextRecipe','arrow-right','Next recipe')}</div>
    </div><div class="selection"><div id="plan"></div><div id="totals"></div>
      ${action('prepare','arrow-right','Prepare',true)}</div>`;
  bindCovers(recipes, openRecipe);
  $('prev').disabled = $('nextRecipe').disabled = recipes.length === 1;
}

const recipeAmount = r => isEspresso(r) ? r.target_g : water(r);

function inCategory(r, category) {
  if (isEspresso(r)) return false;
  if (category === 'single') return pourCount(r) === 1;
  if (category === 'iced' || category === 'hot') {
    const guide = guideFor(r);
    if (!guide) return false;
    return category === (iceLabel(guide) ? 'iced' : 'hot');
  }
  const setup = guideFor(r) || brewerSetups.get(r.prep?.brewer);
  return setup ? setup.categories.includes(category) : category === 'cone' && brewerName(r) === 'Hario V60';
}

function matchingRecipes(recipes, {method, category, style, paper, size, brewer, dose, amount}, query) {
  const within = (value, range) => !range || (value >= range[0] && value <= range[1]);
  const candidates = recipes.filter(r =>
    (!method || method === (isEspresso(r) ? 'espresso' : 'pour')) &&
    (!category || inCategory(r, category)) &&
    (!style || inCategory(r, style)) &&
    (!paper || inCategory(r, paper)) &&
    (!size || !isEspresso(r) && (sizeRule(batchBase(r))?.[0] || 'fixed') === size) &&
    (!brewer || brewer === brewerName(r)));
  if (!dose && !amount && !query) return candidates;
  const matches = r => within(recipeDose(r),dose) && within(recipeAmount(r),amount) && (!query || query(r));
  return candidates.map(r => {
    if (matches(r)) return r;
    if (!sizeRule(batchBase(r))) return;
    const distance = option => Math.abs(option.dose_dg - r.dose_dg);
    let best;
    for (const option of recipeSizes(r)) {
      if ((!best || distance(option) < distance(best)) && matches(option)) best = option;
    }
    return best;
  }).filter(Boolean);
}

function weightRange(id, label, values, previous, preview) {
  const weights = [...new Set(values)].sort((a,b) => a-b);
  const last = weights.length - 1;
  const field = $(id);
  field.hidden = !weights.length;
  if (field.hidden) return () => null;
  field.innerHTML = `<div class="spread"><span id="${id}Label">${label}</span><b></b></div>
    <div class="rangeTrack">
      <input type="range" min="0" max="${last}" aria-label="Minimum ${label.toLowerCase()}">
      <input type="range" min="0" max="${last}" aria-label="Maximum ${label.toLowerCase()}">
    </div>`;
  const [low, high] = field.querySelectorAll('input');
  const matches = weights.filter(g => previous && g >= previous[0] && g <= previous[1]);
  low.value = matches.length ? weights.indexOf(matches[0]) : 0;
  high.value = matches.length ? weights.indexOf(matches.at(-1)) : last;
  low.disabled = high.disabled = !last;
  function update() {
    const min = low.valueAsNumber, max = high.valueAsNumber;
    field.style.setProperty('--low',last ? min / last : 0);
    field.style.setProperty('--high',last ? max / last : 1);
    low.setAttribute('aria-valuetext',weights[min] + ' g');
    high.setAttribute('aria-valuetext',weights[max] + ' g');
    field.querySelector('b').textContent = (min === max ? weights[min] : weights[min] + ' \u2013 ' + weights[max]) + ' g';
  }
  field.oninput = event => {
    if (low.valueAsNumber > high.valueAsNumber) event.target.value = event.target === low ? high.value : low.value;
    update();
    preview();
  };
  update();
  return () => low.valueAsNumber === 0 && high.valueAsNumber === last ? null : [weights[low.value],weights[high.value]];
}

const facets = {
  size:{published:'Published sizes', method:'Method-based', strength:'Strength only', fixed:'Original only'},
  category: {hot:'Hot', iced:'Iced'},
  style: {single:'One pour', valve:'With a valve', diffuser:'With a diffuser'},
  paper: {cone:'Cone paper', flat:'Flat-bottom', wedge:'Wedge paper', disc:'Paper disc',
    paperless:'No paper', bag:'Drip bag'}
};

function filterRecipes(recipes, preview, apply) {
  const panel = $('refine');
  const before = selectedKey;
  const select = (key, label, empty) => `<label>${label}<select id="by${key[0].toUpperCase()+key.slice(1)}">
    <option value="">${empty}</option>${Object.entries(facets[key]).map(([value, name]) =>
      `<option value="${value}">${name}</option>`).join('')}</select></label>`;
  panel.innerHTML = `<div class="spread"><h2 id="filterTitle">Filters</h2>${action('closeFilters','x','Close filters')}</div>
    <div id="filters" class="stack">
    <div id="methods" role="group" aria-label="Brew method">
      <label><input type="radio" name="method" value="">All</label>
      <label><input type="radio" name="method" value="pour">Pour-over</label>
      <label><input type="radio" name="method" value="espresso">Espresso</label>
    </div>
    <div id="pourFilters" class="fields">
      ${select('category','Drink','Hot or iced')}
      ${select('style','Brew style','All styles')}
      ${select('paper','Filter type','All filters')}
      ${select('size','Recipe size','All sizes')}
    </div>
    <label>Brewer<select id="byBrewer"></select></label>
    <div id="byDose" class="weightRange" role="group" aria-labelledby="byDoseLabel"></div>
    <div id="byWater" class="weightRange" role="group" aria-labelledby="byWaterLabel"></div></div>
    <div class="spread">${action('resetFilters','rotate-ccw','Clear filters')}
      <button class="primary" id="applyFilters" aria-live="polite"></button></div>`;
  const methods = $('methods').querySelectorAll('input');
  for (const input of methods) input.checked = input.value === (discovery.filters.method || '');
  const method = () => $('methods').querySelector(':checked').value;
  const fields = {category:$('byCategory'), style:$('byStyle'), paper:$('byPaper'), size:$('bySize')};
  for (const [key, field] of Object.entries(fields)) field.value = discovery.filters[key] || '';
  const brewer = $('byBrewer');
  let dose, amount;
  const criteria = () => ({method:method(), category:fields.category.value, style:fields.style.value, paper:fields.paper.value, size:fields.size.value});
  const selection = () => ({...criteria(), brewer:brewer.value, dose:dose(), amount:amount()});
  const update = () => preview(selection());
  function refresh(previous) {
    $('pourFilters').hidden = method() === 'espresso';
    const candidates = matchingRecipes(recipes, criteria());
    const brewers = [...new Set(candidates.map(brewerName))].sort((a,b) => a.localeCompare(b));
    brewer.innerHTML = '<option value="">All brewers</option>' +
      brewers.map(name => '<option>' + esc(name) + '</option>').join('');
    brewer.value = brewers.includes(previous.brewer) ? previous.brewer : '';
    const available = matchingRecipes(candidates, {brewer:brewer.value});
    const sizes = available.flatMap(recipeSizes);
    const shots = sizes.filter(isEspresso).length;
    const label = !shots ? 'Hot water' : shots === sizes.length ? 'Espresso yield' : 'Hot water or yield';
    dose = weightRange('byDose', 'Coffee dose', sizes.map(recipeDose), previous.dose, update);
    amount = weightRange('byWater', label, sizes.map(recipeAmount), previous.amount, update);
    update();
  }
  $('methods').onchange = () => {
    if (method() !== 'pour') for (const field of Object.values(fields)) field.value = '';
    refresh(selection());
  };
  $('pourFilters').onchange = event => {
    if (event.target.value) $('methods').querySelector('[value="pour"]').checked = true;
    refresh(selection());
  };
  brewer.onchange = () => refresh(selection());
  click('applyFilters', () => apply(selection()));
  click('resetFilters', () => apply({}));
  click('closeFilters', () => {
    selectedKey = before;
    apply(discovery.filters);
  });
  panel.oncancel = event => {
    event.preventDefault();
    $('closeFilters').click();
  };
  sizeFilters();
  refresh(discovery.filters);
}

function sizeFilters() {
  const panel = $('refine');
  const phone = matchMedia('(max-width:940px)').matches;
  if (panel.open && phone === panel.matches(':modal')) return;
  panel.close();
  if (phone) panel.showModal();
  else {
    panel.show();
    panel.scrollIntoView({block:'nearest'});
  }
}

window.addEventListener('resize', () => {
  if ($('refine')?.open) sizeFilters();
});

async function library() {
  const [saved, history] = await Promise.all([drsBrowserRecipes.read(), historyDb.list().catch(() => [])]);
  const recipes = [...defaults.map(preferredSize), ...saved];
  if (mode !== 'Recipes' || live) return;
  workspace.innerHTML = titleBar('Recipes', action('filter','funnel','Filter recipes') +
    action('load', 'upload', 'Import recipe') +
    `<button id="new" class="primary" aria-label="New recipe" title="New recipe">${icon('plus')}<span>New recipe</span></button>`) +
    `<div id="draftBar" class="spread" hidden></div><div id="discovery"></div>
    <div class="weigh"><span>${icon('scale')}Scale</span><strong id="scaleNow"></strong>${action('quickTare','rotate-ccw','Tare')}</div>`;
  if (recipeDraft) showDraft();
  browseRecipes(recipes, history);
  updateSetup();
  click('quickTare', () => connected ? transport.send(5) : connections());
  click('load', () => importFile('.json', drsRecipeFileLimit, text => editor(readDrsRecipeFile(text))));
  click('new', () => editor({ name: '', dose_dg: 160, steps: [{ target_dg: 2400, seconds: 90 }] }));
}

function prepare(r) {
  const base = batchBase(r);
  selectedKey = recipeKey(base);
  if (isEspresso(r)) return navigate('Espresso', {profile:r});
  const preset = defaults.includes(base);
  workspace.innerHTML = titleBar(esc(r.name), action('back', 'arrow-left', 'Recipes') +
    action('edit', preset ? 'copy' : 'pencil', preset ? 'Edit a copy' : 'Edit recipe') +
    action('export', 'download', 'Export recipe') + (preset ? '' : action('remove', 'trash-2', 'Delete recipe')));
  showPreparation(r);
  click('back', library);
  click('edit', () => editor(preset ? { ...r, guide:base.name, name:'', cover:coverFor(base) } : r, preset ? null : r));
  click('export', () => download(r.name + '.json', encodeDrsRecipeFile(r)));
  if (!preset) click('remove', async () => {
    if (!await askDelete('Delete recipe?', r.name + ' will be permanently removed from this browser.', 'Delete recipe')) return;
    await drsBrowserRecipes.update(items => items.filter(item => item.name !== r.name));
    moveFavorite(r);
    if (!onScale) await photo(r.name, null);
    await library();
  });
}

function showPreparation(r, apply = prepare) {
  recipeFavorite(r);
  const base = batchBase(r);
  const rule = sizeRule(base);
  const original = collection.get(base);
  const sizeNote = original?.size_note;
  const entry = guideFor(r);
  const total = icedTotal(entry, water(r), recipeDose(r));
  workspace.insertAdjacentHTML('beforeend',
    `<div class="preparation"><div>${recipeArt(r, true)}${facts(r)}
      ${rule ? `<button type="button" class="primary" id="sizeRecipe">${icon('settings-2')}
        <span>${sizeAction(rule)}</span><b>${doseSummary(rule)}</b></button>` : ''}
      ${sizeNote ? `<p>${esc(sizeNote)}</p>` : ''}
      <p>${esc(Object.values(r.prep || {}).join(' / '))}${r.prep?.temperature_c ? '&nbsp;°C' : ''}</p>
      <p>${esc(r.notes || '')}</p>${original ? sources(entry,base !== r && entry.adaptation === original.adaptation) : ''}</div><div>
      ${total ? `<div class="icePlan"><strong class="ice">${iceLabel(entry)} · ${water(r)} g hot water</strong>
        <span class="iceTotal">${total.grams} g water including ice · ${total.ratio}</span></div>` : ''}
      <div class="recipeActions">
        ${presets.includes(r) ? '' : '<div class="customNotice">' + (scaleGuides.includes(r)
          ? 'Scale preset. Older firmware may replace the Custom recipe.' : 'Load or Start replaces the only Custom recipe.') + '</div>'}
        ${startButtons(true)}
      </div><ol>${stepsList(r)}</ol></div></div>`);
  if (rule) click('sizeRecipe', () => batchDialog(base,r,apply));
  if (!onScale) bindPhotos([base]);
  bindStart(r);
}

const draftKey = 'sofronio.recipe-draft/v1';
const draftFields = ['name','dose','brewer','grind','temp','notes'];
let draftPhoto, recipeDraft = readDraft();

function readDraft() {
  try {
    const data = JSON.parse(sessionStorage.getItem(draftKey));
    const strings = (list, size) => Array.isArray(list) && list.length === size &&
      list.every(value => typeof value === 'string' && value.length <= drsRecipeNotesLimit);
    if (!strings(data?.values, draftFields.length) || !Array.isArray(data.rows) ||
        data.rows.length > drsRecipeStepLimit || !data.rows.every(row => strings(row, 5)) ||
        !drsRecipeCover(data.cover)) return;
    if (data.original) data.original = validateDrsRecipe(data.original);
    return data;
  } catch {}
}

function clearDraft() {
  recipeDraft = draftPhoto = null;
  try { sessionStorage.removeItem(draftKey); } catch {}
}

function showDraft() {
  const bar = $('draftBar');
  const name = recipeDraft.values[0].trim() || 'Untitled recipe';
  bar.hidden = false;
  bar.innerHTML = `<div><small>Draft</small><b>${esc(name)}</b></div><div class="tools">
    ${action('resumeDraft','pencil','Resume',true)}${action('discardDraft','trash-2','Discard draft')}</div>`;
  click('resumeDraft', () => editor({name:'', dose_dg:160, steps:[], cover:recipeDraft.cover},
    recipeDraft.original, recipeDraft));
  click('discardDraft', async () => {
    if (!await askDelete('Discard draft?', name + ' has unsaved edits.', 'Discard')) return;
    clearDraft();
    bar.hidden = true;
  });
}

async function editor(r, original, draft) {
  if (recipeDraft && !draft) {
    if (!await askDelete('Replace draft?', 'Discard the unfinished recipe in this tab and start another?', 'Replace')) return;
    clearDraft();
  }
  const source = draft ? pourRecipes.find(item => item.name === draft.guide) : originalGuide(r);
  workspace.innerHTML = titleBar(original ? 'Edit recipe' : 'New recipe', action('back', 'arrow-left', 'Back to recipes')) +
    '<div id="draftStatus" role="status"></div>' +
    `<form id="editForm"><div class="fields">
    <label>Name<input id="name" required maxlength="16" value="${esc(r.name)}"></label>
    ${number('dose', 'Coffee (g)', r.dose_dg / 10, 0.1, 300)}
    <label>Brewer<input id="brewer" maxlength="80" value="${esc(r.prep?.brewer || '')}"></label>
    <label>Grind<input id="grind" maxlength="80" value="${esc(r.prep?.grind || '')}"></label>
    <label>Water (°C)<input id="temp" type="number" step=".1" min=".1" max="100" value="${r.prep?.temperature_c ?? ''}"></label></div>
    ${coverPicker(r)}
    <label>Notes<textarea id="notes" maxlength="1000">${esc(r.notes || '')}</textarea></label>
    <h2>Steps</h2><div id="rows"></div><div class="spread">${action('add','plus','Add step',true)}
    <button class="primary">Save recipe</button></div></form>`;
  function add(s = { target_dg: 0, seconds: 10 }) {
    if ($('rows').children.length >= 16) throw new Error('Maximum 16 steps.');
    const row = document.createElement('div');
    row.className = 'stepRow';
    row.innerHTML = `<label>Action<select><option>Pour</option><option>Wait</option></select></label>
      ${number('', 'Total (g)', s.target_dg / 10, 0, 1500)}
      ${number('', 'Time (s)', s.seconds, 0, 600, 1)}
      ${number('', 'Pace (s)', drsRecipeStepPace(s), 0, 600, 1)}
      <label>Cue<input maxlength="48" value="${esc(s.cue || '')}"></label>
      <button type="button" aria-label="Remove step" title="Remove step">${icon('trash-2')}</button>`;
    const select = row.querySelector('select');
    const [target, , pace] = row.querySelectorAll('input');
    select.onchange = () => {
      target.disabled = pace.disabled = !!select.selectedIndex;
      target.min = select.selectedIndex ? 0 : 0.1;
      if (select.selectedIndex) target.value = pace.value = 0;
    };
    select.selectedIndex = s.target_dg ? 0 : 1;
    select.onchange();
    row.querySelector('button').onclick = () => { row.remove(); remember(); };
    $('rows').append(row);
    return row;
  }
  const cover = bindCoverPicker(r);
  const fields = row => [...row.querySelectorAll('select,input')];
  let ownedDraft = draft;
  function remember() {
    draftPhoto = $('photo')?.files[0] || draftPhoto;
    ownedDraft = recipeDraft = { original, guide:source?.name, cover:cover(), hadPhoto:!!draftPhoto || !!draft?.hadPhoto,
      values:draftFields.map(id => $(id).value),
      rows:[...$('rows').children].map(row => fields(row).map(input => input.value)) };
    try {
      sessionStorage.setItem(draftKey, JSON.stringify(recipeDraft));
      if ($('draftStatus').textContent !== 'Draft saved in this tab') $('draftStatus').textContent = 'Draft saved in this tab';
    } catch { $('draftStatus').textContent = 'Draft in memory only. Save before reloading.'; }
  }
  if (draft) {
    draftFields.forEach((id,i) => $(id).value = draft.values[i]);
    for (const values of draft.rows) {
      const inputs = fields(add());
      inputs.forEach((input,i) => input.value = values[i]);
      inputs[0].onchange();
    }
    $('draftStatus').textContent = 'Draft restored';
    if (draft.hadPhoto && $('photo')) {
      const label = document.createElement('span');
      label.textContent = draftPhoto ? draftPhoto.name : 'Reselect the photo after reloading.';
      $('photo').after(label);
      $('photo').onchange = () => label.remove();
    }
  } else r.steps.forEach(add);
  $('editForm').oninput = remember;
  click('back', library);
  click('add', () => { add(); remember(); });
  $('editForm').onsubmit = safe(async event => {
    event.preventDefault();
    if (event.target.ariaBusy === 'true') return;
    event.target.ariaBusy = 'true';
    try { await save(event); }
    finally { event.target.ariaBusy = 'false'; }
  });
  async function save(event) {
    const steps = [...$('rows').children].map(row => {
      const [target, duration, pace, cue] = row.querySelectorAll('input');
      return { target_dg: Math.round(+target.value * 10), seconds: +duration.value, pace_s: +pace.value, cue: cue.value };
    });
    const guide = source && originalGuide({guide:source.name,prep:{brewer:$('brewer').value.trim()}})?.name;
    const recipe = validateDrsRecipe({ name: $('name').value, guide, dose_dg: Math.round(+$('dose').value * 10),
      cover:cover(), notes: $('notes').value, prep: { brewer: $('brewer').value, grind: $('grind').value,
        temperature_c: $('temp').value ? +$('temp').value : undefined }, timing: drsRecipeTiming(steps), steps });
    const file = !onScale && ($('photo')?.files[0] || draftPhoto);
    if (!ownedDraft) remember();
    const saving = ownedDraft;
    const renamed = original && original.name !== recipe.name;
    const blob = file ? await shrink(file) : !onScale && renamed && await photo(original.name);
    let replaced = false;
    await drsBrowserRecipes.update(items => {
      const current = original && items.find(item => item.name === original.name);
      replaced = current && JSON.stringify(current) === JSON.stringify(original);
      if (current && !replaced && !renamed) throw new Error('This recipe changed. Choose a new name to save a copy.');
      if (items.some(item => item !== current && item.name === recipe.name)) throw new Error('Choose a different name.');
      if (replaced) return items.map(item => item === current ? recipe : item);
      if (items.length >= drsRecipeLibraryLimit) throw new Error('Library full.');
      return [...items, recipe];
    });
    if (renamed && replaced) moveFavorite(original, recipe);
    const oldName = renamed && replaced && original.name;
    original = recipe;
    if (ownedDraft === recipeDraft) {
      ownedDraft.original = recipe;
      try { sessionStorage.setItem(draftKey, JSON.stringify(ownedDraft)); } catch {}
    }
    if (blob && (file || replaced)) {
      try { await photo(recipe.name, blob); }
      catch {
        if (ownedDraft === recipeDraft && !draftPhoto) draftPhoto = blob;
        throw new Error('Recipe saved. Photo not saved. Retry Save recipe.');
      }
    }
    if (oldName && !onScale) await photo(oldName, null).catch(() => notify('Recipe saved. Old photo could not be removed.'));
    if (saving !== recipeDraft) return;
    clearDraft();
    if (!live && mode === 'Recipes' && event.target.isConnected) prepare(recipe);
    else if (!live && mode === 'Recipes' && $('draftBar')) await library();
  }
}
