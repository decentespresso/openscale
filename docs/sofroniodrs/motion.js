let selectedKey;

function placeCover(card, offset) {
  const depth = Math.abs(offset);
  if (depth >= 1.5) {
    if (card.dataset.slot !== 'off') card.dataset.slot = 'off';
    return;
  }
  const slot = depth <= .5 ? 'center' : offset < 0 ? 'left' : 'right';
  if (card.dataset.slot !== slot) card.dataset.slot = slot;
  const wing = Math.min(1, Math.max(0, depth * 2 - 1));
  card.style.setProperty('--offset', offset);
  card.style.setProperty('--wing', Math.sign(offset) * wing);
  card.style.setProperty('--depth', depth);
}

function bindCovers(recipes, openRecipe) {
  const covers = $('covers');
  const cards = [...covers.children];
  const buttons = cards.map(card => card.querySelector('.openCover'));
  const heart = heartButton();
  const count = cards.length;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let index = Math.max(0, recipes.findIndex(r => recipeKey(r) === selectedKey));
  let position = index, frame, drag, skipClick;

  function distance(i) {
    const delta = i - position;
    return count < 3 ? delta : delta - count * Math.round(delta / count);
  }

  function draw(value) {
    position = value;
    cards.forEach((card, i) => {
      const offset = distance(i);
      if (!onScale && Math.abs(offset) < 1.5) bindPhoto(card.querySelector('img'), recipes);
      placeCover(card, offset);
    });
  }

  function settle() {
    cancelAnimationFrame(frame);
    const delta = distance(index);
    if (reduced.matches || !delta || Math.abs(delta) > 2) return draw(index);
    const start = position;
    const began = performance.now();
    const duration = 320 * Math.min(1, Math.sqrt(Math.abs(delta)));
    function animate(now) {
      if (!covers.isConnected) return;
      const t = Math.max(0, (now - began) / duration);
      if (t >= 1) return draw(index);
      draw(start + delta * (1 - (1 - t) ** 3));
      frame = requestAnimationFrame(animate);
    }
    frame = requestAnimationFrame(animate);
  }

  function select(next, refocus = false) {
    index = ((next % count) + count) % count;
    settle();
    const r = recipes[index];
    selectedKey = recipeKey(r);
    $('picker').value = String(index);
    cards.forEach((card, i) => {
      const gap = Math.abs(i - index);
      card.inert = Math.min(gap, count - gap) > 1;
      card.setAttribute('aria-current', i === index);
      buttons[i].tabIndex = i === index ? 0 : -1;
    });
    setHeart(heart,r);
    cards[index].querySelector('.coverTitle').append(heart);
    if (refocus) buttons[index].focus({preventScroll:true});
    $('position').textContent = String(index + 1).padStart(2, '0') + ' / ' + String(count).padStart(2, '0');
    const espresso = isEspresso(r);
    $('plan').textContent = brewerName(r);
    const details = espresso ? [['Yield',r.target_g + ' g'],['Ratio','1:' + r.settings.ratio]] :
      [[iceLabel(guideFor(r)) ? 'Hot water' : 'Water',water(r) + ' g'],['Time',recipeTime(r)]];
    const metric = (label,value) => `<span><small>${label}</small><b>${value}</b></span>`;
    const dose = metric('Dose',recipeDose(r) + ' g');
    const rule = sizeRule(batchBase(r));
    const control = rule ? `<button id="quickSize" type="button" aria-haspopup="dialog"
      title="${sizeAction(rule)}: ${doseSummary(rule)}">${icon('settings-2')}${dose}</button>` : dose;
    $('totals').innerHTML = control + details.map(([label,value]) => metric(label,value)).join('');
    if (rule) click('quickSize', () => openRecipe(r,true));
  }

  buttons.forEach((button, i) => button.onclick = event => {
    if (event.detail && skipClick) return;
    if (index !== i) select(i, !event.detail);
    else if (!event.detail || cards[i].dataset.slot === 'center') openRecipe(recipes[i]);
  });
  click('prepare', () => openRecipe(recipes[index]));
  $('picker').onchange = event => select(Number(event.target.value));
  click('prev', () => select(index - 1));
  click('nextRecipe', () => select(index + 1));
  covers.onkeydown = event => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    select(index + (event.key === 'ArrowLeft' ? -1 : 1), true);
  };
  covers.onpointerdown = event => {
    if (!event.isPrimary || event.button || event.target.closest('.heart')) return;
    skipClick = false;
    const card = event.target.closest('.recipe');
    drag = {start:event.clientX, id:event.pointerId, time:event.timeStamp, card};
  };
  covers.onpointermove = event => {
    if (drag?.id !== event.pointerId) return;
    const dx = event.clientX - drag.start;
    if (!skipClick) {
      if (Math.abs(dx) < 6) return;
      skipClick = true;
      cancelAnimationFrame(frame);
      drag.origin = position;
      drag.step = cards[index].offsetWidth * getComputedStyle(covers).getPropertyValue('--stride');
      covers.setPointerCapture(drag.id);
      covers.classList.add('dragging');
    }
    const next = drag.origin - dx / drag.step;
    draw(count < 3 ? Math.min(count - 1, Math.max(0, next)) : next);
  };
  function release(event) {
    if (drag?.id !== event.pointerId) return;
    const {start, time, origin, card} = drag;
    drag = null;
    if (!skipClick && event.type === 'pointerup' && event.pointerType === 'touch' &&
        card && card !== cards[index] && card.contains(event.target)) {
      skipClick = true;
      select(Number(card.dataset.i));
    }
    if (origin === undefined) return;
    covers.classList.remove('dragging');
    if (event.type !== 'pointerup') return settle();
    const dx = start - event.clientX;
    const flick = Math.abs(dx) > 24 && Math.abs(dx) > .45 * (event.timeStamp - time);
    const move = position - origin;
    const target = Math.round(origin);
    const next = Math.abs(move) >= .5 ? Math.round(position) :
      Math.abs(move) > .22 || flick ? target + Math.sign(move) : target;
    select(next);
  }
  covers.onpointerup = covers.onpointercancel = release;
  covers.onlostpointercapture = event => {
    if (event.target === covers) release(event);
  };
  select(index);
}

