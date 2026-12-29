const discoveryKey = 'sofronio.discovery/v1';
const views = {carousel:['gallery-horizontal','Carousel'], grid:['layout-grid','Recipe grid'], list:['list','Compact list']};
const scopes = {all:'All', favorites:'Favorites', recent:'Recent', gear:'My gear'};
const discovery = readDiscovery();
let recipeSearch = '', returnPosition = 0;

function readDiscovery() {
  let saved;
  try { saved = JSON.parse(localStorage.getItem(discoveryKey)); } catch {}
  const strings = items => new Set(Array.isArray(items) ? items.filter(v => typeof v === 'string' && v.length <= 100) : []);
  const filters = {};
  const previous = saved?.filters;
  for (const [key, choices] of Object.entries(facets)) {
    if (typeof previous?.[key] === 'string' && Object.hasOwn(choices,previous[key])) filters[key] = previous[key];
  }
  if (['espresso','pour'].includes(previous?.method)) filters.method = previous.method;
  if (typeof previous?.brewer === 'string' && previous.brewer.length <= 80) filters.brewer = previous.brewer;
  for (const key of ['dose','amount']) {
    const range = previous?.[key];
    if (Array.isArray(range) && range.length === 2 && range.every(Number.isFinite) &&
        range[0] > 0 && range[0] <= range[1] && range[1] <= 1500) filters[key] = range;
  }
  return {
    view:Object.keys(views).includes(saved?.view) ? saved.view : 'carousel',
    scope:Object.keys(scopes).includes(saved?.scope) ? saved.scope : 'all',
    filters, favorites:strings(saved?.favorites), gear:strings(saved?.gear)
  };
}

function rememberDiscovery() {
  try {
    localStorage.setItem(discoveryKey, JSON.stringify({...discovery,
      favorites:[...discovery.favorites], gear:[...discovery.gear]}));
  } catch { notify('Recipe preferences are only available in this tab.'); }
}

function libraryId(r) {
  r = batchBase(r);
  return (isEspresso(r) ? 'espresso:' : pourGuides.has(r) ? 'guide:' : 'mine:') + r.name;
}

function moveFavorite(original, replacement) {
  if (!discovery.favorites.delete(libraryId(original))) return;
  if (replacement) discovery.favorites.add(libraryId(replacement));
  rememberDiscovery();
}

function setHeart(button, recipe) {
  const id = libraryId(recipe);
  button.dataset.favorite = id;
  button.setAttribute('aria-pressed', discovery.favorites.has(id));
  button.title = 'Favorite: ' + recipe.name;
  button.setAttribute('aria-label', button.title);
}

function toggleFavorite(button) {
  const id = button.dataset.favorite;
  if (!discovery.favorites.delete(id)) discovery.favorites.add(id);
  button.setAttribute('aria-pressed', discovery.favorites.has(id));
  rememberDiscovery();
}

function heartButton() {
  const button = document.createElement('button');
  button.className = 'heart';
  button.innerHTML = icon('heart');
  return button;
}

function recipeFavorite(recipe) {
  $('favorite')?.remove();
  if (!recipe) return;
  const button = heartButton();
  button.id = 'favorite';
  setHeart(button,recipe);
  button.onclick = () => toggleFavorite(button);
  workspace.querySelector('.title .tools').insertBefore(button,$('edit'));
}

