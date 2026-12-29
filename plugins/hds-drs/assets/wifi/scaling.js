const sizeLabels = { published:'Published sizes', method:'Method-based estimate', strength:'Strength only' };
const sizeAction = rule => rule[0] === 'strength' ? 'Adjust strength' : 'Scale recipe';
const strengthAdvice = {
  'Switch on Ice': {hint:'Kurasu suggests 20 g for older beans. The hot water and ice stay the same.'},
  'Z1 Easy Does It': {
    grind:'Coarser by 2 clicks (C40: 24-28 clicks)',
    hint:'For more fermented coffees, try 18 g with a coarser grind. Keep the same five pours.'
  },
  'Z1 Lazy Sunday': {
    grind:'Coarser than the 15 g medium grind',
    hint:'For 17 g, grind coarser. Keep the same three pours.'
  }
};
const batchBases = new WeakMap();
const batchBase = r => batchBases.get(r) || r;
const sizeKey = base => 'sofronio.size/v1:' + base.name;
const tabSizes = new Map();
const onyxCones = {
  180: {coffee:'Framily', grind:740, temperature:95.6, drain:'3:50',
    starts:[0,30,60,90], targets:[40,120,200,280]},
  200: {coffee:'Seasonal East Africa', grind:646, temperature:94.4, drain:'3:10',
    starts:[0,30,70,105], targets:[50,120,220,300]},
  250: {coffee:'Geometry', grind:725, temperature:96.1, drain:'3:35',
    starts:[0,30,45,65,90,120], targets:[50,160,220,280,340,400]}
};
const sizeRules = {
  'Hoffmann 1-Cup': ['method',[120,150,180]],
  'Kasuya 4:6': ['method',[160,200,240]],
  'Howell V60': ['strength',[],[250,280]],
  'Spiral 350': ['strength',[],[200,270]],
  'Origami Cone': ['published',[150,180,200,250],null,['Tropical Weather','Framily','East Africa','Geometry']],
  'Chemex 3-Cup': ['strength',[],[250,280]],
  'Chemex for Two': ['published',[260,520],[[250,280],[500,570]],['One cup','Two cups']],
  'V60 for Two': ['method',[240,270,300]],
  'Switch Hybrid': ['published',[200,300,450],[[150,250]],['Standard','Medium','XL']],
  'Flash Brew': ['method',[240,300]],
  'Orea V3 Wide': ['method',[100,110,120]],
  'Orea V3 Ice': ['method',[135,180]],
  'Orea V4 Easy': ['published',[160,250],null,['Easy Does It','Easy for Two']],
  'Z1 Dara': ['published',[120,180]],
  'Z1 Easy Does It': ['strength',[160,180]],
  'Z1 Lazy Sunday': ['strength',[150,170]],
  'V60 Show Horse': ['method',[120,150,180]],
  'V60 Drip-Assist': ['method',[170,190,210]],
  'Melodrip Clean': ['method',[120,150,180]],
  'Switch on Ice': ['strength',[150,200],null,['Original','Older beans']],
  'Kyoto Flash': ['published',[150,160],null,['Kenya / Brazil','Kosuke']],
  'Kurasu Wave': ['method',[120,135,150]],
  'Hasami 101': ['method',[120,135,150]],
  'B75 Quick Flow': ['method',[120,150,180,210]],
  'FLO Light': ['method',[105,120,135]],
  'April 60-40': ['method',[117,130,143]],
  'Torch Donut': ['strength',[],[180,190]],
  'Lazy Kono': ['method',[128,144,160]],
  'Orea O2 for Two': ['method',[180,210,240]],
  'Big Boy Litre': ['published',[400,600,700],null,['Base','Litre','Pulse']],
  'Stagg XF Batch': ['published',[400,450]],
  'Stagg X Nest': ['method',[],[220,260]],
  'Chemex Kone': ['method',[400,500]],
  'Pulsar Low Bed': ['method',[],[200,300]],
  'Tricolate 1:20': ['method',[],[180,220]],
  'Ceado Hoop': ['strength',[],[180,200]],
  'Nel Light': ['published',[130,260],null,['One cup','Two cups']]
};

