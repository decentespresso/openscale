let recorder = makeDrsRecorder(), previousKey, finishedKey, interruptedKey, current, practice, shot, drawId, plottedId;

function missingTail(f, lastMs, interval = 100) {
  const start = (f.origin_ms + f.timer_start_ms) >>> 0;
  const earliestStop = f.seconds * 1000 - start % 1000;
  return earliestStop - lastMs > 3 * interval;
}

function recipeResult(delta) {
  if (Math.abs(delta) <= 2) return 'On target';
  return delta > 0 ? 'Above target' : 'Below target';
}

function receive(f) {
  const identity = f.boot;
  const changedDevice = lastDevice !== identity;
  if (changedDevice) {
    recorder = makeDrsRecorder();
    previousKey = finishedKey = null;
    lastDevice = identity;
  }
  frame = f;
  if (connected) $('instrument').classList.remove('stale');
  if (!live) updateSetup();
  const key = identity + ':' + f.id;
  const running = f.phase === 1 || f.phase === 2 || (f.start > 0 && f.start < 4);
  if (running && f.sample_ms != null) interruptedKey = null;
  const target = f.mode && f.target ? f.target : null;
  const meta = { ...f, target_g: target, target_min_g: target ? Math.max(0, target - 2) : null };
  if (onScale) {
    if (!f.status && recorder.weight({ ...f, shot_id: f.id }, f.now)) transport.requestStatus();
    if (f.metadata) recorder.status(f.metadata, f.interval, f.now, f.start === 4);
    if (f.phase === 3 && (!f.result || recorder.visible()?.id !== f.id || !recorder.visible()?.result)) return;
  } else {
    const changed = recorder.weight({ ...f, shot_id: f.id }, f.now);
    if (changed || (f.id && recorder.visible()?.first_drop_ms !== f.first_drop_ms) || f.phase === 3 && key !== finishedKey)
      recorder.status(meta, 100, f.now, f.start === 4);
  }
  if (running && (!live || changedDevice || !$('done').hidden || (f.id && previousKey && previousKey !== key))) {
    const recipe = onScale ? wifiRecipe(f) : scaleGuides[f.choice - 1];
    current = selected || { mode: f.mode ? 'Espresso' : recipe ? 'Recipes' : 'Pour-over', recipe: f.mode ? null : recipe };
    current.plan = current.recipe ? recipePlan(current.recipe) : null;
    selected = null;
    practice = current.mode === 'Practice' ? makeDrsFlowPractice(targets.flow) : null;
    $('runTitle').textContent = current.recipe?.name || current.mode;
    $('sequence').innerHTML = current.recipe ? '<ol>' + stepsList(current.recipe) + '</ol>' : '';
    mountGauge(f);
    $('deleteDialog').close('cancel');
    $('refine')?.close();
    $('dialog').close();
    showInstrument(true);
  }
  if (f.id) previousKey = key;
  else previousKey = null;
  if (f.start === 4 && !live && selected) {
    selected = null;
    notify('Tare failed. Check the scale.');
  }
  if (!live || (!$('done').hidden && !running)) return;
  shot = recorder.visible();
  plottedId = f.id;
  if (f.phase === 3) {
    finishedKey = key;
    if (shot?.result && shot.samples.length) {
      if (key === interruptedKey || missingTail(f, shot.samples.at(-1).timer_elapsed_ms, f.interval)) shot = { ...shot, partial: true };
      if (current.recipe) shot = { ...shot, recipe: current.recipe };
      const name = (simulation ? 'Sim · ' : '') + $('runTitle').textContent;
      const recipe = current.recipe || current.profile;
      if (!onScale || !practice) saveBrew({ shot, traceId:makeDrsTraceId(shot), name,
        recipeId: recipe ? libraryId(recipe) : null });
    }
  } else if (!running) {
    leave();
    if (f.start === 4) notify('Tare failed. Check the scale.');
    return;
  }
  renderFrame(f);
}

function showInstrument(show) {
  brewAids.reset();
  live = show;
  $('instrument').classList.remove('stale');
  $('notice').textContent = '';
  document.body.classList.toggle('focused', show);
  $('instrument').hidden = !show;
  $('stop').hidden = !show;
  $('done').hidden = show;
  showRecovery();
  window.scrollTo(0, 0);
}
function leave() {
  showInstrument(false);
  selected = null;
  if ($('pourRecipe')) return updateSetup();
  if (current?.recipe && mode === 'Recipes') prepare(current.recipe);
  else navigate(mode);
}