function glass(espresso, key) {
  const vessel = espresso ? 'M33 67H107L100 112Q99 119 92 119H48Q41 119 40 112Z' :
    'M49 73H91L108 105Q114 119 99 119H41Q26 119 32 105Z';
  return `<svg class="glass" viewBox="0 0 140 140" aria-hidden="true">
    <defs>
      <clipPath id="cup-${key}"><path d="${vessel}"/></clipPath>
      <linearGradient id="coffee-${key}" x1="0" x2="0" y1="0" y2="1">
        <stop stop-color="#f8be68"/><stop offset=".18" stop-color="#cc6a27"/><stop offset="1" stop-color="#5a2918"/>
      </linearGradient>
    </defs>
    <g class="hardware">
    ${espresso ? `<path d="M37 9H103V26Q103 32 98 32H42Q37 32 37 26Z"/>
      <path d="M104 17H136V25H104M45 32V38H95V32M60 38V43M80 38V43"/>
      <path class="stream" d="M60 43V117M80 43V117"/>
      <path d="M107 74H115C136 74 119 104 102 104"/>` :
      `<path class="stream" d="M70 1V27M70 59V116"/>
      <path d="M26 27H114L83 59H57ZM43 29L61 57M97 29L79 57M62 29L67 57M78 29L73 57"/>
      <path d="M34 59H106M49 59V72L38 66M91 59V73M94 73H106C126 73 127 95 108 99"/>`}
    </g>
    <g clip-path="url(#cup-${key})" stroke="none">
      <path d="${vessel}" fill="currentColor" opacity=".08"/>
      <g class="liquid">
        <path d="M0 0H140V65H0Z" fill="url(#coffee-${key})"/>
        <path class="wave" d="M0 0q12-5 24 0t24 0t24 0t24 0t24 0t24 0t24 0t24 0V4H0Z" fill="#ffce87"/>
      </g>
    </g>
    <path d="${vessel}"/><path d="M53 109H61M50 101H58M47 93H55" opacity=".7"/>
    <path d="M20 126H120M27 132H113" class="base"/>
  </svg>`;
}

