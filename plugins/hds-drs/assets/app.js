const elements = {
  connection: document.getElementById('connection'),
  connectionLabel: document.getElementById('connection-label'),
  settings: document.getElementById('drs-settings'),
  pourSettings: document.getElementById('pour-settings'),
  useFree: document.getElementById('drs-use-free'),
  brewStatus: document.getElementById('drs-brew-status'),
  restoreGhost: document.getElementById('drs-restore-ghost'),
  readout: document.getElementById('drs-readout'),
  weight: document.getElementById('weight-value'),
  targetStatus: document.getElementById('target-status'),
  targetProgress: document.getElementById('target-progress'),
  timer: document.getElementById('timer'),
  flow: document.getElementById('flow'),
  ratio: document.getElementById('ratio'),
  dose: document.getElementById('dose'),
  extraction: document.getElementById('extraction'),
  tare: document.getElementById('drs-tare'),
  timerAction: document.getElementById('timer-action'),
  rearmEspresso: document.getElementById('rearm-espresso'),
  recipeAction: document.getElementById('recipe-action'),
  brewActions: document.getElementById('brew-actions'),
  recipeStartStatus: document.getElementById('recipe-start-status'),
  shotStatus: document.getElementById('shot-status'),
  shotBackLive: document.getElementById('shot-back-live'),
  ghostSummary: document.getElementById('ghost-summary'),
  shotResult: document.getElementById('shot-result'),
  shotResultWeight: document.getElementById('shot-result-weight'),
  shotResultDetail: document.getElementById('shot-result-detail'),
  shotResultFlow: document.getElementById('shot-result-flow'),
  shotResultTarget: document.getElementById('shot-result-target'),
  shotResultRange: document.getElementById('shot-result-range'),
  exportCsv: document.getElementById('export-csv'),
  exportJson: document.getElementById('export-json'),
  openRecipes: document.getElementById('open-recipes'),
  viewPractice: document.getElementById('view-practice'),
  brewingModes: document.getElementById('brewing-modes'),
  brewMethod: document.getElementById('brew-method'),
  modePour: document.getElementById('mode-pour'),
  modeEspresso: document.getElementById('mode-espresso'),
  workflowRegion: document.getElementById('workflow-region'),
  workflow: document.getElementById('workflow-mode'),
  workflowStatus: document.getElementById('workflow-status'),
  brewMetrics: document.getElementById('brew-metrics'),
  weightFigure: document.getElementById('weight-figure'),
  practicePanel: document.getElementById('flow-practice-panel'),
  practiceTargetControls: document.getElementById('practice-target-controls'),
  practiceFlow: document.getElementById('practice-flow'),
  practiceMeter: document.getElementById('practice-meter'),
  practiceRange: document.getElementById('practice-range'),
  practiceVariation: document.getElementById('practice-variation'),
  practiceInBand: document.getElementById('practice-in-band'),
  shotHeading: document.getElementById('shot-heading'),
};
const controls = document.querySelectorAll('[data-command]');
const brewModeButtons = [[elements.modePour, 0, 'drs pour'], [elements.modeEspresso, 1, 'drs espresso']];
const workflowButtons = [['free', elements.useFree], ['recipe', elements.openRecipes], ['practice', elements.viewPractice]];
const brewMethodKey = 'openscale.drs-brew-method/v1';
let lastConfirmedMode = null;
try {
  const saved = window.localStorage.getItem(brewMethodKey);
  lastConfirmedMode = saved === '0' ? 0 : saved === '1' ? 1 : null;
} catch {}
const recorder = makeDrsRecorder();
const practiceRuns = makeDrsPracticeRuns();
const state = {
  enabled: false,
  weight: 0,
  timer: 0,
  timerRunning: false,
  extraction: false,
  mode: null,
  flow: 0,
  ratio: 0,
  dose: 0,
  startPhase: null,
};
const targets = makeDrsTargets(mode => state.enabled && state.extraction && state.mode === mode &&
  recorder.position()?.phase !== DrsPhase.finished ? state.dose : null, render);
const brewTools = makeDrsBrewTools(recorder, targets.settings, showShot);
const historyPanel = makeDrsHistoryPanel(visibleBrew, showShot, () => state.mode === 0, () => !modernBrewBusy());
const recipeGuide = makeDrsRecipeGuide(sendCommand, render, clearPreviousTrace);
const methodSwitch = makeDrsMethodSwitch(sendCommand, render);
const recipePlanSync = makeDrsRecipePlanSync(recipeGuide.selected, showShot);

let socket = null;
let retryTimer = null;
let timerRequest;
let timerMessage = '';
let timerInRecipe = false;
let guidanceLocked = false;
let recipeBrewIssue;
let workflowPending = null;
let unconfirmedWorkflowRecipe = null;
let dismissedTrace;
const workflowExitNotice = 'Exit extraction before switching workflows.';
const startPhases = ['idle', 'taring', 'awaiting_water', 'awaiting_drop', 'tare_failed'];
const startStatus = {
  taring: 'Taring scale', awaiting_water: 'Waiting for first pour', awaiting_drop: 'Waiting for first drops',
  tare_failed: 'Tare did not complete. Try again.',
};