function renderFrame(f) {
  const done = f.phase === 3;
  const recipe = current.recipe;
  const preview = !f.mode && recipe && f.phase === 0 && (f.start === 1 || f.start === 2);
  if (preview) {
    const first = recipe.steps[0];
    f = { ...f, step:1, target:first.target_dg / 10, remaining:first.seconds * 1000 };
  }
  const step = recipe?.steps[f.step - 1];
  const draining = recipe && f.guide === 6;
  const guided = !!(preview || f.phase === 2 && !f.mode && (draining || step && (f.guide === 4 || f.guide === 5)));
  const valve = guided && step ? valveTime(step) : 0;
  const closing = valve && f.remaining > (step.seconds - valve) * 1000;
  if (connected && live) {
    if (done || f.guide === 6) brewAids.cue('end');
    else if (f.phase === 2 && f.step) brewAids.cue(closing ? 'valve' : f.step, closing || f.guide === 5);
    brewAids.run(!done);
  }
  const samples = f.id && shot?.id === f.id ? shot.samples : [];
  const time = done ? f.seconds : (drsTimerElapsed(f.now, f) ?? 0) / 1000;
  const latest = samples.at(-1);
  const elapsed = latest?.timer_elapsed_ms;
  const ghost = current.reference?.shot;
  const comparison = ghost && (done ? ghost.result.weight_g : drsReferenceWeight(displaySeries(ghost.samples), elapsed));
  const free = drsWeightTarget(targets.pour, f.dose_g || f.pour);
  const target = ghost ? comparison : done && recipe ? water(recipe) : f.mode || recipe || f.guide ? f.target || null :
    waterTarget ?? free?.target_g;
  const tip = !done && f.sample_ms != null && latest?.timestamp === f.sample_ms ?
    displaySeries(samples).at(-1) : null;
  const weight = tip?.weight_g ?? f.weight;
  const timed = guided && step?.seconds && f.guide === 4 && f.trun && !closing;
  if (!timed) current.pour = null;
  const flow = done ? f.result.average_flow_g_s : timed ? smoothPour(f,step,samples) :
    guided ? f.flow : tip?.flow_g_s ?? f.flow;
  const difference = practice ? flow - targets.flow.target : target == null ? null : weight - target;
  const score = practice?.update(samples);
  const sign = n => (n > 0 ? '+' : '') + n.toFixed(1);
  const state = done ? 'Result' : ['', 'Taring', 'Waiting for water', 'Waiting for first drop'][f.start] ||
    (f.phase === 1 ? 'Waiting for first drop' : 'Recording');
  $('liveState').textContent = state + (shot?.limited && f.id ? ' · Trace full' : shot?.partial && f.id ? ' · Data gap' : '');
  $('weight').textContent = weight.toFixed(1);
  $('timer').textContent = clock(time) + (done ? '' : '.' + Math.floor(time * 10) % 10);
  $('flow').textContent = flow.toFixed(1);
  $('flow').previousElementSibling.textContent = done ? 'Avg flow · g/s' : 'Flow · g/s';
  $('delta').textContent = difference == null ? '–' : sign(difference);
  $('deltaLabel').textContent = practice ? 'Delta · g/s' : ghost ? 'vs Ghost · g' : 'Delta · g';
  $('delta').classList.toggle('inRange', difference != null && Math.abs(difference) <=
    (practice ? targets.flow.tolerance : recipe || f.mode ? 2 : targets.pour.below));
  $('instrument').classList.toggle('guided',guided);
  $('livePace').hidden = !guided;
  if (guided && draining) {
    $('stepLabel').textContent = 'All steps complete';
    if ($('cue').textContent !== 'Drawdown') $('cue').textContent = 'Drawdown';
    $('detail').textContent = 'Let the coffee drain';
    $('countdown').textContent = $('nextTime').textContent = '';
    $('next').textContent = 'Stop recording when drained';
    showPaceBar(0,flow,'Draining');
  } else if (guided) {
    showGuide(f,recipe,step,preview && f.start === 1 ? 0 : weight,flow,closing);
  } else {
    const cue = f.cue || (f.guide === 5 ? 'Wait' : 'Pour');
    $('cue').textContent = done ? (recipe ? recipeResult(difference) : 'Brew complete') : f.guide === 6 ? 'Drawdown' :
      f.step ? f.step + '/' + (recipe?.steps.length || f.count) + ' · ' + cue :
      practice ? 'Hold ' + targets.flow.target + ' g/s' : f.first_drop_ms != null ?
        'First drop · ' + (f.first_drop_ms / 1000).toFixed(1) + ' s' : state;
    const showRatio = f.dose_g && (!f.mode || f.first_drop_ms != null || done);
    $('countdown').textContent = !done && f.guide && f.remaining ? clock(Math.ceil(f.remaining / 1000)) :
      showRatio ? '1:' + (weight / f.dose_g).toFixed(2) : '';
    $('next').textContent = done ? 'Peak ' + f.result.peak_flow_g_s.toFixed(1) + ' g/s' :
      f.guide && f.next ? 'Next target ' + f.next + ' g' : f.over ? 'Over target' : f.reached ? 'Reached' : '';
    $('detail').textContent = practice ? '±' + targets.flow.tolerance + ' g/s' : target == null ?
      'Dose ' + (f.dose_g || 0) + ' g' : (ghost ? 'Ghost ' : 'Target ') + target.toFixed(1) + ' g';
  }
  $('comparison').textContent = done && f.missed && f.guide ? 'Below target at a pour deadline' :
    score ? Math.round(score.inBand) + '% in range · σ ' + score.deviation.toFixed(2) + ' g/s' :
    guided ? 'Goal ' + water(recipe) + ' g' : f.guide === 4 && f.pace >= 0 ? 'Pace ' + sign(weight - f.pace) + ' g' :
    done && f.mode && f.first_drop_ms != null ? 'First drop ' + (f.first_drop_ms / 1000).toFixed(1) + ' s' :
    current.mode === 'Pour-over' && target ? 'Tolerance ±' + targets.pour.below + ' g' :
    f.dose_g ? 'Dose ' + f.dose_g + ' g' : '';
  advanceGauge(done ? f : { ...f, weight:preview ? 0 : weight, flow }, target, done, step);
  $('stop').hidden = done;
  $('done').hidden = !done;
  if (done) showRecovery();
  const targetG = ghost || practice || f.guide ? null : target;
  const plan = recipe ? current.plan : f.mode ? espressoPace(f, targetG, current.paceSeconds) : null;
  current.graph = { recipe, plan, targetG };
  $('reference').hidden = !ghost && !plan;
  $('reference').classList.toggle('both', !!(ghost || plan?.flow.length));
  $('reference').textContent = ghost ? 'Ghost' : recipe ? 'Plan' : 'Est. pace ' + current.paceSeconds + ' s';
  updateGraph(samples, done, f.interval);
}

