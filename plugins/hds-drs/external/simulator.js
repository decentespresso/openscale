function simulatedPour(recipe, t) {
  let previous = 0, at = 0;
  const { steps } = recipe;
  for (const [i, step] of steps.entries()) {
    const target = step.target_dg / 10 || previous;
    const pace = drsRecipeStepPace(step) || step.seconds * 0.55 || (target - previous) / 5;
    const elapsed = t - at;
    const duration = step.seconds || pace;
    if (elapsed < duration) {
      const valve = valveTime(step);
      const rate = (target - previous) / (pace - valve);
      const fraction = Math.min(1, Math.max(0,elapsed - valve) / (pace - valve));
      const weight = previous + (target - previous) * fraction;
      return { step:i+1, guide:step.target_dg ? 4 : 5, target, weight,
        flow:elapsed >= valve && elapsed < pace ? rate : 0,
        next:(steps.slice(i+1).find(s => s.target_dg)?.target_dg || 0) / 10,
        pace:drsRecipeStepPace(step) ? weight : -1, remaining:step.seconds ? (duration - elapsed) * 1000 : 0 };
    }
    at += duration;
    previous = target;
  }
  return { guide:6, remaining:0, step:0, next:0, weight:previous, target:previous, flow:0, pace:-1, drainAt:at };
}

function simulatorReplay(brew, interval) {
  const ref = brew?.reference;
  if (!ref || ref.shot.mode !== 0) return null;
  const { shot, entry } = ref;
  const { recipe, samples } = shot;
  const end = samples.at(-1)?.timer_elapsed_ms;
  if (samples.length < 2 || !Number.isInteger(end) || end < interval) return null;
  if (!shot.partial) return shot;
  if (!recipe || entry.name !== 'Sim · ' + recipe.name || end >= maxDrsSamples * interval) return null;
  let plan;
  try { plan = validateDrsRecipe(recipe); } catch { return null; }
  if (!samples.every(point => {
    const expected = simulatedPour(plan,point.timer_elapsed_ms / 1000);
    return point.weight_g === expected.weight && point.flow_g_s === expected.flow;
  })) return null;
  const restored = [];
  for (let ms = 0; ms < end; ms += interval) {
    const { weight, flow } = simulatedPour(plan,ms / 1000);
    restored.push({ timer_elapsed_ms:ms, weight_g:weight, flow_g_s:flow, segment:0 });
  }
  restored.push({ ...samples.at(-1), segment:0 });
  const replay = { ...shot, samples:restored };
  brew.reference = { ...ref, shot:replay };
  return replay;
}