function observeBrewMethod(mode) {
  methodSwitch.observe(mode);
  state.mode = mode;
  if (mode === null || mode === lastConfirmedMode) return;
  lastConfirmedMode = mode;
  try { window.localStorage.setItem(brewMethodKey, String(mode)); } catch {}
}

function formatMinutes(seconds, minDigits = 2) {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${String(minutes).padStart(minDigits, '0')}:${String(rest).padStart(2, '0')}`;
}

function formatHeldTimer(seconds) {
  return seconds < 60 ? `${seconds}s` : formatMinutes(seconds, 1);
}

function visibleBrew() {
  const shot = recorder.visible();
  return shot?.[drsPracticeKey] || (shot?.result && practiceRuns.has(shot)) ? null : shot;
}

function showableTrace(shot) {
  if (shot && dismissedTrace?.id === shot.id && (dismissedTrace.origin === shot.origin_ms ||
      (dismissedTrace.capture && dismissedTrace.capture === shot[drsCaptureKey]))) return null;
  return shot;
}

function clearPreviousTrace(shot = visibleBrew()) {
  if (shot?.phase === DrsPhase.finished) dismissedTrace = { id: shot.id, origin: shot.origin_ms, capture: shot[drsCaptureKey] };
  brewTools.clearPractice();
  if (historyPanel.isArchived()) historyPanel.showLive();
}

function withBrewTarget(shot) {
  const target = brewTools.targetFor(shot);
  return target ? { ...shot, ...target, dashboardTarget: shot.mode === 1 } : shot;
}

function showTarget(weight, status, shot, formattedWeight, rangeStatus) {
  if (!Number.isFinite(shot?.target_g)) {
    const text = shot?.target_g === null ? (shot.dashboardTarget ? 'Dashboard target off' : 'No target set') : '';
    weight.removeAttribute('data-target');
    if (status.textContent !== text) status.textContent = text;
    if (rangeStatus) rangeStatus.hidden = true;
    return Boolean(text);
  }
  const value = Number(formattedWeight);
  const upper = shot.target_max_g ?? shot.target_g;
  const kind = value < shot.target_min_g ? 'below' : value > upper ? 'above' : 'in-range';
  const difference = Math.abs(value - shot.target_g).toFixed(shot.precision);
  const label = kind === 'in-range' ? 'In range' : `${difference} g ${kind === 'below' ? 'under' : 'over'}`;
  const band = shot.target_max_g === undefined ? '' :
    ` (${shot.target_min_g.toFixed(shot.precision)}\u2013${upper.toFixed(shot.precision)} g)`;
  const target = `${shot.dashboardTarget ? 'Dashboard target' : 'Target'} ${shot.target_g.toFixed(shot.precision)} g${band}`;
  const text = rangeStatus ? target : `${target} | ${label}`;
  weight.setAttribute('data-target', kind);
  if (status.textContent !== text) status.textContent = text;
  if (rangeStatus) {
    if (rangeStatus.textContent !== label) rangeStatus.textContent = label;
    rangeStatus.hidden = false;
  }
  return true;
}

function showGhost(shot, practicing, flowTarget) {
  const selected = practicing ? null : historyPanel.reference();
  const archived = historyPanel.isArchived();
  const pourOver = archived ? shot?.mode !== 1 : state.mode === 0;
  const reference = pourOver ? selected : null;
  const self = reference && shot && historyPanel.metadata(shot)?.key === reference.entry.key;
  const referenceOnly = reference && !archived && (self || shot?.mode === 1);
  const actual = referenceOnly ? null : shot;
  const ghost = self && archived ? null : reference?.shot ?? null;
  const availablePlan = workflowPending ? workflowPending.plan : recipePlanSync.pending() ? null : recipeGuide.plan();
  const plan = !archived && !practicing && state.enabled && state.mode === 0 ? availablePlan : null;
  window.renderDrsCharts(actual, ghost, flowTarget, plan);
  elements.ghostSummary.hidden = !reference;
  if (!reference) return;
  const point = actual?.samples.at(-1);
  const target = ghost && point ? drsReferenceWeight(ghost.samples, point.timer_elapsed_ms) : null;
  const delta = target === null ? null : Number((point.weight_g - target).toFixed(1));
  const comparison = !ghost ? 'Showing reference' : delta !== null
    ? `${delta >= 0 ? '+' : ''}${delta.toFixed(1)} g vs reference`
    : !archived && !Number.isFinite(point?.timer_elapsed_ms) ? 'Ready for live comparison' : 'No reference at this time';
  const summary = `Reference: ${drsReferenceTitle(reference.entry)}${reference.shot.partial ? ' (partial)' : ''} | ${comparison}`;
  if (elements.ghostSummary.textContent !== summary) elements.ghostSummary.textContent = summary;
}

function showPractice(practice, livePractice) {
  elements.readout.classList.toggle('practice', Boolean(practice));
  elements.practiceFlow.hidden = !practice;
  elements.practicePanel.hidden = !livePractice;
  elements.weightFigure.hidden = Boolean(livePractice);
  elements.brewMetrics.hidden = Boolean(practice);
  elements.shotHeading.textContent = livePractice ? 'Flow trace' : 'Shot trace';
  if (!practice) return;
  const { sample, flow, result } = practice;
  const value = sample?.flow_g_s;
  elements.practiceFlow.textContent = value === undefined ? '\u2014' : `${value.toFixed(1)} g/s`;
  const bounds = flow?.enabled ? drsFlowBounds(flow.target, flow.tolerance) : null;
  const { lower = 0, upper = 0 } = bounds ?? {};
  const kind = !bounds || value === undefined ? null : value < lower ? 'below' : value > upper ? 'above' : 'in-range';
  const status = { below: 'Pour faster', above: 'Pour slower', 'in-range': 'In range' }[kind];
  elements.practiceRange.hidden = !bounds;
  if (bounds) elements.practiceRange.textContent = `${lower.toFixed(1)}\u2013${upper.toFixed(1)} g/s${status ? ` | ${status}` : ''}`;
  elements.practiceMeter.hidden = value === undefined;
  elements.practiceMeter.max = Math.max(15, upper);
  elements.practiceMeter.value = value ?? 0;
  if (kind) elements.practiceMeter.setAttribute('data-target', kind);
  else elements.practiceMeter.removeAttribute('data-target');
  elements.practiceVariation.textContent = result ? `${result.deviation.toFixed(2)} g/s` : '\u2014';
  elements.practiceInBand.textContent = result?.inBand != null ? `${result.inBand.toFixed(0)}%` : '\u2014';
}

function showShot() {
  const live = visibleBrew();
  historyPanel.record(live);
  const practice = brewTools.selected() ? brewTools.practice() : null;
  const archived = historyPanel.isArchived();
  const livePractice = !archived && practice;
  elements.shotBackLive.hidden = !archived;
  const shot = livePractice ? practice.shot : historyPanel.displayed(showableTrace(live));
  const liveShot = !practice && state.enabled && state.extraction &&
    (live?.phase === DrsPhase.waiting || live?.phase === DrsPhase.brewing) ? withBrewTarget(live) : null;
  const liveWeight = state.weight.toFixed(Number.isFinite(liveShot?.target_g) ? liveShot.precision : 1);
  elements.weight.textContent = liveWeight;
  showTarget(elements.weight, elements.targetStatus, liveShot, liveWeight);
  const progress = elements.targetProgress;
  progress.hidden = !Number.isFinite(liveShot?.target_g);
  if (!progress.hidden) {
    progress.value = Math.max(0, Math.min(1, Number(liveWeight) / liveShot.target_g));
    const tone = elements.weight.getAttribute('data-target');
    if (progress.getAttribute('data-target') !== tone) progress.setAttribute('data-target', tone);
  }

  showPractice(practice, livePractice);
  const practiceTarget = livePractice && (practice.flow ?? (targets.practiceReady() ? practice.flowPreview : null));
  showGhost(shot ?? null, livePractice, practiceTarget?.enabled ? practiceTarget.target : null);
  const result = livePractice ? null : shot?.result;
  const canExport = Boolean(result && shot.samples.length);
  elements.exportCsv.disabled = !canExport;
  elements.exportJson.disabled = !canExport;
  const practiceStatus = pourGuideMode() !== 'free' && !state.timerRunning
    ? 'Free brewing required'
    : practice?.status;
  const status = livePractice ? practiceStatus :
    archived ? (shot.partial ? 'Saved partial shot' : 'Saved shot') :
    recipeGuide.shown() && recipeGuide.awaitingWater() ? 'Ready to pour' :
    !shot ? 'No recorded shot' : result ?
    (canExport ? (shot.partial ? 'Partial recording' : 'Shot complete') : 'No curve recorded') :
    (shot.phase === DrsPhase.waiting ? 'Waiting for first drop' :
      shot.phase === DrsPhase.finished ? 'Waiting for result' :
        shot.partial ? 'Recording partial shot' : 'Recording');
  if (elements.shotStatus.textContent !== status) elements.shotStatus.textContent = status;
  const finalWeight = result ? result.weight_g.toFixed(shot.precision) : '';
  const detail = result ? ` | ${formatHeldTimer(result.timer_seconds)} | ` +
    `1:${result.ratio.toFixed(shot.precision)}` : '';
  const flow = result ? `Avg ${result.average_flow_g_s.toFixed(2)} g/s | ` +
    `Peak ${result.peak_flow_g_s.toFixed(2)} g/s` : '';
  elements.shotResultWeight.textContent = result ? `${finalWeight} g` : '';
  elements.shotResultDetail.textContent = detail;
  elements.shotResultFlow.textContent = flow;
  elements.shotResultTarget.hidden = !showTarget(
    elements.shotResultWeight, elements.shotResultTarget,
    result && !archived ? withBrewTarget(shot) : result ? shot : null,
    finalWeight, elements.shotResultRange);
  elements.shotResult.hidden = !result;
}

function sendCommand(command) {
  if (!state.enabled || socket?.readyState !== WebSocket.OPEN || !methodSwitch.permits(command)) return false;
  socket.send(command);
  return true;
}

function drsTimerActive() {
  return state.enabled && (state.timerRunning || (state.mode === 1 && recorder.position()?.phase === DrsPhase.waiting));
}

function modernBrewControls() {
  return state.startPhase !== null;
}

function brewArming() {
  return state.enabled && ['taring', 'awaiting_water', 'awaiting_drop'].includes(state.startPhase);
}

function modernBrewActive() {
  return state.enabled && (state.timerRunning || brewArming());
}

function modernBrewBusy() {
  return modernBrewControls() && state.enabled && (modernBrewActive() || Boolean(timerRequest?.modern));
}

function clearTimerRequest() {
  clearTimeout(timerRequest?.timeout);
  timerRequest = undefined;
}

function trackTimerAction(wasActive, legacyStart, modern = false) {
  clearTimerRequest();
  timerMessage = '';
  if (legacyStart) elements.recipeStartStatus.textContent = 'Starting recipe...';
  const timeout = setTimeout(() => {
    timerRequest = undefined;
    if (!wasActive) practiceRuns.cancel();
    if (modern) timerMessage = wasActive ? 'Stop not confirmed. Check the scale.' : 'Start not confirmed. Check the scale.';
    if (legacyStart) elements.recipeStartStatus.textContent = 'Start not confirmed. Check the scale.';
    render();
  }, 2500);
  timerRequest = { wasActive, mode: state.mode, legacyStart, modern, timeout, phase: state.startPhase,
    cancelBeforeAck: modern && wasActive && !modernBrewActive() };
  if (!wasActive) clearPreviousTrace();
  render();
}

function observeBrewStart(message, wasRunning) {
  const status = message.type === 'status';
  const phase = status ? message.drs_start : message.drs?.start;
  if (!state.enabled && timerRequest?.modern) clearTimerRequest();
  if (!startPhases.includes(phase)) {
    return;
  }
  const previous = state.startPhase;
  state.startPhase = phase;
  if (previous !== phase || wasRunning !== state.timerRunning) timerMessage = '';
  const request = timerRequest;
  if (!request?.modern) return;
  const active = modernBrewActive();
  if (!state.enabled || state.mode !== request.mode) clearTimerRequest();
  else if (request.wasActive) {
    if (active && request.cancelBeforeAck) timerRequest = { ...request, cancelBeforeAck: false };
    else if (!active && (!request.cancelBeforeAck || !status)) clearTimerRequest();
  } else if (active || (phase === 'tare_failed' && (request.phase !== phase || !status))) {
    clearTimerRequest();
    if (active && historyPanel.isArchived()) historyPanel.showLive();
  }
}

function brewStartStatus() {
  if (timerRequest?.modern) return timerRequest.wasActive ? 'Stopping...' : 'Waiting for scale...';
  return timerMessage || startStatus[state.startPhase] || '';
}

function placeTimerAction(inRecipe) {
  if (timerInRecipe === inRecipe) return;
  timerInRecipe = inRecipe;
  const focused = document.activeElement === elements.timerAction;
  const host = inRecipe ? elements.recipeAction.parentElement : elements.brewActions;
  host.append(elements.timerAction);
  if (focused && !elements.timerAction.disabled) elements.timerAction.focus({ preventScroll: true });
}

function pourGuideMode() {
  return state.enabled && state.mode === 0 && recipeGuide.selected() ? 'recipe' : drsScaleGuideMode();
}

function showModeButton(button, selected, disabled) {
  const pressed = String(selected);
  if (button.getAttribute('aria-pressed') !== pressed) button.setAttribute('aria-pressed', pressed);
  button.disabled = disabled;
}

function showBrewingModes(pourOver, busy, workflow) {
  const pending = Boolean(workflowPending);
  const displayedMode = state.mode ?? lastConfirmedMode;
  elements.brewingModes.hidden = busy;
  for (const [button, mode] of brewModeButtons)
    showModeButton(button, displayedMode === mode, !state.enabled || pending || busy || targets.doseSaving() || methodSwitch.pending());
  const method = displayedMode === 0 ? 'pour-over' : displayedMode === 1 ? 'espresso' : '';
  if (elements.brewMethod.getAttribute('data-mode') !== method) elements.brewMethod.setAttribute('data-mode', method);

  const hideWorkflow = !state.enabled || !pourOver || busy;
  if (state.mode === 1 && document.activeElement && elements.workflowRegion.contains(document.activeElement))
    elements.modeEspresso.focus();
  if (elements.workflowRegion.inert !== hideWorkflow) {
    elements.workflowRegion.inert = hideWorkflow;
    elements.workflowRegion.setAttribute('aria-hidden', String(hideWorkflow));
  }
  if (pending && elements.workflow.getAttribute('aria-busy') !== 'true') elements.workflow.setAttribute('aria-busy', 'true');
  else if (!pending && elements.workflow.getAttribute('aria-busy') === 'true') elements.workflow.removeAttribute('aria-busy');
  for (const [mode, button] of workflowButtons) {
    const waiting = mode === workflowPending?.destination && !hideWorkflow;
    showModeButton(button, mode === workflow, hideWorkflow || targets.doseSaving() || methodSwitch.pending() || (pending && !waiting));
    if (waiting && button.getAttribute('aria-disabled') !== 'true') button.setAttribute('aria-disabled', 'true');
    else if (!waiting && button.getAttribute('aria-disabled') === 'true') button.removeAttribute('aria-disabled');
  }
  if (elements.workflow.getAttribute('data-mode') !== workflow) elements.workflow.setAttribute('data-mode', workflow);
  if ((!state.extraction && elements.workflowStatus.textContent === workflowExitNotice) || !pourOver)
    elements.workflowStatus.textContent = '';
}

function applyFreeWorkflow(practice) {
  brewTools.select(practice);
  if (practice && historyPanel.isArchived()) historyPanel.showLive();
}

function finishFreeWorkflow(request, error) {
  if (workflowPending !== request) return false;
  clearTimeout(request.timeout);
  workflowPending = null;
  elements.workflowStatus.textContent = error ?? '';
  if (error === undefined) applyFreeWorkflow(request.destination === 'practice');
  return true;
}

function reconcileFreeWorkflow() {
  const liveRecipe = recipeGuide.identity();
  if (unconfirmedWorkflowRecipe !== null && unconfirmedWorkflowRecipe !== liveRecipe) {
    unconfirmedWorkflowRecipe = null;
  }
  const request = workflowPending;
  if (!request) return;
  if (socket !== request.connection || !state.enabled || state.mode !== 0 || modernBrewBusy() ||
      drsTimerActive() || recipeGuide.inProgress() || recipeGuide.starting()) {
    finishFreeWorkflow(request, '');
  } else if (liveRecipe !== null && liveRecipe !== request.recipeIdentity) {
    finishFreeWorkflow(request, 'Recipe changed on the scale.');
  } else if (request.applied && liveRecipe === null && drsScaleGuideMode() === 'free') {
    finishFreeWorkflow(request);
  }
}

async function selectFreeWorkflow(practice) {
  if (!state.enabled || elements.workflowRegion.inert || workflowPending || targets.doseSaving() || methodSwitch.pending()) return;
  elements.workflowStatus.textContent = '';
  const guide = pourGuideMode();
  if (guide === 'free' && drsCachedFreeConfirmed()) {
    applyFreeWorkflow(practice);
    render();
    return;
  }
  const needsExit = mode => mode !== 'free' && state.extraction && !modernBrewControls() &&
    (mode !== 'recipe' || !drsDeviceSupportsIdleRecipeSwitch());
  if (needsExit(guide)) {
    elements.workflowStatus.textContent = workflowExitNotice;
    elements.extraction.focus();
    return;
  }
  if (guide !== 'free' && !drsDeviceCanApply()) {
    elements.workflowStatus.textContent = 'Scale guidance unavailable.';
    return;
  }
  const request = {
    connection: socket, destination: practice ? 'practice' : 'free', guide, recipeShown: recipeGuide.shown(),
    recipeIdentity: recipeGuide.identity(),
    plan: recipePlanSync.pending() ? null : recipeGuide.plan(),
  };
  workflowPending = request;
  elements.workflowStatus.textContent = practice ? 'Switching to Practice...' : 'Switching to Free...';
  render();
  try {
    if (guide === 'free') {
      const confirmed = await drsReadBrewMode(true);
      if (workflowPending !== request) return;
      if (!confirmed) throw new Error('Cannot read scale guidance. Try again.');
      if (needsExit(confirmed)) throw new Error(workflowExitNotice);
      if (confirmed === 'free') { finishFreeWorkflow(request); render(); return; }
    }
    await drsTransfer({ version: 2, mode: 'free' });
  } catch (error) {
    if (finishFreeWorkflow(request, error.message || 'Could not stop guidance.')) render();
    return;
  }
  if (workflowPending !== request) return;
  request.applied = true;
  reconcileFreeWorkflow();
  if (workflowPending !== request) {
    render();
    return;
  }
  request.timeout = setTimeout(() => {
    if (workflowPending !== request) return;
    unconfirmedWorkflowRecipe = recipeGuide.identity() === request.recipeIdentity ? request.recipeIdentity : null;
    finishFreeWorkflow(request, 'Scale did not confirm the workflow change.');
    render();
  }, 2500);
  sendCommand('status');
}

function render() {
  const pourOver = state.mode === 0;
  const modern = modernBrewControls();
  const timerActive = drsTimerActive();
  if (timerRequest && !timerRequest.modern && (!state.enabled || !state.extraction || timerRequest.mode !== state.mode ||
      timerRequest.wasActive !== timerActive)) {
    clearTimerRequest();
  }
  const modernBusy = modernBrewBusy();
  const workflowStartBlocked = Boolean(workflowPending) || unconfirmedWorkflowRecipe !== null || (pourOver && drsGuideStatusStale());
  const recipeIssue = !state.enabled ? 'Enable SofronioDRS on the scale to use a recipe.'
    : !pourOver ? 'Switch to Pour over to use a recipe.'
    : modernBusy || timerActive ? 'Finish or stop the current brew to use a recipe.' : '';
  if (recipeIssue !== recipeBrewIssue) {
    recipeBrewIssue = recipeIssue;
    document.dispatchEvent(new CustomEvent('drs-recipe-access', { detail: recipeIssue }));
  }
  if (guidanceLocked !== modernBusy) {
    guidanceLocked = modernBusy;
    historyPanel.updateMode();
  }
  const practice = brewTools.selected();
  const practiceRunning = practice && state.enabled && state.timerRunning;
  const liveGuide = state.enabled && pourOver && recipeGuide.selected();
  const oldGuide = state.enabled && pourOver && !recipeGuide.supported() &&
    (workflowPending ? workflowPending.guide === 'recipe' : Boolean(drsSelectedRecipeName()));
  const guided = !practice && oldGuide;
  const guideMode = pourGuideMode();
  const ghost = state.enabled && state.mode === 0 && !practice && guideMode === 'ghost';
  const practiceBlocked = practice && guideMode !== 'free';
  elements.pourSettings.hidden = !pourOver || modernBusy;
  elements.brewStatus.hidden = !pourOver || workflowPending || (liveGuide && !practice);
  elements.restoreGhost.disabled = !state.enabled || !drsDeviceCanApply();
  const modernStatus = modern ? brewStartStatus() : '';
  if (!workflowPending?.recipeShown) {
    recipeGuide.show(state.enabled && pourOver && !practice, state.weight, modern, modernBusy,
      state.timerRunning ? '' : modernStatus);
  }
  const recipeShown = recipeGuide.shown();
  const liveRecipeBusy = recipeShown && (recipeGuide.inProgress() || recipeGuide.starting());
  elements.recipeAction.disabled = !state.enabled || ((workflowStartBlocked || methodSwitch.pending()) && !liveRecipeBusy);
  elements.brewActions.classList.toggle('unified', modern);
  elements.brewActions.classList.toggle('guided', recipeShown);
  elements.brewActions.classList.toggle('practice-controls', practice);
  elements.practiceTargetControls.hidden = !practice || !pourOver || (modern ? modernBusy : practiceRunning);
  elements.brewActions.hidden = recipeShown && (modern || !state.extraction || liveRecipeBusy || drsDeviceSupportsIdleRecipeSwitch());
  if (modern) {
    const status = recipeShown && !state.timerRunning ? '' : modernStatus;
    if (elements.recipeStartStatus.textContent !== status) elements.recipeStartStatus.textContent = status;
  } else if (!guided || timerActive || !state.extraction) {
    const hint = guided && !timerActive
      ? 'Tare, then start when the scale says Square: Start. Follow the scale display.' : '';
    if (elements.recipeStartStatus.textContent !== hint) elements.recipeStartStatus.textContent = hint;
  }
  if (!modern && guided && !timerActive && !elements.recipeStartStatus.textContent)
    elements.recipeStartStatus.textContent = 'Tare, then start when the scale says Square: Start. Follow the scale display.';
  const recipeBusy = liveRecipeBusy || (modernBusy && recipeShown) || (guided && (timerActive || timerRequest?.legacyStart === true));
  const pourBusy = pourOver && (recipeBusy || (state.enabled && state.timerRunning));
  const workflowGuide = workflowPending?.guide ?? guideMode;
  const workflow = !pourOver ? '' : workflowGuide === 'free' ? (practice ? 'practice' : 'free') :
    workflowGuide === 'recipe' ? 'recipe' : '';
  const showWeightTargets = state.enabled && (!pourOver || workflow === 'free') &&
    !workflowStartBlocked && !modernBusy && !timerActive && !timerRequest;
  targets.showWeight(showWeightTargets ? state.mode : null, modern, methodSwitch.pending());
  showBrewingModes(pourOver, modern ? modernBusy : pourBusy, workflow);
  elements.readout.classList.toggle('recipe-active', recipeBusy);
  const waitingForLiquid = modernBusy && !state.timerRunning && (modernBrewActive() || !timerRequest?.wasActive ||
    timerRequest.cancelBeforeAck);
  const elapsed = waitingForLiquid ? 0 : state.timer;
  elements.timer.textContent = state.mode === 1 ? `${elapsed}s` : formatMinutes(elapsed);
  elements.flow.textContent = (waitingForLiquid || recipeShown && recipeGuide.awaitingWater()) ? '\u2014' : `${state.flow.toFixed(1)} g/s`;
  elements.ratio.textContent = `1:${state.ratio.toFixed(1)}`;
  elements.dose.textContent = `${state.dose.toFixed(1)} g`;
  elements.extraction.textContent = !state.enabled ? 'DRS unavailable'
    : state.extraction ? recipeShown ? 'Exit extraction' : 'Disable extraction'
      : practice ? 'Prepare practice' : guided ? 'Prepare recipe'
      : ghost ? 'Prepare Ghost' : 'Enable extraction';
  const timerCommand = (modern ? modernBusy : timerActive) ? 'drs timer stop' : modern ? 'drs brew start' : 'drs timer start';
  const timerLabel = modern ? (!state.enabled ? 'DRS unavailable' : modernBusy ? 'Stop' : 'Tare & start')
    : timerActive ? (practice ? 'Stop practice' : 'Stop')
      : guided ? 'Start recipe' : ghost ? 'Start Ghost' : practice ? 'Start practice' : 'Start';
  if (elements.timerAction.dataset.command !== timerCommand) elements.timerAction.dataset.command = timerCommand;
  if (elements.timerAction.textContent !== timerLabel) elements.timerAction.textContent = timerLabel;
  elements.timerAction.classList.toggle('active', modern ? modernBusy : timerActive);
  elements.rearmEspresso.hidden = modern || !state.enabled || state.mode !== 1 || !state.extraction || timerActive;
  elements.rearmEspresso.disabled = Boolean(timerRequest);
  controls.forEach(button => {
    const command = button.dataset.command;
    const timer = button === elements.timerAction;
    if (modern) {
      button.hidden = !timer;
      button.disabled = !timer || !state.enabled || (timerRequest?.modern && timerRequest.wasActive) ||
        (!modernBusy && (workflowStartBlocked || methodSwitch.pending() || targets.doseSaving() || !targets.weightReady() ||
          (practice && (practiceBlocked || !targets.practiceReady()))));
      return;
    }
    const start = command === 'drs timer start';
    button.hidden = practice && !(practiceRunning ? timer
      : state.extraction ? timer || button === elements.tare : button === elements.extraction);
    button.disabled = button.hidden || !state.enabled || (workflowStartBlocked && !state.timerRunning) ||
      (recipeShown && (timer || button === elements.tare)) ||
      (timer && (!state.extraction || Boolean(timerRequest))) ||
      (practiceBlocked && !state.extraction && button === elements.extraction) ||
      (start && (methodSwitch.pending() || !targets.weightReady() || (practice && (state.mode !== 0 || practiceBlocked || !targets.practiceReady()))));
  });
  const primary = modern || state.extraction && (!practiceBlocked || timerActive) ? elements.timerAction : elements.extraction;
  for (const button of [elements.extraction, elements.timerAction]) {
    button.classList.toggle('primary', (modern || !recipeShown) && button === primary);
  }
  placeTimerAction(modern && recipeShown);
  showShot();
}

function setConnection(connected) {
  elements.connectionLabel.textContent = connected ? 'online' : 'offline';
  elements.connection.title = connected ? 'Online' : 'Offline';
  elements.connection.classList.toggle('online', connected);
  elements.connection.classList.toggle('offline', !connected);
}

function applyStatus(message) {
  const weight = state.enabled ? message.drs_weight : message.grams;
  if (Number.isFinite(weight)) state.weight = weight;
  if (Number.isFinite(message.timer_seconds)) state.timer = message.timer_seconds;
  if (typeof message.timer_running === 'boolean') state.timerRunning = message.timer_running;
  if (typeof message.drs_extraction === 'boolean') state.extraction = message.drs_extraction;
  if (Number.isFinite(message.drs_flow)) state.flow = message.drs_flow;
  if (Number.isFinite(message.drs_ratio)) state.ratio = message.drs_ratio;
  if (Number.isFinite(message.drs_dose)) state.dose = message.drs_dose;
  if (state.enabled) {
    recipeGuide.observe(message, 'drs_guide');
    recorder.status(message.drs_shot, message.interval_ms, message.ms, message.drs_start === 'tare_failed');
  } else {
    recorder.disable();
  }
}

function applyWeight(message) {
  state.weight = message.grams;
  const drs = message.drs;
  if (!state.enabled) {
    recorder.disable();
    return;
  }
  if (Number.isFinite(drs.weight)) state.weight = drs.weight;
  state.extraction = drs.extract === 1;
  if (Number.isFinite(drs.flow)) state.flow = drs.flow;
  if (Number.isFinite(drs.ratio)) state.ratio = drs.ratio;
  if (Number.isFinite(drs.dose)) state.dose = drs.dose;
  if (Number.isFinite(drs.timer)) state.timer = drs.timer;
  state.timerRunning = drs.trun === 1;
  recipeGuide.observe(drs, 'guide');
  if (recorder.weight(drs, message.ms) && socket?.readyState === WebSocket.OPEN) socket.send('status');
}

function handleMessage(event) {
  let message;
  try {
    message = JSON.parse(event.data);
  } catch (error) {
    return;
  }
  if (!message || typeof message !== 'object') return;
  const status = message.type === 'status';
  const enabled = status ? message.drs_enabled === true : message.drs?.enabled === 1;
  const mode = status ? message.drs_mode : message.drs?.mode;
  if ((!status && !Number.isFinite(message.grams)) || (enabled && mode !== 0 && mode !== 1)) return;
  const previousMode = state.mode;
  const wasRunning = state.timerRunning;
  const wasArming = brewArming();
  const previousBrew = visibleBrew();
  const previousRecipe = recipeGuide.identity();
  state.enabled = enabled;
  observeBrewMethod(enabled ? mode : null);
  if (status) applyStatus(message);
  else applyWeight(message);
  if (enabled && (status ? message.drs_extraction === false : message.drs.extract === 0))
    drsObserveDefaultDose(mode, status ? message.drs_dose : message.drs.dose);
  observeBrewStart(message, wasRunning);
  const arming = !wasArming && brewArming();
  if (arming) clearPreviousTrace(previousBrew);
  const currentRecipe = recipeGuide.identity();
  const departed = previousRecipe !== null && currentRecipe === null;
  if (state.enabled && (drsObserveGuideRevision(status ? message.drs_guide_revision : message.drs.guide_revision) ||
      (state.mode === 0 && !drsHasGuideRevision() && (previousRecipe !== currentRecipe || (arming && currentRecipe)))))
    recipePlanSync.refresh(!drsHasGuideRevision() && departed);
  reconcileFreeWorkflow();
  if (state.enabled && state.mode === 0 && recipeGuide.inProgress() && brewTools.selected()) brewTools.select(false);
  const practiceFree = currentRecipe === null ? drsPracticeGuidanceFree() : false;
  brewTools.observe(state, practiceRuns.observe(recorder.visible(), state, practiceFree, drsCurrentBoot()));
  const live = visibleBrew();
  if (state.mode === 0 && historyPanel.isArchived() && historyPanel.reference() && live?.phase === DrsPhase.brewing &&
      (previousBrew?.phase !== live.phase || previousBrew[drsCaptureKey] !== live[drsCaptureKey])) historyPanel.showLive();
  if (state.mode !== previousMode) {
    if (state.mode !== 0) brewTools.select(false);
    historyPanel.updateMode();
  }
  render();
}

function connect() {
  const connection = new WebSocket(`${location.protocol === 'https:' ? 'wss://' : 'ws://'}${location.host}/snapshot`);
  socket = connection;
  connection.addEventListener('open', () => {
    if (socket !== connection) return;
    setConnection(true);
    connection.send('status');
    drsProbeOnConnect();
  });
  connection.addEventListener('message', event => {
    if (socket === connection) handleMessage(event);
  });
  connection.addEventListener('close', () => {
    if (socket !== connection) return;
    if (workflowPending) finishFreeWorkflow(workflowPending, 'Scale disconnected before the switch completed.');
    unconfirmedWorkflowRecipe = null;
    setConnection(false);
    state.enabled = false;
    observeBrewMethod(null);
    state.startPhase = null;
    timerMessage = '';
    clearTimerRequest();
    recipePlanSync.reset();
    recipeGuide.disconnect();
    brewTools.disconnect();
    recorder.disconnect();
    practiceRuns.disconnect();
    drsProbeOnClose();
    render();
    scheduleReconnect();
  });
  connection.addEventListener('error', () => connection.close());
}

function scheduleReconnect() {
  if (retryTimer) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    connect();
  }, 2000);
}

function downloadShot(format) {
  if (brewTools.selected() && !historyPanel.isArchived()) return;
  const shot = historyPanel.displayed(showableTrace(visibleBrew()));
  if (!shot?.result || !shot.samples.length) return;
  const csv = format === 'csv';
  const data = drsTraceJson(shot, historyPanel.metadata(shot));
  const body = csv ? drsExportCsv(data) : JSON.stringify(data, null, 2);
  const file = new Blob([body], { type: csv ? 'text/csv;charset=utf-8' : 'application/json' });
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = `drs-shot-${shot.id}.${format}`;
  document.body.append(link);
  link.click();
  link.remove();
  drsCloseMenu(elements.settings);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

controls.forEach(button => {
  button.addEventListener('click', () => {
    const command = button.dataset.command;
    if (button.disabled || !sendCommand(command)) return;
    if (button === elements.timerAction) {
      if (command === 'drs timer stop') {
        if (!state.timerRunning) practiceRuns.cancel();
      } else if (brewTools.selected()) {
        practiceRuns.start(drsCurrentBoot());
      }
      if (modernBrewControls()) {
        trackTimerAction(command === 'drs timer stop', false, true);
        return;
      }
      const start = command === 'drs timer start';
      trackTimerAction(!start, start && !recipeGuide.supported() && Boolean(drsSelectedRecipeName()));
    }
  });
});
elements.rearmEspresso.addEventListener('click', () => {
  if (elements.rearmEspresso.hidden || elements.rearmEspresso.disabled || !sendCommand('drs timer zero')) return;
  drsCloseMenu(elements.settings);
});
for (const [button, mode, command] of brewModeButtons) {
  button.addEventListener('click', () => {
    if (!button.disabled && state.mode !== mode) methodSwitch.submit(mode, command);
  });
}
elements.exportCsv.addEventListener('click', () => downloadShot('csv'));
elements.exportJson.addEventListener('click', () => downloadShot('json'));
elements.shotBackLive.addEventListener('click', () => {
  historyPanel.showLive();
  elements.shotHeading.focus();
});
elements.useFree.addEventListener('click', () => selectFreeWorkflow(false));
elements.viewPractice.addEventListener('click', () => selectFreeWorkflow(true));
document.addEventListener('drs-device', () => {
  if (drsScaleGuideMode() !== 'free') brewTools.select(false);
  const label = drsGuidanceLabel();
  if (elements.brewStatus.textContent !== label) elements.brewStatus.textContent = label;
  render();
});
document.addEventListener('drs-show-brew', () => {
  if (!state.timerRunning && !modernBrewBusy()) brewTools.select(false);
  render();
  const next = modernBrewControls() ? elements.timerAction : state.mode === 1 ? elements.modePour : recipeGuide.shown() ? elements.recipeAction
    : state.extraction ? elements.tare : elements.extraction;
  (next.disabled ? document.getElementById('settings-toggle') : next).focus();
});
render();
connect();
