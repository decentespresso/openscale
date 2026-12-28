const drsDeviceEndpoint = '/api/drs/brew-config';
const drsChoiceKey = 'openscale.drs-active-brew/v1';
const drsMissingDeviceApi = Symbol();
const drsUnsupportedDeviceApi = Symbol();
const drsProbeDelays = [500, 1000, 2000];
const drsDoseMethods = ['pour', 'espresso'];
let drsDevice = null;
let drsConnection = null;
let drsProbe = null;
let drsProbeResult;
let drsProbeTimer;
let drsTransferLink = null;
let drsAppliedRecipe = null;
let drsRecipePlan = null;
let drsLastDoseRefresh = -Infinity;
let drsGuideRevision = 0;
let drsReadGuideRevision = 0;

function drsNotifyDevice() {
  document.dispatchEvent(new Event('drs-device'));
}

function drsDeviceAvailable() {
  return drsConnection !== null && drsDevice !== null;
}

function drsCurrentBoot() {
  return drsDeviceAvailable() ? `${drsDevice.device_id}:${drsDevice.boot_id}` : null;
}

function drsDeviceCanApply() {
  return drsDeviceAvailable() && !drsTransferLink;
}

function drsRecipeDeviceIssue() {
  if (!drsConnection) return 'Connect to the scale to use a recipe.';
  if (drsProbeResult === undefined) return 'Checking scale guidance...';
  if (drsProbeResult === drsMissingDeviceApi || drsProbeResult === drsUnsupportedDeviceApi)
    return 'This firmware does not support recipe guidance.';
  if (drsProbeResult === null) return 'Cannot read scale status. Retrying...';
  if (drsTransferLink || drsDevice.state === 'pending') return 'A guidance change is in progress.';
  return drsDevice.ready ? '' : 'The scale is busy. Wait until it is idle.';
}

function drsRecipeNeedsRefresh() {
  return drsConnection && !drsTransferLink &&
    (drsProbeResult === null || (drsDevice && (!drsDevice.ready || drsDevice.state === 'pending')));
}

function drsDeviceSupportsIdleRecipeSwitch() {
  return drsDevice?.idle_recipe_switch === true;
}

function drsCustomRecipeName() {
  return drsDevice?.custom_recipe ?? null;
}

function drsSelectedRecipeName() {
  return drsDevice?.mode === 'recipe' ? drsDevice.name : null;
}

function drsConfirmedRecipe(name) {
  return !drsGuideStatusStale() && drsSelectedRecipeName() === name && drsSameBoot(drsDevice, drsAppliedRecipe?.device) &&
    drsDevice.id === drsAppliedRecipe.device.id ? drsAppliedRecipe.recipe : null;
}

function drsSelectedRecipeSteps(guide) {
  if (!guide || drsGuideStatusStale() || drsSelectedRecipeName() !== guide.name) return null;
  const recipe = drsDevice.recipe_plan ?? drsConfirmedRecipe(guide.name);
  return recipe?.name === guide.name && Array.isArray(recipe.steps) && recipe.steps.length <= drsRecipeStepLimit &&
    guide.count === recipe.steps.length && (!Number.isFinite(guide.dose_g) || Math.round(guide.dose_g * 10) === recipe.dose_dg)
    ? recipe.steps : null;
}

function drsSelectedRecipePlan(guide) {
  return drsRecipePlan && drsSelectedRecipeSteps(guide) ? drsRecipePlan : null;
}

function drsScaleGuideMode() {
  return drsDevice?.mode ?? 'free';
}

function drsHasGuideRevision() {
  return drsGuideRevision !== 0;
}

function drsGuideStatusStale() {
  return drsGuideRevision !== drsReadGuideRevision;
}

function drsCachedFreeConfirmed() {
  return (!drsHasGuideRevision() && drsProbeResult === drsMissingDeviceApi) ||
    (drsHasGuideRevision() && !drsGuideStatusStale() && drsDevice?.mode === 'free' && drsDevice.state !== 'pending');
}

function drsPracticeGuidanceFree() {
  if (drsGuideStatusStale()) return null;
  if (drsProbeResult === drsMissingDeviceApi) return true;
  return drsDevice && drsProbeResult === drsDevice && drsDevice.state !== 'pending' ? drsDevice.mode === 'free' : null;
}