function smoothPour(f,step,samples) {
  const last = samples.at(-1);
  const prior = current.pour;
  const key = shot?.[drsCaptureKey];
  const same = last && prior && prior.key === key && prior.step === f.step && prior.segment === last.segment;
  if (!last || f.sample_ms !== last.timestamp) {
    return same && drsElapsed(f.now,prior.at) <= (f.interval ?? 100)*3 ? prior.flow : f.flow;
  }
  const dt = same && drsElapsed(last.timestamp,prior.at);
  if (same && !dt) return prior.flow;
  const rate = guidedFlow(f,step,samples);
  const tau = rate ? smoothingMs : smoothingMs/2;
  const flow = dt && tau ? rate + (prior.flow-rate)*Math.exp(-dt/tau) : rate;
  current.pour = { key, step:f.step, segment:last.segment, at:last.timestamp, flow };
  return flow;
}

function guidedFlow(f,step,samples) {
  const last = samples.at(-1);
  const age = drsElapsed(f.now,last.timestamp);
  const elapsed = (step.seconds - valveTime(step)) * 1000 - f.remaining - age;
  const rates = [];
  for (let i = samples.length - 2; i >= Math.max(0,samples.length - 24); --i) {
    const point = samples[i];
    const span = drsElapsed(last.timestamp,point.timestamp);
    if (span > 2000 || span > elapsed || !drsSamplesContinuous(point,samples[i+1])) break;
    for (let j = samples.length - 1; j > i; --j) {
      const dt = drsElapsed(samples[j].timestamp,point.timestamp);
      if (dt < 500) break;
      rates.push((samples[j].weight_g - point.weight_g) * 1000 / dt);
    }
  }
  if (!rates.length) return f.flow;
  rates.sort((a,b)=>a-b);
  const mid = rates.length / 2;
  return Math.max(0,(rates[Math.floor(mid)] + rates[Math.ceil(mid)-1]) / 2);
}

