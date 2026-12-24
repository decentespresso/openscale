function makeDrsBrewTools(recorder, settings, redraw) {
  let ready = false;
  let selected = false;
  let target = null;
  let exercise = null;
  let armedSettings = null;
  let liveSample = null;
  let freshnessTimer;

  function watchSample(sample) {
    if (sample === liveSample) return;
    liveSample = sample;
    clearTimeout(freshnessTimer);
    if (!sample) return;
    freshnessTimer = setTimeout(() => {
      liveSample = null;
      redraw();
    }, 1500);
  }

  function updateExercise(shot, running) {
    const newest = shot?.samples.at(-1);
    if (running && newest?.timestamp !== exercise.shot?.samples.at(-1)?.timestamp) watchSample(newest);
    if (!running) watchSample(null);
    exercise = { ...exercise, shot, running, mode: exercise.mode ?? (running ? null : 'unknown') };
  }

  function targetBounds({ mode, preferences }, shot) {
    if (mode === 0) return drsUint32(shot?.timer_start_ms) ? drsWeightTarget(preferences, shot.dose_g) : undefined;
    if (!preferences.enabled) return { target_g: null, target_min_g: undefined };
    if (!Number.isFinite(shot?.dose_g)) return undefined;
    return drsWeightTarget(preferences, shot.dose_g) ?? { target_g: undefined, target_min_g: undefined };
  }

  function setTarget(run, mode, preferences, shot) {
    const next = { ...run, mode, preferences, confirmed: mode === 1 };
    target = { ...next, bounds: targetBounds(next, shot) };
  }

  async function checkMode(run) {
    const mode = await drsReadBrewMode();
    if (recorder.position()?.phase !== DrsPhase.brewing || recorder.visible()?.[drsCaptureKey] !== run.capture) return;
    if (exercise?.capture === run.capture && exercise.running) {
      if (mode && mode !== 'free') recorder.markPractice(run.capture, false);
      exercise = { ...exercise, mode: mode ?? 'unknown' };
    }
    if (target?.capture === run.capture) target = mode === 'free' ? { ...target, confirmed: true } : null;
    redraw();
  }

  function observe(state, practiceRun = true) {
    const position = recorder.position();
    const shot = recorder.visible();
    const capture = shot?.[drsCaptureKey];
    if (!state.enabled) {
      disconnect();
      return;
    }
    const arming = state.startPhase === 'taring' || state.startPhase === 'awaiting_water' || state.startPhase === 'awaiting_drop';
    const espressoWaiting = state.mode === 1 && position?.phase === DrsPhase.waiting;
    if (!arming && !state.timerRunning && !espressoWaiting) armedSettings = null;
    else if (arming && !state.timerRunning && !armedSettings) armedSettings = settings();
    if (exercise?.running) {
      const same = position?.id === exercise.id && capture === exercise.capture;
      if (same && state.mode === 0) {
        updateExercise(shot, position.phase === DrsPhase.brewing && state.timerRunning);
      } else {
        finishInterrupted();
      }
    }
    if (capture && target?.capture === capture && target.bounds === undefined) {
      const bounds = targetBounds(target, shot);
      if (bounds !== undefined) target = { ...target, bounds };
    }
    if (!position || position.phase === DrsPhase.idle || position.phase === DrsPhase.finished) {
      if (position) ready = true;
      return;
    }
    if (!ready || !capture || (!espressoWaiting && (position.phase !== DrsPhase.brewing || !state.timerRunning))) return;
    if (state.mode === 0 && selected && !practiceRun) return;
    ready = false;
    target = null;
    const { pour, espresso, flow } = armedSettings ?? settings();
    armedSettings = null;
    const run = { id: position.id, capture };
    if (state.mode === 1) {
      if (espresso) setTarget(run, 1, espresso, shot);
      return;
    }
    if (!selected && !pour.enabled) return;
    if (selected) {
      recorder.markPractice(run.capture, true);
      exercise = { ...run, running: true, mode: null, flow, score: makeDrsFlowPractice(flow.enabled ? flow : undefined) };
      updateExercise(recorder.visible(), true);
    } else {
      setTarget(run, 0, pour, shot);
    }
    checkMode(run);
  }

  function finishInterrupted() {
    if (!exercise?.running) return;
    watchSample(null);
    exercise = { ...exercise, running: false, interrupted: true };
  }

  function disconnect() {
    ready = false;
    armedSettings = null;
    if (!target?.confirmed) target = null;
    finishInterrupted();
  }

  return {
    observe, disconnect,
    selected: () => selected,
    select(value) { selected = value; },
    clearPractice() {
      exercise = null;
      watchSample(null);
    },
    practice() {
      if (!exercise) return { status: 'Ready', flowPreview: (armedSettings ?? settings()).flow };
      const { shot, running, interrupted, flow, score } = exercise;
      if (exercise.mode !== 'free') {
        if (interrupted) return { shot, flow, status: 'Partial practice' };
        if (exercise.mode === null) return { flowPreview: flow, status: 'Checking brew mode' };
        return exercise.mode === 'unknown' ? { shot, status: 'Brew mode unavailable' }
          : { status: 'Free brewing required' };
      }
      const partial = interrupted || shot?.partial;
      const result = score.update(shot?.samples ?? []);
      return { shot, flow, sample: liveSample, result,
        status: partial ? 'Partial practice' : running ? 'Practicing' : result ? 'Practice complete' : 'Not enough measured flow' };
    },
    targetFor(shot) {
      return target?.confirmed && target.capture === shot?.[drsCaptureKey] ? target.bounds : null;
    },
  };
}