function drsObserveGuideRevision(revision) {
  if (!drsConnection || !drsUint32(revision) || revision === 0 || revision === drsGuideRevision) return false;
  drsGuideRevision = revision;
  clearTimeout(drsProbeTimer);
  drsProbeCapability(drsConnection);
  return true;
}

function makeDrsRecipePlanSync(recipeSelected, onChange) {
  let request;
  function refresh(recheckDeparture = false) {
    const pending = drsRefreshDevice();
    if (request?.pending === pending) {
      request.recheckDeparture ||= recheckDeparture;
      return;
    }
    const next = { pending, recheckDeparture };
    request = next;
    pending.finally(() => {
      if (request !== next) return;
      request = undefined;
      if (next.recheckDeparture && !recipeSelected() && drsScaleGuideMode() === 'recipe') refresh();
      else onChange();
    });
  }
  return { refresh, pending: () => Boolean(request), reset: () => { request = undefined; } };
}

function makeDrsMethodSwitch(send, onChange) {
  let request;
  function clear() {
    clearTimeout(request?.timeout);
    request = undefined;
  }
  return {
    pending: () => Boolean(request),
    permits: command => !request || !['drs brew start', 'drs recipe start', 'drs timer start'].includes(command),
    observe(mode) { if (mode === null || request?.mode === mode) clear(); },
    submit(mode, command) {
      if (request || !send(command)) return;
      request = { mode, timeout: setTimeout(() => { clear(); onChange(); }, 2500) };
      onChange();
    },
  };
}

function drsDoseInRange(value) {
  return Number.isInteger(value) && value >= 10 && value <= 1000;
}

function drsReadDefaultDoses(device) {
  const doses = device?.default_doses_dg;
  const update = device?.dose_update;
  return doses && drsDoseMethods.every(method => drsDoseInRange(doses[method])) && drsUint32(update?.id) &&
    ['idle', 'pending', 'applied', 'rejected'].includes(update.state) ? doses : null;
}

function drsDefaultDoseState(mode) {
  const method = drsDoseMethods[mode];
  const doses = drsReadDefaultDoses(drsDevice);
  return method && doses ? { method, decigrams: doses[method], scale: drsCurrentBoot() } : null;
}

function drsObserveDefaultDose(mode, grams) {
  if (drsTransferLink || drsProbe || !Number.isFinite(grams)) return;
  const known = drsDefaultDoseState(mode);
  const decigrams = Math.round(grams * 10);
  if (!known || !drsDoseInRange(decigrams) || known.decigrams === decigrams) return;
  const now = performance.now();
  if (now - drsLastDoseRefresh < 2000) return;
  drsLastDoseRefresh = now;
  drsRefreshDevice();
}

function drsGuidanceLabel() {
  if (!drsDeviceAvailable()) return '';
  if (drsTransferLink && !drsTransferLink.dose) return 'Applying guidance...';
  if (drsDevice.mode === 'free') return '';
  return (drsDevice.mode === 'recipe' ? 'Recipe: ' : 'Ghost: ') + drsDevice.name;
}

function drsRestorableGhost() {
  if (drsDevice?.mode !== 'free' || drsDevice.state === 'pending') return null;
  try {
    const saved = JSON.parse(window.localStorage.getItem(drsChoiceKey));
    const choice = saved?.choice;
    if (saved?.deviceId !== drsDevice.device_id || choice?.version !== 2 || choice.mode !== 'ghost') return null;
    const ghost = choice.ghost;
    return typeof ghost?.name === 'string' && Array.isArray(ghost.weights_dg) &&
      ghost.weights_dg.length >= 2 && ghost.weights_dg.length <= 601 ? choice : null;
  } catch { return null; }
}

function drsRememberGhost(choice, device) {
  try {
    window.localStorage.setItem(drsChoiceKey, JSON.stringify({
      deviceId: device.device_id, bootId: device.boot_id, choice,
    }));
  } catch {
    throw new Error('Ghost applied, but this browser could not remember it.');
  }
}

function drsSameBoot(left, right) {
  return left && right && left.device_id === right.device_id && left.boot_id === right.boot_id;
}