function searchable(text) {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replaceAll('ø','o')
    .replace(/[’']/g,'').replace(/[^\p{L}\d]+/gu,' ').trim();
}

function recipeKeywords(r) {
  const original = originalGuide(r);
  const entry = guideFor(r);
  const credit = ['James Hoffmann','Tetsu Kasuya','George Howell Coffee'][presets.indexOf(original)] ||
    (entry || r).adaptation?.split(/\.\s+(?=[A-Z][a-z])/)[0];
  const ice = iceLabel(entry);
  const drink = ice ? 'iced' : entry ? 'hot' : '';
  const text = searchable([r.name, original?.name, brewerName(r), r.prep?.brewer, r.prep?.grind, credit, ice, 'coffee'].join(' '));
  return {drink,text};
}

function recipeQuery(text,keywords) {
  const weights = [];
  const terms = text.replace(/(^|\s)(\d+(?:[.,]\d+)?)\s*g?\s*\/\s*(\d+(?:[.,]\d+)?)\s*g?(?=\s|$)/gi,' $2g $3g')
    .replace(/(^|\s)(\d+(?:[.,]\d+)?)\s*g(?=[,\s]|$)/gi,(_,space,grams) => {
      weights.push(Number(grams.replace(',','.')));
      return ' ';
    });
  const words = searchable(terms).split(' ').filter(Boolean);
  if (!words.length && !weights.length) return;
  if (weights.length > 2) return () => false;
  return r => {
    if (weights.length === 1 && weights[0] !== recipeDose(r) && weights[0] !== recipeAmount(r)) return false;
    if (weights.length === 2 && (weights[0] !== recipeDose(r) || weights[1] !== recipeAmount(r))) return false;
    if (!words.length) return true;
    if (!keywords.has(r)) keywords.set(r,recipeKeywords(r));
    const {drink,text} = keywords.get(r);
    return words.every(word => drink && ['ice','iced','hot'].includes(word) ? drink.startsWith(word) : text.includes(word));
  };
}

function recentRecipes(recipes, history) {
  const byId = new Map(recipes.map(r => [libraryId(r),r]));
  const recent = new Set();
  for (const entry of history) {
    const recipe = entry.recipeId === undefined && !entry.mode && typeof entry.name === 'string' ?
      recipes.find(r => !isEspresso(r) && batchBase(r).name === entry.name.replace(/^Sim · /,'')) :
      byId.get(entry.recipeId);
    if (recipe) recent.add(recipe);
  }
  return [...recent];
}

function editGear(recipes, done) {
  const names = [...new Set(recipes.filter(r => r.prep?.brewer).map(brewerName))].sort((a,b) => a.localeCompare(b));
  modal('My gear', `<div class="stack">
    <input type="search" id="findGear" aria-label="Find a brewer" placeholder="Find a brewer">
    <div id="gearList">${names.map(name =>
      `<label><input type="checkbox" value="${esc(name)}" ${discovery.gear.has(name) ? 'checked' : ''}>${esc(name)}</label>`
    ).join('')}<p hidden>No brewers found.</p></div>
    <button class="primary" id="saveGear"></button></div>`);
  const labels = [...$('gearList').querySelectorAll('label')];
  const checked = () => [...$('gearList').querySelectorAll(':checked')].map(box => box.value);
  $('findGear').oninput = event => {
    const query = searchable(event.target.value);
    for (const label of labels) label.hidden = !searchable(label.textContent).includes(query);
    $('gearList').lastElementChild.hidden = labels.some(label => !label.hidden);
  };
  $('gearList').onchange = () => {
    const count = checked().length;
    $('saveGear').textContent = count ? 'Save ' + count + (count === 1 ? ' brewer' : ' brewers') : 'Save changes';
  };
  $('gearList').onchange();
  click('saveGear', () => {
    discovery.gear = new Set(checked());
    $('dialog').close();
    done(discovery.gear.size ? 'gear' : 'all');
  });
}

function showResults(recipes, openRecipe) {
  if (discovery.view === 'carousel') return showCarousel(recipes, openRecipe);
  const shelf = $('shelf');
  shelf.innerHTML = recipes.map((r,i) => `<div class="result">
    <button class="openRecipe">${recipeArt(r,false,i)}
      <span class="resultName"><strong>${esc(r.name)}</strong>
        <span>${defaults.includes(batchBase(r)) ? '' : 'Mine · '}${esc(brewerName(r))}</span></span>
      <span class="amounts"><span>${icon('coffee')}${recipeDose(r)} g</span>
        <span>${icon('droplet')}${recipeAmount(r)} g</span></span>
    </button><button class="heart">${icon('heart')}</button></div>`).join('');
  shelf.querySelectorAll('.result').forEach((row,i) => {
    setHeart(row.querySelector('.heart'), recipes[i]);
    row.querySelector('.openRecipe').onclick = () => openRecipe(recipes[i]);
  });
  if (!onScale) bindPhotos(recipes);
}

function filterSummary(filters) {
  const {method, brewer, dose, amount} = filters;
  const labels = Object.entries(facets).map(([key, choices]) => choices[filters[key]]);
  const grams = range => range[0] === range[1] ? range[0] + ' g' : range.join('–') + ' g';
  if (method === 'espresso') labels.push('Espresso');
  else if (method && !labels.some(Boolean)) labels.push('Pour-over');
  return [...labels, brewer, dose && 'Dose ' + grams(dose), amount && 'Target ' + grams(amount)].filter(Boolean).join(' · ');
}

function browseRecipes(recipes, history) {
  const keywords = new WeakMap();
  const preferred = new Map(recipes.map(r => [batchBase(r),r]));
  const recent = recentRecipes(recipes, history);
  const browser = $('discovery');
  browser.innerHTML = `<div class="browseBar">
      <label class="find">${icon('search')}<input type="search" id="searchRecipes" value="${esc(recipeSearch)}"
        aria-label="Search by recipe, brewer, author, grind or weight" title="Search by recipe, brewer, author, grind or weight" placeholder="Search recipes"></label>
      <div id="scopes" role="group" aria-label="Recipe collections">
        ${Object.entries(scopes).map(([key,name]) => `<button data-scope="${key}">${name}</button>`).join('')}
        ${action('editGear','pencil','Edit my gear')}</div>
      <span id="hits" role="status"></span>
      <div id="views" role="group" aria-label="Recipe view">
        ${Object.entries(views).map(([key,[symbol,title]]) => action(key,symbol,title)).join('')}</div>
    </div>
    <div id="applied" hidden><span></span>${action('clearFilters','x','Clear filters')}</div>
    <div id="browserBody"><dialog id="refine" aria-labelledby="filterTitle"></dialog>
      <div id="shelf"></div></div>`;
  const shelf = $('shelf');
  const panel = $('refine');
  let filters = discovery.filters;

  function showRecipe(recipe) {
    if (panel.open) {
      discovery.filters = filters;
      rememberDiscovery();
    }
    returnPosition = window.scrollY;
    window.scrollTo(0,0);
    prepare(recipe);
  }

  function openRecipe(recipe,adjust=false) {
    const base = batchBase(recipe);
    const current = preferred.get(base);
    if (!adjust && recipe === current) return showRecipe(recipe);
    batchDialog(base,current,showRecipe,recipe.dose_dg);
  }

  function render() {
    const {scope,view,gear,favorites} = discovery;
    for (const button of $('views').children) button.setAttribute('aria-pressed', button.id === view);
    for (const button of $('scopes').querySelectorAll('[data-scope]'))
      button.setAttribute('aria-pressed', button.dataset.scope === scope);
    $('editGear').hidden = scope !== 'gear';
    const summary = filterSummary(filters);
    $('filter').setAttribute('aria-pressed', !!summary || panel.open);
    $('filter').setAttribute('aria-expanded', panel.open);
    $('applied').hidden = !summary || panel.open;
    $('applied').firstElementChild.textContent = summary;
    const pool = scope === 'recent' ? recent : scope === 'favorites' ? recipes.filter(r => favorites.has(libraryId(r))) :
      scope === 'gear' ? recipes.filter(r => gear.has(brewerName(r))) : recipes;
    const matches = matchingRecipes(pool,filters,recipeQuery(recipeSearch,keywords));
    const count = matches.length;
    const label = count + (count === 1 ? ' recipe' : ' recipes');
    $('hits').textContent = label;
    if (panel.open) {
      $('applyFilters').disabled = !count;
      $('applyFilters').textContent = count ? 'Show ' + label : 'No matches';
    }
    shelf.className = count ? view : 'noResults';
    if (count) return showResults(matches, openRecipe);
    const empty = {recent:'No recent brews', favorites:'No favorites yet', gear:'No saved brewers'};
    shelf.innerHTML = `<h2>${pool.length ? 'No matching recipes' : empty[scope]}</h2>
      <button id="resetSearch">${pool.length ? 'Clear search and filters' : 'Browse all recipes'}</button>`;
    click('resetSearch', () => {
      recipeSearch = $('searchRecipes').value = '';
      if (!pool.length) discovery.scope = 'all';
      apply({});
    });
  }

  function apply(next) {
    panel.close();
    discovery.filters = filters = next;
    rememberDiscovery();
    render();
  }
  function chooseScope(scope) {
    if (scope === 'recent') selectedKey = null;
    discovery.scope = scope;
    rememberDiscovery();
    render();
  }
  click('filter', () => {
    if (panel.open) return $('closeFilters').click();
    filterRecipes(recipes, next => {
      filters = next;
      render();
    }, apply);
  });
  click('clearFilters', () => apply({}));
  click('editGear', () => editGear(recipes, chooseScope));
  $('scopes').onclick = event => {
    const scope = event.target.dataset.scope;
    if (!scope) return;
    if (scope === 'gear' && !discovery.gear.size) return $('editGear').click();
    chooseScope(scope);
  };
  for (const button of $('views').children) button.onclick = () => {
    discovery.view = button.id;
    rememberDiscovery();
    render();
  };
  $('searchRecipes').oninput = event => {
    recipeSearch = event.target.value;
    render();
  };
  shelf.onclick = event => {
    const button = event.target.closest('.heart');
    if (!button) return;
    toggleFavorite(button);
    if (discovery.scope === 'favorites') {
      const index = [...shelf.querySelectorAll('.heart')].indexOf(button);
      render();
      const hearts = shelf.querySelectorAll('.heart');
      (hearts[Math.min(index,hearts.length-1)] || $('resetSearch')).focus({preventScroll:true});
    }
  };
  render();
  if (returnPosition) window.scrollTo(0,returnPosition);
  returnPosition = 0;
}