function pourRate(f, recipe) {
  const step = recipe.steps[f.step - 1];
  if (!step?.seconds || !step.target_dg || f.mode || f.phase !== 2 || !f.trun || f.guide !== 4 ||
      f.reached || f.over || f.target !== step.target_dg / 10) return 0;
  const pace = drsRecipeStepPace(step);
  const left = f.remaining / 1000 - (step.seconds - pace);
  const duration = pace - valveTime(step);
  if (!(left > 0 && left <= duration)) return 0;
  const previous = recipe.steps.slice(0,f.step - 1).findLast(s=>s.target_dg);
  return (step.target_dg - (previous?.target_dg ?? 0)) / 10 / duration;
}

function espressoPace(f, targetG, seconds) {
  if (!targetG || !seconds) return null;
  const start = f.first_drop_ms == null || f.timer_start_ms == null ? 0 : Math.max(0, f.first_drop_ms - f.timer_start_ms);
  const durationMs = start + seconds * 1000;
  return { durationMs, weight: [[start, 0], [durationMs, targetG]], flow: [] };
}

const smoothingKey = 'sofronio.flow-smoothing-ms';
const smoothingLevels = new Map([[0,'Off'], [200,'Light'], [400,'Normal'], [800,'Strong']]);
let smoothingMs = 400;
let displayCache = new WeakMap();
let liveDisplay;

function setSmoothing(value) {
  if (!smoothingLevels.has(value)) return;
  smoothingMs = value;
  displayCache = new WeakMap();
  liveDisplay = null;
}

try {
  const saved = localStorage.getItem(smoothingKey);
  if (saved) setSmoothing(Number(saved));
} catch {}

function displaySeries(samples) {
  if (displayCache.has(samples)) return displayCache.get(samples);
  const streaming = live && samples === shot?.samples;
  const reuse = streaming && liveDisplay && samples.length > liveDisplay.series.length &&
    samples[liveDisplay.series.length - 1] === liveDisplay.tip;
  const series = reuse ? liveDisplay.series : [];
  let dip = reuse ? liveDisplay.dip : -1;
  for (let index = series.length; index < samples.length; ++index) {
    const sample = samples[index];
    const previous = series.at(-1);
    const dt = sample.timer_elapsed_ms - previous?.timer_elapsed_ms;
    const continuous = previous && drsSamplesContinuous(previous, sample) && (onScale || dt <= 300);
    const flow = continuous && smoothingMs ?
      sample.flow_g_s + (previous.flow_g_s - sample.flow_g_s) * Math.exp(-dt / smoothingMs) : sample.flow_g_s;
    let weight = sample.weight_g;
    const dropCg = Math.round(previous?.weight_g * 100) - Math.round(weight * 100);
    if (!continuous) dip = -1;
    else if (dip >= 0 && (sample.timer_elapsed_ms - samples[dip].timer_elapsed_ms >= 3000 || dropCg > 30)) {
      for (let i = dip; i < series.length; i++) series[i].weight_g = samples[i].weight_g;
      dip = -1;
    } else if (dropCg > 0 && dropCg <= 30) {
      if (dip < 0) dip = series.length;
      weight = previous.weight_g;
    } else {
      dip = -1;
    }
    series.push({ timer_elapsed_ms: sample.timer_elapsed_ms, segment: sample.segment, weight_g: weight, flow_g_s: flow });
  }
  if (streaming && samples.length) {
    if (reuse) displayCache.delete(liveDisplay.samples);
    liveDisplay = { samples, series, dip, tip: samples.at(-1) };
  }
  displayCache.set(samples, series);
  return series;
}

let graphMotion;

function graphPosition(now) {
  const { from, to, start, duration } = graphMotion;
  if (!duration || now >= start + duration) return to;
  return from + (to - from) * Math.max(0, now - start) / duration;
}

function updateGraph(samples, done, interval = 100) {
  const tip = samples.at(-1);
  const key = shot?.[drsCaptureKey];
  const last = graphMotion?.key === key && graphMotion?.tip;
  if (!done && tip && last && last.timestamp === tip.timestamp &&
      last.timer_elapsed_ms === tip.timer_elapsed_ms) return;
  cancelAnimationFrame(drawId);
  const start = performance.now();
  const to = samples.length - 1;
  const animate = !done && to > 0 && drsSamplesContinuous(samples[to - 1], tip) &&
    !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const resume = animate && last && last.timestamp === samples[to - 1].timestamp;
  const from = resume ? Math.max(to - 2, graphPosition(start)) : to - 1;
  graphMotion = { key, tip, from, to, start, duration: animate ? interval : 0 };
  const draw = now => {
    drawGraph(now);
    if (live && graphPosition(now) < to) drawId = requestAnimationFrame(draw);
  };
  drawId = requestAnimationFrame(draw);
}