async function drsReadDevice() {
  try {
    const response = await fetch(drsDeviceEndpoint, { cache: 'no-store', signal: AbortSignal.timeout(3000) });
    if (response.status === 404) return drsMissingDeviceApi;
    if (!response.ok) return null;
    const status = await response.json();
    if (status?.version !== 2) return drsUnsupportedDeviceApi;
    return typeof status.device_id === 'string' && /^[\x21-\x7e]{1,64}$/.test(status.device_id) &&
      drsUint32(status.boot_id) && status.boot_id !== 0 && drsUint32(status.id) && typeof status.ready === 'boolean' &&
      ['free', 'recipe', 'ghost'].includes(status.mode) && (status.name === null || typeof status.name === 'string') &&
      (status.custom_recipe === null || typeof status.custom_recipe === 'string') &&
      ['idle', 'pending', 'applied', 'rejected'].includes(status.state) ? status : null;
  } catch { return null; }
}

async function drsReadBrewMode(fresh = false) {
  const connection = drsConnection;
  if (!connection) return null;
  const wasAvailable = drsDeviceAvailable();
  if (fresh && drsProbe?.connection === connection) await drsProbe.pending;
  if (connection !== drsConnection) return null;
  const status = await (drsTransferLink ? drsReadDevice() : drsRefreshDevice());
  if (connection !== drsConnection) return null;
  if (status === drsMissingDeviceApi) return wasAvailable || drsHasGuideRevision() ? null : 'free';
  if (status?.state === 'pending') return null;
  return status?.mode ?? null;
}

function drsRefreshDevice() {
  const connection = drsConnection;
  if (!connection) return Promise.resolve(null);
  if (drsProbe?.connection === connection) return drsProbe.pending;
  const revision = drsGuideRevision;
  const pending = drsReadDevice().then(status => {
    if (connection !== drsConnection) return null;
    if (revision !== drsGuideRevision) {
      drsProbe = null;
      return drsRefreshDevice();
    }
    drsProbeResult = status;
    if (status !== null) {
      clearTimeout(drsProbeTimer);
      drsDevice = typeof status === 'object' ? status : null;
      if (drsDevice) drsReadGuideRevision = revision;
      const recipe = drsDevice?.recipe_plan;
      drsRecipePlan = drsDevice?.mode === 'recipe' && recipe?.name === drsDevice.name ? drsBuildRecipePlan(recipe) : null;
    } else {
      drsRecipePlan = null;
    }
    drsNotifyDevice();
    return status;
  }).finally(() => { if (drsProbe?.pending === pending) drsProbe = null; });
  drsProbe = { connection, pending };
  return pending;
}

async function drsProbeCapability(connection, attempt = 0) {
  if (connection !== drsConnection) return;
  const revision = drsGuideRevision;
  const device = await drsRefreshDevice();
  if (connection === drsConnection && revision === drsGuideRevision && device === null && attempt < drsProbeDelays.length) {
    drsProbeTimer = setTimeout(() => drsProbeCapability(connection, attempt + 1), drsProbeDelays[attempt]);
  }
}

async function drsProbeOnConnect() {
  if (drsConnection) return;
  const connection = {};
  drsConnection = connection;
  drsNotifyDevice();
  await drsProbeCapability(connection);
}

function drsProbeOnClose() {
  drsConnection = null;
  drsProbeResult = undefined;
  drsDevice = null;
  drsTransferLink = null;
  drsAppliedRecipe = null;
  drsRecipePlan = null;
  drsLastDoseRefresh = -Infinity;
  drsGuideRevision = drsReadGuideRevision = 0;
  clearTimeout(drsProbeTimer);
  drsNotifyDevice();
}