function sizeRule(base) {
  return pourGuides.has(base) ? sizeRules[base.name] : undefined;
}

function preferredSize(base) {
  const rule = sizeRule(base);
  if (!rule) return base;
  if (tabSizes.has(base)) return tabSizes.get(base);
  let dose;
  try { dose = JSON.parse(localStorage.getItem(sizeKey(base))); } catch { return base; }
  return sizeIndex(rule,dose) < 0 ? base : sizedRecipe(base,dose);
}

function rememberSize(base,draft) {
  try {
    if (draft === base) localStorage.removeItem(sizeKey(base));
    else localStorage.setItem(sizeKey(base),String(draft.dose_dg));
    tabSizes.delete(base);
  } catch {
    tabSizes.set(base,draft);
    notify('Recipe size changed in this tab only.');
  }
}

function sizeRange([,sizes,limits], index) {
  return sizes.length ? limits?.[index] : limits;
}

function doseBands(rule) {
  const sizes = rule[1];
  return sizes.length ? sizes.map((d,i) => sizeRange(rule,i) || [d,d]) : [sizeRange(rule,0)];
}

function doseSummary(rule) {
  return doseBands(rule).map(([min,max]) => min === max ? min/10 : min/10 + '\u2013' + max/10).join(' / ') + ' g';
}

function sizeIndex(rule, dose) {
  if (!rule || !Number.isInteger(dose)) return -1;
  return doseBands(rule).findIndex(([min,max,step=1]) => dose >= min && dose <= max && (dose-min) % step === 0);
}

function switchBatch(base, dose) {
  const [close,open] = dose === 300 ? [60,150] : dose === 450 ? [90,165] : [45,120];
  const valve = valveTime(base.steps[2]);
  const first = Math.round(base.steps[0].seconds*dose/base.dose_dg);
  const second = valve + Math.round((base.steps[2].seconds-valve)*dose/base.dose_dg);
  const seconds = [first,close-first,second,open-close-second,base.steps[4].seconds];
  return {
    prep:dose === 450 ? {...base.prep,brewer:'Hario Switch 03'} : base.prep,
    steps:base.steps.map((s,i) => ({...s,seconds:seconds[i],target_dg:s.target_dg*dose/base.dose_dg})),
    notes:(dose === 450 ? 'Switch 03 only. ' : '') + 'Start open. Close at ' + clock(close) +
      ', pour the second half, then reopen at ' + clock(open) + ' and let drain. Pour speeds are suggestions.'
  };
}

function origamiBatch(base,dose) {
  const {coffee,grind,temperature,drain,starts,targets} = onyxCones[dose];
  const steps = targets.flatMap((grams,i) => {
    const duration = (grams - (targets[i-1] || 0))/5;
    const gap = i === targets.length-1 ? duration : starts[i+1]-starts[i];
    const seconds = Math.min(duration,gap);
    const pour = {target_dg:grams*10,seconds,cue:i ? 'Spiral' : 'Bloom'};
    return gap > seconds ? [pour,{target_dg:0,seconds:gap-seconds}] : [pour];
  });
  return {
    name:'Origami ' + (dose === 200 ? 'E Africa' : coffee),
    prep:{...base.prep,grind:grind+' microns',temperature_c:temperature},steps,
    notes:'Onyx ' + coffee + '. Use Hario cone paper. Bloom, then pour in spirals. ' +
      (dose === 250 ? 'Use a large dripper. Pour briskly at 0:30. ' : '') +
      'Aim for drawdown at ' + drain + '. Pour speeds are suggestions.'
  };
}