function simulator(onFrame, onState, targetFlow, recordSample = onFrame, getBrew = () => null) {
  const interval = 100;
  let timer, config, run, counter = 0;
  const frame = {
    boot: crypto.getRandomValues(new Uint32Array(1))[0] || 1, now: 0, id: 0, phase: 0, mode: 0, guide: 0,
    weight: 0, flow: 0, start: 0, step: 0, remaining: 0, trun: 0, target: 0, next: 0, seconds: 0,
    pour: 16, espresso: 18, enabled: true, ratio: 2, choice: 0
  };

  function finish() {
    if (!run) return;
    frame.result = { weight_g: frame.weight, timer_seconds: frame.seconds, ratio: frame.weight / frame.dose_g,
      average_flow_g_s: frame.weight / Math.max(1, frame.seconds), peak_flow_g_s: run.peak };
    Object.assign(frame, { phase: 3, trun: 0, guide: config?.recipe ? 7 : 0, sample_ms: null, start: 0 });
    run = null;
  }

  function tick() {
    const elapsedMs = run ? performance.now() - run.origin : 0;
    if (run && run.nextMs > elapsedMs) return;
    while (run && run.nextMs <= elapsedMs) {
      const ms = run.nextMs;
      run.nextMs += interval;
      const phase = frame.phase;
      const delay = frame.mode ? 3000 : 0;
      const t = Math.max(0, ms - delay) / 1000;
      const seconds = Math.floor(t);
      const recipe = config?.recipe;
      const ghost = config?.ghost;
      const replay = run.replay;
      let flow = targetFlow() + Math.sin(t * 1.7) * 0.8;
      if (frame.mode) {
        flow = ms < delay ? 0 : 1.45 + Math.sin(t * 1.4) * 0.18;
        if (flow) Object.assign(frame, { phase: 2, trun: 1, timer_start_ms: delay, first_drop_ms: delay });
      } else if (recipe) {
        const point = simulatedPour(recipe,t);
        Object.assign(frame,point);
        flow = point.flow;
      } else if (replay) {
        const weight = drsReferenceWeight(replay.samples,ms);
        while (replay.samples[run.cursor+1]?.timer_elapsed_ms <= ms) run.cursor++;
        flow = weight === null ? 0 : replay.samples[run.cursor].flow_g_s;
        if (weight !== null) frame.weight = weight;
      } else if (ghost) {
        const i = seconds - ghost.start_s;
        flow = i < 0 || i + 1 >= ghost.weights_dg.length ? 0 :
          Math.max(0, (ghost.weights_dg[i + 1] - ghost.weights_dg[i]) / 10 + Math.sin(t) * 0.35);
      }
      if (!recipe && !replay) frame.weight += (t - run.previous) * flow;
      run.previous = t;
      run.peak = Math.max(run.peak, flow);
      Object.assign(frame, { flow, seconds, now: run.origin + ms, sample_ms: run.origin + ms });
      if (t >= 600 && frame.trun) recordSample({ ...frame, shot_id: frame.id });
      if ((frame.mode && frame.weight >= (frame.target || 36)) || (frame.guide === 6 && t > frame.drainAt + 5) ||
          (replay ? ms > replay.samples.at(-1).timer_elapsed_ms : ghost && seconds > ghost.start_s + ghost.weights_dg.length) || t >= 600) finish();
      if (run && run.nextMs <= elapsedMs) {
        if (!ms || frame.phase !== phase) onFrame({ ...frame });
        else if (frame.trun) recordSample({ ...frame, shot_id: frame.id });
      }
    }
    onFrame({ ...frame });
  }

  return {
    connect() {
      onState('Simulator', true);
      tick();
      timer = setInterval(tick, interval);
    },
    close() { clearInterval(timer); },
    async send(op, data) {
      if (op === 10) config = data;
      if (op === 3) {
        const [mode, doseDg, ratio] = data;
        const espresso = doseDg ? doseDg / 10 : frame.espresso;
        const target = ratio ? espresso * ratio / 10 : frame.enabled ? espresso * frame.ratio : 0;
        if (mode) config = null;
        const origin = Math.floor(performance.now());
        run = { nextMs: 0, origin, previous: 0, peak: 0, cursor: 0, replay: mode ? null : simulatorReplay(getBrew(),interval) };
        Object.assign(frame, { mode, origin_ms: origin, timer_start_ms: mode ? null : 0, first_drop_ms: null,
          trun: mode ? 0 : 1, phase: mode ? 1 : 2, id: ++counter, guide: 0, weight: 0, result: null, step: 0,
          next: 0, remaining: 0, pace: -1,
          dose_g: mode ? espresso : config?.recipe ? config.recipe.dose_dg / 10 : run.replay?.dose_g || frame.pour,
          target: mode ? target : 0 });
      }
      if (op === 4) {
        tick();
        if (!run) return;
        finish();
      }
      if (op === 5) frame.weight = 0;
      if (op === 6) frame[data[0] ? 'espresso' : 'pour'] = (data[1] + data[2] * 256) / 10;
      if (op === 7) Object.assign(frame, { enabled: !!data[0], ratio: data[1] / 10 });
      tick();
    }
  };
}