function drawGraph(now = performance.now()) {
  if (!live) return;
  plot($('graph'), shot?.id === plottedId ? shot.samples : [], current.reference?.shot.samples, current.graph,
    graphMotion && graphPosition(now));
}

function graphRange(series, ghost, { recipe, plan, targetG }, fraction = 1) {
  let duration = Math.max(30000, plan?.durationMs || 0);
  const goal = recipe ? water(recipe) : targetG;
  const base = goal ? goal * (recipe && plan ? 1.08 : 1.25) : 40;
  let min = 0, max = base;
  let peak = recipe ? 12 : 4;
  for (const point of plan?.flow || []) if (point) peak = Math.max(peak, point[1] * 1.2);
  function bounds() {
    const step = (goal ? base : max) > 100 ? 20 : 4;
    const initial = Math.ceil(base / step) * step;
    const growth = goal && !(recipe && plan) ? Math.ceil(goal / 4 / step) * step : step;
    const high = initial + Math.ceil((max - initial) / growth) * growth;
    return { duration, low: Math.floor(min / step) * step, high,
      rate: Math.ceil(peak / 4) * 4 };
  }
  function include(p) {
    min = Math.min(min, p.weight_g);
    max = Math.max(max, p.weight_g);
    peak = Math.max(peak, p.flow_g_s);
    duration = Math.max(duration, p.timer_elapsed_ms);
  }
  ghost.forEach(include);
  for (let i = 0; i < series.length - 1; i++) include(series[i]);
  const before = bounds();
  if (!series.length) return before;
  include(series.at(-1));
  const after = bounds();
  if (fraction < 1) {
    for (const key of Object.keys(after)) after[key] = before[key] + (after[key] - before[key]) * fraction;
  }
  return after;
}

function movingTip(points, fraction) {
  const a = points.at(-2), b = points.at(-1);
  if (fraction >= 1 || !a || a.segment !== b.segment) return b;
  const at = key => a[key] + (b[key] - a[key]) * fraction;
  return { segment: b.segment, timer_elapsed_ms: at('timer_elapsed_ms'),
    weight_g: at('weight_g'), flow_g_s: at('flow_g_s') };
}