function oreaBatch(base,dose) {
  const [name,targets,starts,grind,temperature,flow] = dose === 250 ?
    ['Easy for Two',[100,175,250,325,400],[0,40,85,120,165],'Coarse (C40: 24-28 clicks)',94,5] : dose === 400 ?
    ['Big Boy Base',[100,350,600],[0,45,120],'Coarse (C40: 24-28 clicks)',92,6] :
    ['Big Boy Pulse',[160,410,660,910,1160],[0,60,120,180,240],'Coarse+ (C40: 28-32 clicks)',94,6];
  const steps = targets.flatMap((grams,i) => {
    const seconds = Math.round((grams - (targets[i-1] || 0))/flow);
    const last = i === targets.length-1;
    const cue = last ? base.steps.at(-1).cue : base.steps[i ? 2 : 0].cue;
    const pour = {target_dg:grams*10,seconds,cue};
    return last ? [pour] : [pour,{target_dg:0,seconds:starts[i+1]-starts[i]-seconds,cue:'Watch the bed'}];
  });
  return {name,steps,prep:{...base.prep,grind,temperature_c:temperature},
    notes:'Pour as the water nears the bed. The starts are approximate. ' +
      (dose === 250 ? 'Wet flat paper with cold water. Do not preheat. Aim for 3:30-4:00.' : 'Use a large server and Big Boy Wave paper. Check the total load against your scale limit.')};
}

function batchChanges(base,dose) {
  const steps = base.steps.map(s => ({...s,target_dg:Math.round(s.target_dg*dose/base.dose_dg)}));
  const target = Math.max(...steps.map(s => s.target_dg));
  function pace(index,flow,keepStart=true) {
    const step = steps[index];
    const previous = steps.slice(0,index).findLast(s => s.target_dg)?.target_dg || 0;
    const seconds = Math.round((step.target_dg-previous)/(10*flow));
    const hold = steps[index+1];
    if (keepStart && hold && !hold.target_dg) hold.seconds += step.seconds-seconds;
    step.seconds = seconds;
  }
  switch (base.name) {
    case 'Origami Cone': return origamiBatch(base,dose);
    case 'Kyoto Flash':
      return {
        prep:{...base.prep,grind:'Medium-fine',temperature_c:91},
        steps:base.steps.map((s,i) => ({...s,seconds:[10,30,10,20,10][i]})),
        notes:'For a light roast, try a V60 with cone paper. Add 70 g ice before tare. Pour for 10 s each time, gently on the last pour. Aim for drawdown at 2:10. Stir until the ice melts.'
      };
    case 'Switch Hybrid': return switchBatch(base,dose);
    case 'Orea V4 Easy':
    case 'Big Boy Litre': return oreaBatch(base,dose);
    case 'Chemex for Two':
      if (dose >= 500) return {};
      return {name:'Chemex for One',steps:base.steps.map((s,i) => ({...s,seconds:i%2 ? 40 : 20,target_dg:s.target_dg/2})),
        notes:'Use folded paper in a six-cup Chemex. Pour 130 g on the minute three times. Allow 3:30-4:00 overall.'};
    case 'Orea V3 Wide':
    case 'Orea V3 Ice':
    case 'Z1 Dara':
    case 'Flash Brew':
    case 'Stagg X Nest':
      steps.forEach((s,i) => { if (s.target_dg) pace(i,5); });
      if (base.name === 'Flash Brew') {
        steps.at(-1).cue = 'Last 28 g';
        return {steps,notes:'Rinse the paper and empty the server. Add 132 g ice before tare. Pour in circles, waiting for the water level to drop about 1 cm between pours. Swirl to chill.'};
      }
      if (base.name === 'Orea V3 Ice') return {steps,notes:'Add 105 g ice before tare. Pour four equal gentle spirals. Stir after drawdown.'};
      break;
    case 'Stagg XF Batch':
      return {
        prep:{...base.prep,grind:'Medium-fine'},
        steps:[{target_dg:800,seconds:0,pace_s:16,cue:'Wet all grounds'},steps[1],
          ...Array.from({length:10},(_,i)=>({target_dg:800+520*(i+1),seconds:0,pace_s:10,cue:'Pulse 52 g'}))],
        notes:'Use tall XF paper and a large server. After the 80 g bloom, wait 30 s. Pour ten 52 g pulses, letting the level fall as needed. Fellow recommends 40-60 g per pulse. Paces are estimates.'
      };
    case 'Chemex Kone':
      return {steps:[{...steps[0],seconds:0,pace_s:16},steps[1],{...steps[2],seconds:0,pace_s:108}],
        notes:'Use the metal Kone without paper. Bloom with 80 g and rest 40 s. Pour mostly in the centre, pausing when the bed rises and resuming as it drops. Let the fines settle before serving.'};
    case 'V60 Show Horse':
      pace(4,1.5);
      return {steps,notes:'Bloom with four times the dose. Pour firmly to halfway. Drain fully before the gentle finish at about 1.5 g/s.'};
    case 'V60 Drip-Assist':
      steps[0].target_dg = 600;
      steps[2].target_dg = Math.round(target/2);
      pace(2,3);
      pace(3,3.75);
      return {steps,notes:'Bloom in the inner ring. Stay inside to halfway, then use the outer ring. Keep below the overflow lip.'};
    case 'Melodrip Clean':
      pace(0,4,false);
      for (const i of [3,5,7]) pace(i,5,false);
      break;
    case 'Kurasu Wave':
      steps[4].cue = 'Final circles';
      return {steps,notes:'Bloom with twice the dose. Reach 60% in the next 30 s pour. Start the final 40% at 1:45.'};
    case 'B75 Quick Flow':
      return {steps,notes:(dose >= 180 ? 'Use tall Kalita 185 paper. Leave room at the rim. ' : '') +
        'Pour to halfway by 1:00. From 1:15 to 1:45 pour in small circles.'};
    case 'FLO Light':
      return {steps,notes:'Use the Medium disc and Wave paper. Vary height for the 20% bloom. Pour 40% twice in low circles.'};
    case 'April 60-40':
      steps[0].cue = steps[2].cue = target*3/100 + ' circle, ' + target/50 + ' centre';
      return {steps,notes:'Switch from circles to centre at ' + target*3/100 + ' g and ' + target*8/100 + ' g without stopping.'};
    case 'Lazy Kono':
      return {steps,notes:'Pour gently. Wait for the bed to reappear before the last pour, then swirl once.'};
    case 'Orea O2 for Two':
      pace(0,5);
      pace(2,3);
      break;
    case 'Pulsar Low Bed':
      return {steps:[{...steps[0],pace_s:0},steps[1],{target_dg:target,seconds:0,cue:'Open, pulse at 1 cm'}],
        notes:'Start open and close at the first drips. Swirl gently. Reopen at 1:00 and pulse through the cap until the target. Keep 1 cm above the bed.'};
    case 'Nel Light':
      return {steps,notes:'Use a supported cloth filter. Double the coffee and water. Keep the bed level as the drips turn steady. Two-cup times are estimates.'};
  }
  return {steps};
}