function mountGauge(f) {
  $('instrument').dataset.phase = 'preparing';
  delete $('livePace').dataset.step;
  $('instrument').toggleAttribute('data-espresso', !!f.mode);
  $('vessel').innerHTML = glass(f.mode, 'live');
  const count = current.recipe?.steps.length || (!f.mode && f.guide && f.count) || 1;
  $('progress').innerHTML = '<i></i>'.repeat(count);
}

function valveTime(step) {
  return step.cue === 'Close, then pour' && step.seconds && drsRecipeStepPace(step) > 2 ? 2 : 0;
}

function stepPreview(step) {
  if (!step) return 'Drawdown';
  if (!step.target_dg) {
    if (step.cue === 'Leave open') return 'Wait with valve open';
    if (step.cue === 'Keep closed') return 'Wait with valve closed';
    return step.cue || 'Wait';
  }
  const target = step.target_dg / 10 + ' g';
  if (valveTime(step)) return 'Close valve, pour to ' + target;
  return step.cue && step.cue !== 'Pour' ? step.cue + ' · ' + target : 'Pour to ' + target;
}

function showGuide(f, recipe, step, weight, flow, closing) {
  const next = recipe.steps[f.step];
  const pace = drsRecipeStepPace(step);
  const rest = pace ? step.seconds - pace : 0;
  const remaining = f.remaining / 1000;
  const reached = f.phase === 2 && step.target_dg &&
    (current?.reachedStep === f.step || f.reached || f.over || weight >= step.target_dg / 10);
  const waiting = !step.target_dg || reached || (rest > 0 && remaining <= rest);
  const pauseNext = !waiting && !closing && rest > 0;
  const valve = valveTime(step);
  const duration = closing ? pace - valve : pauseNext ? rest : next?.seconds && (drsRecipeStepPace(next) || next.seconds);
  const left = closing ? remaining - step.seconds + valve : pauseNext ? remaining - rest : remaining;
  const pour = 'Pour to ' + step.target_dg / 10 + ' g';
  const action = closing ? 'Close the valve' : waiting ? step.target_dg ? 'Wait' : stepPreview(step) : pour;
  const goal = f.target || recipe.steps.slice(0,f.step).findLast(s=>s.target_dg).target_dg / 10;
  const target = 'Target ' + goal.toFixed(1) + ' g';
  const hint = step.cue === 'Open: pour half' ? 'Keep the valve open' :
    valve ? 'Keep the valve closed' : step.cue;
  $('stepLabel').textContent = 'Step ' + f.step + ' of ' + recipe.steps.length;
  if ($('cue').textContent !== action) $('cue').textContent = action;
  $('detail').textContent = closing ? 'Hold for ' + valve + ' seconds' : !waiting && hint && hint !== 'Pour' ? hint : target;
  $('countdown').textContent = left > 0 ? clock(Math.ceil(left)) : '';
  $('next').textContent = closing ? pour : pauseNext ? 'Wait' : stepPreview(next);
  $('nextTime').textContent = duration ? clock(duration) : '';
  $('deltaLabel').textContent = weight > goal ? 'Over · g' : 'To target · g';
  $('delta').textContent = Math.abs(goal - weight).toFixed(1);
  if (f.phase === 0) {
    showPaceBar(0,flow,f.start === 1 ? 'Taring' : 'Ready','Awaiting flow');
    return;
  }
  if (connected && live) {
    if (reached) {
      current.reachedStep = f.step;
      brewAids.cue('reached:' + f.step,true);
    } else {
      const alreadyWaiting = f.guide === 5 && current.reachedStep === f.step - 1 && (!step.cue || step.cue === 'Wait');
      brewAids.cue(closing ? 'valve' : f.step,closing || f.guide === 5,alreadyWaiting);
    }
  }
  if (f.status && !waiting && !closing && $('livePace').dataset.step === String(f.step)) return;
  $('livePace').dataset.step = f.step;
  const rate = closing || waiting ? 0 : pourRate(f,recipe);
  const status = reached ? 'Reached' : step.cue === 'Steep closed' ? 'Steeping' :
    closing || waiting ? 'Waiting' : !step.seconds ? 'By weight' : 'Pour';
  const liveFlow = f.sample_ms != null ? flow : null;
  showPaceBar(rate,liveFlow,status,waiting || closing ? 'No pouring' : pace && step.seconds ? 'Awaiting flow' : 'No pace target');
}