function plot(canvas, samples, ghost, graph, position = samples.length - 1) {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  const ratio = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(w * ratio)) canvas.width = Math.round(w * ratio);
  if (canvas.height !== Math.round(h * ratio)) canvas.height = Math.round(h * ratio);
  const ctx = canvas.getContext('2d');
  ctx.save();
  ctx.scale(ratio, ratio);
  ctx.clearRect(0, 0, w, h);
  const style = getComputedStyle(canvas);
  const color = key => style.getPropertyValue('--' + key).trim();
  const { recipe, plan } = graph;
  const points = displaySeries(samples);
  const end = Math.ceil(position);
  const series = end < points.length - 1 ? points.slice(0, end + 1) : points;
  const fraction = 1 + position - end;
  const tip = movingTip(series, fraction);
  const reference = ghost ? displaySeries(ghost) : [];
  const { duration, low, high, rate } = graphRange(series, reference, graph, fraction);
  const left = 35, right = w - 30, bottom = h - 24;
  const x = t => left + (right - left) * t / duration;
  const y = v => bottom - (bottom - 14) * v;
  const weightY = v => y((v - low) / (high - low));
  const flowY = v => y(v / rate);
  ctx.font = '11px Archivo, sans-serif';
  for (let i = 0; i <= 4; i++) {
    ctx.fillStyle = color('line');
    ctx.fillRect(left, y(i / 4), right - left, 1);
    ctx.fillStyle = color('green');
    ctx.textAlign = 'right';
    ctx.fillText(String(Math.round(low + i * (high - low) / 4)), left - 7, y(i / 4) + 4);
    ctx.fillStyle = color('blue');
    ctx.textAlign = 'left';
    ctx.fillText(String(Math.round(i * rate / 4)), right + 7, y(i / 4) + 4);
  }
  const tick = [5,10,15,20,30,45,60,90,120,180,300,600].find(s => x(s * 1000) - left >= Math.max(43, (right - left) / 7));
  ctx.textAlign = 'center';
  ctx.fillStyle = color('muted');
  for (let seconds = 0; seconds * 1000 <= duration; seconds += tick || 3600) {
    ctx.fillText(clock(seconds), x(seconds * 1000), h - 4);
  }
  if (recipe?.timing === 'time') {
    let ms = 0;
    ctx.lineWidth = 1;
    ctx.setLineDash([3,5]);
    ctx.strokeStyle = color('line');
    for (const step of recipe.steps) {
      ms += step.seconds * 1000;
      if (ms > duration) break;
      ctx.beginPath();
      ctx.moveTo(x(ms), y(1));
      ctx.lineTo(x(ms), bottom);
      ctx.stroke();
    }
  }

  const fill = ctx.createLinearGradient(0, y(1), 0, bottom);
  fill.addColorStop(0, color('green') + '45');
  fill.addColorStop(1, color('green') + '04');
  ctx.fillStyle = fill;
  series.forEach((point, i) => {
    if (i === series.length - 1) point = tip;
    const at = x(point.timer_elapsed_ms);
    if (!i || point.segment !== series[i-1].segment) {
      ctx.beginPath();
      ctx.moveTo(at, weightY(0));
    }
    ctx.lineTo(at, weightY(point.weight_g));
    if (point.segment !== series[i+1]?.segment) {
      ctx.lineTo(at, weightY(0));
      ctx.fill();
    }
  });

  function stroke(ink, dashed) {
    ctx.strokeStyle = color(ink);
    ctx.lineWidth = dashed ? 1.9 : 2.8;
    ctx.setLineDash(dashed ? [6, 5] : []);
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
  function guide(points, toY, ink) {
    ctx.beginPath();
    points.forEach((point, i) => {
      if (point) ctx[points[i-1] ? 'lineTo' : 'moveTo'](x(point[0]), toY(point[1]));
    });
    stroke(ink, true);
  }
  function line(data, field, toY, ink, dashed) {
    ctx.beginPath();
    data.forEach((point, index) => {
      if (!dashed && index === data.length - 1) point = tip;
      const move = !index || point.segment !== data[index - 1].segment;
      ctx[move ? 'moveTo' : 'lineTo'](x(point.timer_elapsed_ms), toY(point[field]));
    });
    stroke(ink, dashed);
  }
  if (plan) {
    guide(plan.weight, weightY, 'green');
    if (plan.flow.length) guide(plan.flow, flowY, 'blue');
  }
  if (ghost) {
    line(reference, 'weight_g', weightY, 'green', true);
    line(reference, 'flow_g_s', flowY, 'blue', true);
  }
  line(series, 'weight_g', weightY, 'green', false);
  line(series, 'flow_g_s', flowY, 'blue', false);

  if (tip) {
    const at = x(tip.timer_elapsed_ms);
    ctx.lineWidth = 1;
    ctx.strokeStyle = color('muted') + '88';
    ctx.beginPath();
    ctx.moveTo(at, y(1));
    ctx.lineTo(at, bottom);
    ctx.stroke();
    for (const [cy, ink] of [[weightY(tip.weight_g), 'green'], [flowY(tip.flow_g_s), 'blue']]) {
      ctx.fillStyle = color(ink);
      ctx.strokeStyle = color('bg');
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(at, cy, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.restore();
}

function pourChime(audio, rising) {
  const rate = 44100;
  const buffer = audio.createBuffer(1,Math.round(.62*rate),rate);
  const samples = buffer.getChannelData(0);
  function strike(start, hz, duration, decay) {
    const offset = Math.round(start*rate), length = Math.round(duration*rate);
    for (let i=0; i<length; i++) {
      const t = i/rate, phase = 2*Math.PI*hz*t;
      const envelope = (1-Math.exp(-t*650))*Math.exp(-t/decay)*Math.min(1,(length-i)/(rate*.032));
      const harmonics = .19*Math.sin(phase*2.001) + .095*Math.sin(phase*3.97);
      samples[offset+i] += envelope*(Math.sin(phase) + Math.exp(-t/.03)*harmonics);
    }
  }
  strike(.04,rising ? 493.88 : 783.99,.29,.069);
  strike(.185,rising ? 783.99 : 493.88,.37,.09);
  const energy = Math.sqrt(samples.reduce((sum,v) => sum + v*v,0)/rate);
  const trim = .019/energy;
  for (let i=0; i<samples.length; ++i) samples[i] *= trim;
  return buffer;
}

function makePourChimes(report) {
  const buffers = {};
  let source, preview, direction, since, lastFrame, lastTone;

  function stop() {
    source?.stop();
    source = null;
    preview = false;
  }
  function play(audio, key, volume, test=false) {
    stop();
    if (!audio || !volume) return;
    try {
      const node = audio.createBufferSource(), gain = audio.createGain();
      node.buffer = buffers[key] ??= pourChime(audio,key === 'slow');
      gain.gain.value = volume/100;
      node.connect(gain);
      gain.connect(audio.destination);
      node.onended = () => {
        if (node === source) {
          source = null;
          preview = false;
        }
      };
      node.start();
      source = node;
      preview = test;
    } catch { report('Sound unavailable.'); }
  }
  function reset() {
    stop();
    direction = null;
    lastTone = -Infinity;
  }
  function update(audio, key, volume) {
    const now = performance.now();
    if (!key || preview || key !== direction || now-lastFrame > 750) {
      if (!preview) stop();
      direction = preview ? null : key;
      since = now;
    } else if (now-since >= 800 && now-lastTone >= 2500 && audio?.state === 'running') {
      play(audio,key,volume);
      lastTone = now;
    }
    lastFrame = now;
  }
  reset();
  return {reset,play,update};
}

function makeBrewAids() {
  const key = 'sofronio.brew-cues/v1';
  const Audio = window.AudioContext || window.webkitAudioContext;
  const available = {sound:!!Audio, pace:!!Audio, vibration:!!navigator.vibrate, awake:!!navigator.wakeLock?.request};
  let saved;
  try { saved = JSON.parse(localStorage.getItem(key)); } catch {}
  const enabled = {sound:saved?.sound === true, pace:saved?.pace === true,
    vibration:saved?.vibration === true, awake:saved?.awake !== false};
  const levels = {
    volume:drsRecipeInteger(saved?.volume,0,100) ? saved.volume : 100,
    tolerance:drsRecipeInteger(saved?.tolerance,5,20) ? saved.tolerance : 10
  };
  const chimes = makePourChimes(report);
  const on = name => enabled[name] && available[name];
  let dialog, audio, previous, lock, pending = false, running = false, visible = !document.hidden;
  let wakeStatus = '';

  function refresh() {
    $('liveCues')?.classList.toggle('enabled',on('sound') || on('vibration') || on('pace'));
    if (!dialog?.open) return;
    $('paceOptions').hidden = !on('pace');
    for (const name of Object.keys(levels)) {
      const value = (name === 'tolerance' ? '±' : '') + levels[name] + '%';
      $(name+'Value').textContent = value;
      $('cue-'+name).setAttribute('aria-valuetext',value);
    }
    $('trySlow').disabled = $('tryFast').disabled = !levels.volume;
    $('tryCue').disabled = !on('sound') && !on('vibration');
    if ($('awakeState')) $('awakeState').textContent = !available.awake ? window.isSecureContext ? 'Unavailable' : 'Requires HTTPS' :
      !enabled.awake ? '' : lock ? 'Active' : wakeStatus;
  }

  const needsLock = () => running && visible && on('awake');
  async function syncLock() {
    if (!needsLock()) {
      const held = lock;
      lock = null;
      wakeStatus = '';
      refresh();
      if (held) await held.release().catch(() => {});
      return;
    }
    if (lock || pending) return;
    pending = true;
    try {
      const held = await navigator.wakeLock.request('screen');
      if (!needsLock()) {
        await held.release();
        return;
      }
      lock = held;
      held.addEventListener('release', () => {
        if (held !== lock) return;
        lock = null;
        wakeStatus = 'Released by device';
        refresh();
      }, {once:true});
    } catch { wakeStatus = 'Blocked by device'; }
    finally {
      pending = false;
      refresh();
    }
  }

  function visibility(show) {
    visible = show;
    if (!visible) chimes.reset();
    syncLock();
  }
  document.addEventListener('visibilitychange', () => visibility(!document.hidden));
  window.addEventListener('pagehide', () => visibility(false));
  window.addEventListener('pageshow', () => visibility(!document.hidden));

  function report(message) {
    if (dialog?.open) $('cueMessage').textContent = message;
  }
  function save() {
    try { localStorage.setItem(key,JSON.stringify({...enabled,...levels})); }
    catch { report('Preferences saved in this tab only.'); }
    refresh();
  }
  function unlock() {
    if (!on('sound') && !on('pace')) return;
    try {
      if (!audio || audio.state === 'closed') audio = new Audio();
      if (audio.state !== 'running') audio.resume().catch(() => report('Sound blocked by browser.'));
    } catch { report('Sound unavailable.'); }
  }
  function play(end, wait) {
    if (!visible) return;
    if (on('vibration')) {
      try {
        if (!navigator.vibrate(end ? [100,80,160] : wait ? 150 : 80)) report('Vibration blocked by device.');
      } catch { report('Vibration unavailable.'); }
    }
    if (!on('sound') || !audio) return;
    try {
      const notes = end ? [660,880] : [wait ? 440 : 740];
      notes.forEach((hz,i) => {
        const tone = audio.createOscillator(), gain = audio.createGain();
        const start = audio.currentTime + i*.22;
        tone.frequency.value = hz;
        gain.gain.setValueAtTime(0,start);
        gain.gain.linearRampToValueAtTime(.1,start+.012);
        gain.gain.exponentialRampToValueAtTime(.0001,start+.32);
        tone.connect(gain);
        gain.connect(audio.destination);
        tone.start(start);
        tone.stop(start+.33);
      });
    } catch { report('Sound unavailable.'); }
  }

  function open() {
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.id = 'brewAids';
      dialog.setAttribute('aria-labelledby','aidsTitle');
      const row = (name,label,symbol) => `<label><svg aria-hidden="true"><use href="icons.svg#${symbol}"/></svg>
        <span>${label}<span id="${name}State">${available[name] ? '' : 'Unavailable'}</span></span>
        <input type="checkbox" role="switch" id="cue-${name}" ${on(name) ? 'checked' : ''} ${available[name] ? '' : 'disabled'}></label>`;
      const slider = (name,label,min,max) => `<label for="cue-${name}">${label}
        <input type="range" id="cue-${name}" min="${min}" max="${max}" value="${levels[name]}">
        <span id="${name}Value" aria-hidden="true"></span></label>`;
      const test = (id,label) => `<button id="${id}"><svg aria-hidden="true"><use href="icons.svg#play"/></svg>${label}</button>`;
      dialog.innerHTML = `<div class="spread"><h2 id="aidsTitle">Brew cues</h2>
        <button id="closeAids" title="Close" aria-label="Close"><svg aria-hidden="true"><use href="icons.svg#x"/></svg></button></div>
        ${row('sound','Step sounds','bell')}${row('vibration','Vibration','vibrate')}
        ${test('tryCue','Test step cue')}
        ${row('pace','Pour pace','gauge')}
        <div id="paceOptions" hidden>
          ${slider('volume','Volume',0,100)}${slider('tolerance','Tolerance',5,20)}
          <div class="tools">${test('trySlow','Too slow')}${test('tryFast','Too fast')}</div>
        </div>
        ${onScale && !window.isSecureContext ? '' : row('awake','Keep screen awake','sun')}
        <div id="cueMessage" role="status"></div>`;
      document.body.append(dialog);
      $('closeAids').onclick = () => dialog.close();
      $('tryCue').onclick = () => {
        report('');
        unlock();
        chimes.reset();
        play(false,false);
      };
      for (const [id,direction] of [['trySlow','slow'],['tryFast','fast']]) {
        $(id).onclick = () => {
          report('');
          unlock();
          chimes.play(audio,direction,levels.volume,true);
        };
      }
      for (const name of Object.keys(levels)) {
        $('cue-'+name).oninput = event => {
          levels[name] = event.target.valueAsNumber;
          chimes.reset();
          save();
        };
      }
      for (const name of Object.keys(enabled)) {
        if (!$('cue-'+name)) continue;
        $('cue-'+name).onchange = event => {
          report('');
          enabled[name] = event.target.checked;
          if (name === 'pace') chimes.reset();
          if (name === 'sound' || name === 'pace') unlock();
          if (name === 'awake') syncLock();
          save();
        };
      }
    }
    dialog.showModal();
    report('');
    unlock();
    refresh();
  }
  function run(active) {
    if (active === running) return;
    running = active;
    chimes.reset();
    syncLock();
  }
  refresh();
  return {
    open, run, unlock,
    get tolerance() { return levels.tolerance/100; },
    pace(target,flow,quiet=false) {
      const limit = target * this.tolerance;
      const state = !target ? 'hold' : flow < target-limit ? 'slow' : flow > target+limit ? 'fast' : 'right';
      if (on('pace') && visible && running && levels.volume) {
        const alert = !quiet && (state === 'slow' || state === 'fast');
        chimes.update(audio,alert ? state : null,levels.volume);
      }
      return state;
    },
    cue(step,wait=false,quiet=false) {
      if (step === previous) return;
      previous = step;
      chimes.reset();
      if (!quiet) play(step === 'end',wait);
    },
    reset() {
      run(false);
      previous = null;
      dialog?.close();
    }
  };
}