function strengthChanges(base) {
  const grind = strengthAdvice[base.name]?.grind;
  return grind ? {prep:{...base.prep,grind}} : {};
}

function sizedRecipe(base,dose) {
  const rule = sizeRule(base);
  if (sizeIndex(rule,dose) < 0) throw new Error('Unsupported recipe size.');
  if (dose === base.dose_dg) return base;
  const changes = rule[0] === 'strength' ? strengthChanges(base) : batchChanges(base,dose);
  const notes = (rule[0] === 'method' ? 'Method-based estimate. ' : '') + (changes.notes || base.notes);
  const draft = validateDrsRecipe({...base,...changes,dose_dg:dose,guide:base.name,notes,
    timing:drsRecipeTiming(changes.steps || base.steps)});
  batchBases.set(draft,base);
  return draft;
}

const sizeOptions = new WeakMap();
function recipeSizes(recipe) {
  const base = batchBase(recipe);
  const rule = sizeRule(base);
  if (!rule) return [recipe];
  if (!sizeOptions.has(base)) {
    const options = [base];
    for (const [min,max,step=1] of doseBands(rule)) {
      for (let d=min;d<=max;d+=step) {
        if (d !== base.dose_dg) options.push(sizedRecipe(base,d));
      }
    }
    sizeOptions.set(base,options);
  }
  return sizeOptions.get(base);
}

