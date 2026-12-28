const presetCoverColors = {
  'Kasuya 4:6':'rose', 'Howell V60':'gold', 'Spiral 350':'iris', 'Wave 185':'teal',
  'Origami Cone':'rose', 'Chemex for Two':'gold', 'V60 for Two':'iris', 'Switch Hybrid':'teal',
  'Orea V3 Fine':'plum', 'Orea V4 Easy':'mint', 'Robot Light':'iris', 'Robot Pre-ground':'plum',
  'Flair PRO2 Lungo':'gold',
};

function coverFor(r) {
  const saved = drsRecipeCover(r.cover);
  if (saved) return saved;
  const base = batchBase(r);
  const preset = defaults.includes(base) && presetCoverColors[base.name];
  const brewer = brewerName(r);
  if (isEspresso(r)) return {icon:brewer.startsWith('Cafelat') ? 'robot' : 'flair', color:preset || 'amber'};
  const flat = /Orea|Wave/i.test(brewer);
  const color = collection.get(base)?.ice_g ? 'blue' : /Switch/i.test(brewer) ? 'rose' : flat ? 'iris' : 'mint';
  return {icon:flat ? 'flat' : 'cone', color:preset || color};
}

function brewerDrawing(device) {
  const coffee = (surface, base) => `<path class="ink" d="${surface}${base}Z"/><path class="surface" d="${surface}"/>`;
  const cup = '<path d="M47 98h44l-5 24H52ZM91 103h4q11 0 2 10h-8"/>' + coffee('M51 111h36','l-2 9H53');
  const lever = device === 'robot' ?
    '<path d="M43 69H32Q23 70 21 82L16 126M94 69H105Q114 70 116 82L121 126M8 128H130M50 28L36 24 6 62M87 28L101 24 131 62"/><path class="body" d="M46 69V43Q46 35 58 26C48 5 88 5 79 26Q91 35 91 43V69Z"/><circle cx="35" cy="45" r="9"/><path d="M35 45l3-4M54 69V80H83V69M83 75H122"/>' :
    '<path d="M10 128H109M17 126Q17 15 50 15Q79 15 129 51L125 58Q80 28 54 28Q29 28 27 126M54 23L68 38"/><path class="body" d="M53 39H85V71H53Z"/><path d="M31 70H91V81H47L31 76M48 51h42M58 81V85H80V81"/><circle cx="51" cy="33" r="9"/><path d="M51 33l3-3"/>';
  const cone = device === 'flat' ? 'M25 25H113L96 71H42Z' : 'M20 25H118L82 71H56Z';
  const carafe = '<path d="M23 72H115M47 73V83L29 113Q23 127 39 127H99Q115 127 109 113L91 83V73M94 85H106Q129 85 119 103L109 111"/>' +
    coffee('M39 104Q56 99 70 104T99 104','L106 116Q109 123 99 123H39Q29 123 32 116');
  const filter = `<path class="body" d="${cone}"/><path d="M36 29L58 65M58 29L66 66M80 29L73 66M101 29L81 65M46 18H93"/><path class="drop" d="M69 77v18"/>`;
  return `<svg class="brewer" viewBox="0 0 138 140" aria-hidden="true">${device === 'robot' || device === 'flair' ?
    lever + cup + '<path class="drop" d="M69 87v7"/>' : filter + carafe}</svg>`;
}

function coverScene(color) {
  const theme = drsCoverThemes[color].toLowerCase();
  const land = ['finca','cherries','rain'].includes(theme) ? icon(theme + '-land') : '';
  return `<span class="scene" aria-hidden="true">${land}${icon(theme)}</span>`;
}

function coverPicker(r) {
  const selected = coverFor(r);
  const names = {cone:'Cone dripper', flat:'Flat bottom', robot:'Cafelat Robot', flair:'Flair'};
  function group(key, label, options) {
    return `<fieldset><legend>${label}</legend><div class="choices">${options.map(value => {
      const title = names[value] || drsCoverThemes[value];
      return `<label class="${value}" title="${title}">
        <input type="radio" name="${key}" aria-label="${title}" value="${value}" ${value === selected[key] ? 'checked' : ''}>
        ${key === 'icon' ? brewerDrawing(value) : coverScene(value) + icon('check') + title}
      </label>`;
    }).join('')}</div></fieldset>`;
  }
  return `<div id="coverPicker" class="${selected.color}">
    ${group('icon','Device icon',drsCoverIcons)}${group('color','Cover',drsCoverColors)}
    ${onScale ? '' : '<label>Local photo<input id="photo" type="file" accept="image/*"></label>'}
  </div>`;
}

function bindCoverPicker(r) {
  const picker = $('coverPicker');
  const chosen = key => picker.querySelector('input[name="' + key + '"]:checked').value;
  const manual = new Set(r.cover ? ['icon','color'] : []);
  picker.onchange = event => {
    manual.add(event.target.name);
    picker.className = chosen('color');
  };
  $('brewer').oninput = event => {
    const suggested = coverFor({prep:{brewer:event.target.value}});
    for (const key of ['icon','color']) {
      if (!manual.has(key)) picker.querySelector('input[value="' + suggested[key] + '"]').checked = true;
    }
    picker.className = chosen('color');
  };
  return () => ({icon:chosen('icon'), color:chosen('color')});
}

function recipeArt(r, detail=false, index=0) {
  const espresso = isEspresso(r);
  const cover = coverFor(r);
  const plan = espresso ? espressoPace({},r.target_g,r.pace_s) : recipePlan(r);
  const end = espresso ? r.target_g : water(r);
  const timed = plan && plan.weight.at(-1)[1] === end;
  const points = timed ? plan.weight.map(([time,weight]) =>
    [6+268*time/plan.durationMs,96-86*weight/end]) : null;
  const path = points?.map(pair=>pair.map(value=>Number(value.toFixed(2))).join(',')).join(' ');
  const dots = path ? path.split(' ').map(pair=>{
    const [x,y] = pair.split(',');
    return `<circle cx="${x}" cy="${y}" r="3"/>`;
  }).join('') : '';
  const graph = path ? `<svg class="curve" viewBox="0 0 280 105" preserveAspectRatio="none" aria-hidden="true">
    <path class="grid" d="M6 10H274M6 39H274M6 67H274M6 96H274M6 10V96M73 10V96M140 10V96M207 10V96M274 10V96"/>
    <polygon points="6,96 ${path} 274,96"/>
    <polyline class="${espresso ? 'estimated' : 'timed'}" points="${path}"/>${dots}</svg>` : '';
  const time = espresso ? r.pace_s ? 'Est. ' + r.pace_s + ' s' : 'Manual' : recipeTime(r);
  const subject = espresso ? r.photo?.subject : collection.get(batchBase(r))?.photo?.subject;
  const image = onScale ? '' : `<span class="picture"><img draggable="false" alt="${detail ? esc(subject || r.name) : ''}" data-photo="${index}"></span>`;
  return `<span class="art ${cover.color}${detail ? ' detail' : ''}">
    ${image}${coverScene(cover.color)}<span class="plot${path ? '' : ' untimed'}">${brewerDrawing(cover.icon)}
      <span class="trace">${graph}<span class="axis"><b>${time}</b><b>${end} g</b></span></span>
    </span></span>`;
}
