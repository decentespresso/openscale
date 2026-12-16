function drsMatchRecipePrep(guide, recipes, deviceSteps, knownFactory) {
  if (!Number.isFinite(guide.dose_g)) return null;
  const dose_dg = Math.round(guide.dose_g * 10);
  const preset = drsRecipePresets.find(recipe => recipe.name === guide.name);
  const candidates = [preset, ...recipes.filter(recipe => recipe.name === guide.name)]
    .filter(recipe => recipe?.dose_dg === dose_dg && recipe.steps.length === guide.count);
  if (!deviceSteps) return knownFactory && candidates.includes(preset) ? preset : null;
  const steps = drsReadRecipePlanSteps({ name: guide.name, dose_dg, steps: deviceSteps });
  if (!steps || steps.length !== guide.count) return null;
  const matches = candidates.filter(recipe => steps.every((step, index) => {
    const candidate = recipe.steps[index];
    return step.target_dg === candidate.target_dg && step.seconds === candidate.seconds &&
      drsRecipeStepPace(step) === drsRecipeStepPace(candidate);
  }));
  return matches.length === 1 && (matches[0] !== preset || knownFactory) ? matches[0] : null;
}

function makeDrsRecipeGuide(send, render, clearPreviousTrace) {
  const byId = id => document.getElementById(id);
  const panel = byId('recipe-guide');
  const name = byId('recipe-guide-name');
  const position = byId('recipe-guide-position');
  const action = byId('recipe-guide-action');
  const time = byId('recipe-guide-time');
  const cue = byId('recipe-guide-cue');
  const prep = byId('recipe-guide-prep');
  const dose = byId('recipe-guide-dose');
  const setup = byId('recipe-guide-setup');
  const notes = byId('recipe-guide-notes');
  const next = byId('recipe-guide-next');
  const result = byId('recipe-guide-result');
  const pace = byId('recipe-pace');
  const paceTarget = byId('recipe-pace-target');
  const paceState = byId('recipe-pace-state');
  const meter = byId('recipe-pace-meter');
  const button = byId('recipe-action');
  const phases = ['setup', 'taring', 'ready', 'awaiting_water', 'pour', 'wait', 'drawdown', 'finished', 'tare_failed'];
  const tone = { below: 'Below', 'in-range': 'In range', above: 'Above' };
  const grams = value => String(Number(value.toFixed(1)));
  const setText = (element, text) => {
    if (element.textContent !== text) element.textContent = text;
  };
  let guide = null;
  let observedGoal = null;
  let supported = false;
  let startTimer;
  let unconfirmed = false;
  let command;
  let prepKey;
  let prepChoice;
  let prepRecipe;
  let prepLibrary;
  let prepSteps;
  let prepFactory;
  let prepRequest;
  let modernControls = false;
  const awaitingWater = () => guide?.phase === 'awaiting_water';
  const inProgress = () => ['taring', 'awaiting_water', 'pour', 'wait', 'drawdown'].includes(guide?.phase);
  const identity = () => guide ? `${guide.name}:${guide.count}:${guide.dose_g}` : null;

  function clearRequest() {
    if (startTimer !== undefined) clearTimeout(startTimer);
    startTimer = undefined;
    unconfirmed = false;
  }

  function observe(frame, key) {
    if (!Object.hasOwn(frame, key)) return;
    supported = true;
    const data = frame[key];
    const previous = guide;
    const previousPhase = previous?.phase;
    guide = typeof data?.name === 'string' && phases.includes(data.phase) ? data : null;
    const sameRecipe = guide && previous && previous.name === guide.name && previous.count === guide.count &&
      previous.dose_g === guide.dose_g;
    const carry = sameRecipe && (
      (guide.phase === 'wait' && ((previousPhase === 'wait' && previous.step === guide.step) ||
        (['pour', 'wait'].includes(previousPhase) && previous.step + 1 === guide.step))) ||
      (guide.phase === 'drawdown' && (previousPhase === 'drawdown' ||
        (['pour', 'wait'].includes(previousPhase) && previous.step === guide.count))));
    observedGoal = Number.isFinite(guide?.target_g) && guide.target_g > 0 ? guide.target_g : carry ? observedGoal : null;
    if (guide?.phase !== previousPhase) unconfirmed = false;
    if (!guide || inProgress() || (guide.phase !== previousPhase && ['finished', 'tare_failed'].includes(guide.phase)))
      clearRequest();
  }

  function disconnect() {
    supported = false;
    guide = null;
    observedGoal = null;
    prepKey = undefined;
    clearRequest();
  }

  function showPrep(phase, locked) {
    const key = identity();
    const confirmed = drsConfirmedRecipe(guide.name);
    if (prepKey !== key || prepChoice !== confirmed) {
      prepKey = key;
      prepChoice = confirmed;
      prepLibrary = undefined;
      prepSteps = undefined;
      prepFactory = undefined;
      prep.open = false;
      prepRecipe = confirmed;
      if (!confirmed) {
        const request = drsBrowserRecipes.read();
        prepRequest = request;
        request.then(recipes => {
          if (prepRequest !== request || prepKey !== key || prepChoice !== confirmed) return;
          prepLibrary = recipes;
          render();
        });
      }
    }
    if (!confirmed && prepLibrary) {
      const steps = drsSelectedRecipeSteps(guide);
      const factory = drsSelectedRecipeName() === guide.name && drsCustomRecipeName() !== guide.name;
      if (prepSteps !== steps || prepFactory !== factory) {
        prepSteps = steps;
        prepFactory = factory;
        prepRecipe = drsMatchRecipePrep(guide, prepLibrary, steps, factory);
      }
    }
    prep.hidden = locked || !['setup', 'ready'].includes(phase);
    if (prep.hidden) {
      prep.open = false;
      return;
    }
    const data = prepRecipe?.prep;
    const amount = Number.isFinite(guide.dose_g) && guide.dose_g > 0 ? ` · ${grams(guide.dose_g)} g coffee` : '';
    const setupText = [data?.brewer, data?.grind, data?.temperature_c && `${data.temperature_c} °C`]
      .filter(Boolean).join(' · ');
    if (!amount && !setupText && !prepRecipe?.notes) {
      prep.hidden = true;
      return;
    }
    setText(dose, `Preparation${amount}`);
    setText(setup, setupText);
    setText(notes, prepRecipe?.notes ?? '');
  }

  function show(available, weight, modern = false, locked = false, status = '') {
    modernControls = modern;
    button.hidden = modern;
    panel.hidden = !available || !guide;
    if (panel.hidden) return;
    const step = guide?.step;
    const phase = guide?.phase ?? 'setup';
    const pouring = phase === 'pour';
    const waiting = phase === 'wait';
    const starting = startTimer !== undefined;
    const active = pouring || waiting || phase === 'drawdown';
    setText(name, guide.name);
    setText(position, (active || awaitingWater()) && step > 0 && step <= guide.count
      ? `Step ${step} of ${guide.count}` : '');
    const holding = waiting || phase === 'drawdown';
    let goal = observedGoal;
    if (goal === null && holding) {
      const recipeSteps = drsSelectedRecipeSteps(guide);
      const end = phase === 'drawdown' ? guide.count : step;
      if (recipeSteps && Number.isInteger(end) && end > 0 && end <= recipeSteps.length) {
        for (let i = end - 1; i >= 0; --i) {
          const dg = recipeSteps[i]?.target_dg;
          if (Number.isInteger(dg) && dg > 0 && dg <= 15000) { goal = dg / 10; break; }
        }
      }
    }
    const target = goal !== null ? `${grams(goal)} g` : '';
    const actions = {
      setup: 'Place dripper, server and coffee',
      taring: 'Taring scale',
      ready: 'Ready to start',
      awaiting_water: 'Waiting for first pour',
      pour: !target ? 'Pour' : guide?.reached ? `Hold at ${target}` : `Pour to ${target}`,
      wait: 'Wait',
      drawdown: 'Drawdown',
      finished: 'Recipe finished',
      tare_failed: 'Tare did not complete. Try again.',
    };
    setText(action, modern ? status || actions[phase]
      : starting ? 'Waiting for scale...' : unconfirmed ? 'Start not confirmed. Check the scale.' : actions[phase]);
    showPrep(phase, locked);
    setText(cue, (pouring || waiting || awaitingWater()) && typeof guide.cue === 'string'
      ? guide.cue.slice(0, 48) : '');
    setText(time, (pouring || waiting) && Number.isFinite(guide?.remaining_ms) && guide.remaining_ms > 0
      ? `${Math.ceil(guide.remaining_ms / 1000)} s` : '');
    setText(next, awaitingWater() && target ? `First pour: ${target}`
      : holding && target ? (Number.isFinite(weight) ? `${grams(weight)} / ${target}` : `Target ${target}`) : '');
    setText(result, pouring && guide.overshot ? 'Over target' : '');

    const aim = guide?.pace_g;
    pace.hidden = !pouring || !Number.isFinite(aim);
    if (!pace.hidden) {
      const state = Object.hasOwn(tone, guide.pace_state) ? guide.pace_state : null;
      setText(paceTarget, Number.isFinite(guide.pace_g_s) && guide.pace_g_s > 0
        ? `${grams(guide.pace_g_s)} g/s · Now ${grams(aim)} ±2 g`
        : `Aim now ${grams(aim)} g (${grams(aim - 2)}\u2013${grams(aim + 2)} g)`);
      setText(paceState, state ? tone[state] : 'No fresh weight');
      for (const element of [meter, paceState]) {
        if (state) element.setAttribute('data-target', state);
        else element.removeAttribute('data-target');
      }
      if (state) meter.style.setProperty('--pace-position', `${Math.max(0, Math.min(100, 50 + (weight - aim) * 12.5))}%`);
    }

    const cancel = starting || phase === 'taring' || awaitingWater();
    command = cancel || active ? 'drs timer stop' : 'drs recipe start';
    setText(button, cancel ? 'Cancel start' : active ? 'Stop recipe'
      : phase === 'ready' ? 'Start recipe' : 'Tare and start recipe');
  }

  document.addEventListener('drs-recipe-prep', () => { prepKey = undefined; render(); });

  button.addEventListener('click', () => {
    if (modernControls || panel.hidden || !send(command)) return;
    clearRequest();
    if (command === 'drs recipe start') {
      clearPreviousTrace();
      startTimer = setTimeout(() => {
        startTimer = undefined;
        unconfirmed = true;
        render();
      }, 2500);
    }
    render();
  });

  return {
    observe, disconnect, show, inProgress, awaitingWater, shown: () => !panel.hidden, supported: () => supported,
    identity, plan: () => guide ? drsSelectedRecipePlan(guide) : null,
    selected: () => Boolean(guide), starting: () => startTimer !== undefined,
  };
}