function batchRows(recipe) {
  let total = 0, previous = 0, count = 0;
  const name = recipe.name;
  const row = (label,start,add='',goal='') =>
    `<tr><td>${label}</td><td>${start}</td><td>${add}</td><td>${goal}</td></tr>`;
  return recipe.steps.map((step,i) => {
    const start = total;
    total += step.seconds;
    if (!step.target_dg) return step.cue === 'Open valve now' ? row('Open valve',clock(start)) : '';
    const valve = valveTime(step);
    const add = (step.target_dg-previous)/10;
    previous = step.target_dg;
    let label = 'Pour ' + (++count);
    if (name === 'Switch Hybrid') label = valve ? 'Pour (closed)' : 'Pour (open)';
    if (name === 'Switch on Ice') label = 'Pour (closed)';
    if (name === 'Pulsar Low Bed') label = !i ? 'Bloom' : i === 2 ? 'Open, pulse' : 'Pulse';
    if (name === 'Ceado Hoop') label = i ? 'Faster' : 'Slow start';
    if (name === 'V60 Drip-Assist') label = i === 3 ? 'Outer ring' : 'Inner ring';
    let at = clock(start+valve);
    if (recipe.timing === 'weight') {
      label = !i ? 'Bloom' : name === 'Stagg XF Batch' ? 'Pulse ' + (count-1) : 'Pour';
      if (i) at = recipe.steps[i-1].seconds ? 'After ' + recipe.steps[i-1].seconds + ' s rest' : 'By weight';
    }
    if (name === 'Tricolate 1:20' && i === 4 || name === 'Melodrip Clean' && i >= 5 ||
        name === 'Pulsar Low Bed' && i > 2) at = '1 cm';
    if (name === 'V60 Show Horse' && i === 4) at = 'Drained';
    if (name === 'Stagg X Nest' && i >= 4) at = '2.5 cm';
    if (name === 'Lazy Kono' && i === 4) at = 'Bed visible';
    if (name === 'V60 for Two' && i >= 4) at = '~' + at;
    return (valve ? row('Close valve',clock(start)) : '') + row(label,at,add+' g',previous/10+' g');
  }).join('');
}