async function drsTransfer(choice, restoreGhost = false) {
  const dose = choice.mode === 'default_dose';
  const message = dose ? 'default dose' : 'guidance change';
  if (drsTransferLink) throw new Error('Another guidance change is in progress.');
  if (!drsDeviceAvailable()) throw new Error(dose ? 'Scale unavailable.' : 'Scale guidance unavailable.');
  const connection = drsConnection;
  const expected = drsDevice;
  const transfer = { dose };
  drsTransferLink = transfer;
  drsNotifyDevice();
  try {
    let device = await drsRefreshDevice();
    if (device === null && connection === drsConnection) {
      await new Promise(resolve => setTimeout(resolve, 400));
      if (connection === drsConnection) device = await drsRefreshDevice();
    }
    if (connection !== drsConnection) throw new Error('Scale connection changed. Try again.');
    if (device === null) throw new Error('Cannot read scale status. Try again.');
    if (device === drsMissingDeviceApi || device === drsUnsupportedDeviceApi) throw new Error('Scale brew settings unavailable.');
    if (!drsSameBoot(device, expected)) throw new Error('Scale connection changed. Try again.');
    if (restoreGhost && device.mode !== 'free') throw new Error('Select Free brewing before restoring Ghost.');
    if (!device.ready) throw new Error('The scale is busy. Try again when it is idle.');
    if (dose && (!drsReadDefaultDoses(device) || !drsDoseMethods.includes(choice.method) ||
        !drsDoseInRange(choice.dose_dg) || choice.dose_dg % 5 !== 0 || (choice.method === 'pour' && device.mode !== 'free'))) {
      throw new Error('The scale cannot save a default dose in this mode.');
    }
    if (dose && drsReadDefaultDoses(expected)?.[choice.method] !== drsReadDefaultDoses(device)[choice.method]) {
      throw new Error('The scale default changed. Choose a dose again.');
    }
    const recipe = choice.mode === 'recipe' ? drsRecipeForScale(choice.recipe) : null;
    if (recipe && device.recipe_steps !== 2 && drsRecipeNeedsStepSupport(recipe)) {
      throw new Error('Update the scale firmware to use mixed steps, custom pace, or step cues.');
    }
    const response = await fetch(drsDeviceEndpoint, {
      method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(4000),
      headers: { 'Content-Type': 'application/json', 'X-HDS-Device-ID': device.device_id },
      body: JSON.stringify(recipe ? { ...choice, recipe } : choice),
    });
    if (response.status === 409) throw new Error('The scale is busy. Try again when it is idle.');
    if (response.status !== 202) throw new Error(`The scale rejected the ${message}.`);
    const id = (await response.json())?.id;
    if (!drsUint32(id) || id === 0) throw new Error('Invalid scale response.');

    const deadline = performance.now() + 8000;
    while (connection === drsConnection && performance.now() < deadline) {
      const state = await drsRefreshDevice();
      if (state) {
        const receipt = dose ? state.dose_update : state;
        if (!drsSameBoot(state, expected) || receipt?.id !== id || receipt.state === 'rejected') {
          throw new Error(`The scale did not apply the ${message}.`);
        }
        if (dose && receipt.state === 'applied') {
          if (drsReadDefaultDoses(state)?.[choice.method] !== choice.dose_dg) {
            throw new Error('The saved dose did not match the requested dose.');
          }
          return;
        }
        if (!dose && state.state === 'applied' && state.mode === choice.mode) {
          drsAppliedRecipe = recipe ? { recipe: choice.recipe, device: state } : null;
          if (choice.mode === 'ghost') drsRememberGhost(choice, state);
          return;
        }
      }
      await new Promise(resolve => setTimeout(resolve, 400));
    }
    throw new Error(`The scale did not confirm the ${message}.`);
  } finally {
    if (drsTransferLink === transfer) {
      drsTransferLink = null;
      drsNotifyDevice();
    }
  }
}

(() => {
  const settings = document.getElementById('drs-settings');
  const restoreGhost = document.getElementById('drs-restore-ghost');
  const status = document.getElementById('drs-brew-status');

  async function apply(choice, restoring) {
    if (!choice) return;
    drsCloseMenu(settings);
    try { await drsTransfer(choice, restoring); } catch (error) {
      status.textContent = error.message || 'Could not change scale guidance.';
    }
  }

  document.addEventListener('drs-device', () => {
    const ghost = drsRestorableGhost();
    restoreGhost.hidden = !ghost;
    restoreGhost.disabled = !drsDeviceCanApply();
    restoreGhost.title = ghost?.ghost.name ?? '';
  });
  const refreshMenu = () => { if (!drsTransferLink) drsRefreshDevice(); };
  settings.addEventListener('drs-menu-open', refreshMenu);
  settings.addEventListener('toggle', event => {
    if (event.newState === 'open') refreshMenu();
  });
  restoreGhost.addEventListener('click', () => {
    if (!restoreGhost.hidden && !restoreGhost.disabled) return apply(drsRestorableGhost(), true);
  });
})();