function showPracticePace(f, flow, recent) {
  if (f.phase !== 2 || !f.trun) return showPaceBar(0,flow,'Ready','Awaiting flow');
  if (f.status && recent) return;
  const measured = recent && f.sample_ms != null ? flow : null;
  showPaceBar(targets.flow.target,measured,null,null,targets.flow.tolerance);
}

function showPaceBar(rate, flow, status, goal='No pouring', margin=rate*brewAids.tolerance) {
  const state = brewAids.pace(flow == null ? 0 : rate,flow,margin);
  const bar = $('livePace');
  $('paceTrack').hidden = !rate;
  $('paceTrack').firstElementChild.hidden = flow == null;
  if (bar.dataset.pace !== state) {
    bar.dataset.pace = state;
    if (state !== 'hold') {
      $('paceStatus').innerHTML = state === 'slow' ? icon('chevrons-up') + 'Too slow' :
        state === 'fast' ? icon('chevrons-down') + 'Too fast' : icon('circle-check') + 'On pace';
    }
  }
  if (state === 'hold') {
    const label = rate ? 'No data' : status;
    if ($('paceStatus').textContent !== label) $('paceStatus').textContent = label;
  } else {
    const position = 50 + (flow-rate)/margin*14;
    $('paceTrack').style.setProperty('--pos',Math.min(98,Math.max(2,position)) + '%');
  }
  $('paceGoal').textContent = rate ? 'Target ' + rate.toFixed(1) + ' g/s' : goal;
}

function advanceGauge(f, target, done, step) {
  const stage = $('instrument');
  stage.style.setProperty('--cadence', (done ? 0 : f.interval ?? 100) + 'ms');
  const phase = done ? 'result' : f.phase === 2 ? 'running' : 'preparing';
  const pouring = !done && connected && f.trun && f.flow > 0.15;
  stage.classList.toggle('pouring', Boolean(pouring));
  if (phase !== stage.dataset.phase) stage.dataset.phase = phase;
  const goal = current.recipe ? water(current.recipe) : current.reference?.shot.result.weight_g || target;
  const level = Math.max(0, Math.min(1, f.weight / (goal || (f.mode ? 40 : 300))));
  $('vessel').style.setProperty('--fill', (119 - level * (f.mode ? 50 : 44)) + 'px');
  $('vessel').style.setProperty('--stream', Math.max(1.6, Math.min(6, f.flow / 2)) + 'px');
  const progress = $('progress');
  const finishedPlan = f.guide === 6 || (done && current.recipe && f.weight >= goal - 2);
  const fraction = practice ? 1 - Math.abs(f.flow - targets.flow.target) / targets.flow.target :
    step?.seconds ? 1 - f.remaining / (1000 * step.seconds) :
    f.target && f.step ? f.weight / f.target : goal ? level : 0;
  const active = f.step || 1;
  [...progress.children].forEach((part, i) => {
    const value = finishedPlan || i + 1 < active ? 1 : i + 1 === active ? fraction : 0;
    part.style.setProperty('--portion', Math.min(1, Math.max(0, value)));
  });
  const key = phase + ':' + f.step + ':' + f.guide;
  if (stage.dataset.step === key) return;
  stage.dataset.step = key;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!reduce) $('cue').animate([{opacity:0,transform:'translateY(7px)'},{opacity:1,transform:'none'}],{duration:280});
  $('sequence').querySelectorAll('li').forEach((li, i) => {
    const active = !done && f.step === i + 1;
    li.classList.toggle('active', active);
    li.classList.toggle('past', finishedPlan || i + 1 < f.step);
    if (active) li.scrollIntoView({block:'nearest',behavior:reduce ? 'instant' : 'smooth'});
  });
}