function batchDialog(base,current,apply,initialDose=current.dose_dg) {
  if (busy || live) return;
  const rule = sizeRule(base);
  const [kind,sizes,,names] = rule;
  const hybrid = base.name === 'Switch Hybrid';
  const iced = iceLabel(guideFor(base));
  const options = sizes.map((dose,i) => {
    const range = sizeRange(rule,i);
    const grams = range ? range[0]/10 + '&ndash;' + range[1]/10 : dose/10;
    const gramsWater = water(sizedRecipe(base,dose));
    const subtitle = names ? grams + ' g' + (range ? '' : ' / ' + gramsWater + ' g') :
      gramsWater + (iced ? ' g hot' : ' g water');
    return `<button type="button">${names ? names[i] : grams+' g coffee'}<span>${subtitle}</span></button>`;
  }).join('');
  modal(base.name, `<section id="batch">
    <div class="spread"><b>${sizeLabels[kind]}</b><span>Original: ${recipeDose(base)} g / ${water(base)} g</span></div>
    <div id="sizes" role="group" aria-label="Recipe sizes" ${sizes.length ? '' : 'hidden'}>${options}</div>
    <div class="batchFacts">
      <div><label id="doseLabel"></label><div id="doseAdjust">
        ${action('lessDose','minus','Less coffee')}<input type="number" inputmode="decimal" id="batchDose" required>
        ${action('moreDose','plus','More coffee')}</div><output id="batchFixed"></output></div>
      <div><label for="batchWater">${iced ? 'Hot water' : 'Water'} (g)</label><output id="batchWater"></output></div>
      <div><label for="batchRatio">${iced ? 'Hot ratio' : 'Ratio'}</label><output id="batchRatio"></output></div>
    </div>
    ${hybrid ? '<label class="spread">Brewer<select id="switchSize"><option>Switch 02</option><option>Switch 03</option></select></label>' : ''}
    <div id="batchPrep"></div>
    <table><thead><tr><th>Action</th><th>Start</th><th>Add</th><th>Pour to</th></tr></thead><tbody id="batchRows"></tbody></table>
    <p id="batchHint" role="status"></p>
    <div class="tools">${action('originalSize','rotate-ccw','Original',true)}${action('applySize','check','Apply',true)}</div>
  </section>`);
  const field = $('batchDose');
  const buttons = [...$('sizes').children];
  const brewer = $('switchSize');
  if (brewer && current.dose_dg === 450) brewer.selectedIndex = 1;
  let index;

  function preview() {
    const dose = field.disabled ? sizes[index] : drsRecipeDecigrams(field.value);
    $('lessDose').disabled = field.valueAsNumber <= +field.min;
    $('moreDose').disabled = field.valueAsNumber >= +field.max;
    $('error').textContent = '';
    $('applySize').disabled = true;
    if ((!field.disabled && !field.validity.valid) || sizeIndex(rule,dose) !== index) {
      $('batchRows').replaceChildren();
      $('batchWater').textContent = $('batchRatio').textContent = '-';
      $('batchHint').textContent = 'Choose ' + field.min + ' to ' + field.max + ' g in ' + field.step + ' g steps.';
      return;
    }
    const draft = sizedRecipe(base,dose);
    $('batchWater').textContent = water(draft);
    $('batchRatio').textContent = '1:' + Number((water(draft)/recipeDose(draft)).toFixed(2));
    $('batchRows').innerHTML = batchRows(draft);
    $('batchPrep').textContent = hybrid ? '' : [iceLabel(guideFor(draft)),draft.prep.grind,
      draft.prep.temperature_c && draft.prep.temperature_c+'\u00b0C'].filter(Boolean).join(' / ');
    $('batchHint').textContent = kind === 'strength' ?
      strengthAdvice[base.name]?.hint || 'Only the coffee dose changes. Water and pour timing stay the same.' :
      draft.notes?.replace(/^Method-based estimate\. /,'') || '';
    if (brewer && dose === 450 && !brewer.selectedIndex) {
      $('batchHint').textContent = 'XL requires a Switch 03. Choose a smaller batch or change the brewer.';
      return;
    }
    $('applySize').disabled = false;
    return draft;
  }

  function choose(dose) {
    index = sizeIndex(rule,dose);
    const range = sizeRange(rule,index);
    buttons.forEach((button,i) => button.setAttribute('aria-pressed',i === index));
    field.disabled = $('doseAdjust').hidden = !range;
    $('doseLabel').htmlFor = range ? 'batchDose' : 'batchFixed';
    $('doseLabel').textContent = range ? 'Coffee (' + range[0]/10 + '\u2013' + range[1]/10 + ' g)' : 'Coffee (g)';
    $('batchFixed').hidden = !!range;
    $('batchFixed').textContent = dose/10;
    field.value = dose/10;
    if (range) {
      field.min = range[0]/10;
      field.max = range[1]/10;
      field.step = (range[2] || 1)/10;
    }
    preview();
  }

  function adjust(change) {
    const n = Number.isFinite(field.valueAsNumber) ? field.valueAsNumber+change : +field.min;
    field.value = Math.max(+field.min,Math.min(+field.max,n)).toFixed(1);
    preview();
  }
  buttons.forEach((button,i) => button.onclick = () => choose(sizes[i]));
  field.oninput = preview;
  if (brewer) brewer.onchange = preview;
  click('lessDose', () => adjust(-1));
  click('moreDose', () => adjust(1));
  click('originalSize', () => choose(base.dose_dg));
  click('applySize', () => {
    const draft = preview();
    if (!draft || busy || live) return;
    $('dialog').close();
    rememberSize(base,draft);
    apply(draft);
    $('sizeRecipe').focus({preventScroll:true});
  });
  choose(initialDose);
}
