const drsDeviceEndpoint = '/api/drs/brew-config';
const drsChoiceKey = 'openscale.drs-active-brew/v1';
const drsMissingDeviceApi = Symbol();
const drsUnsupportedDeviceApi = Symbol();
const drsProbeDelays = [500, 1000, 2000];
let drsDevice = null;
let drsConnection = null;
let drsProbe = null;
let drsProbeResult;
let drsProbeTimer;
let drsTransferLink = null;
let drsAppliedRecipe = null;
let drsRecipePlan = null;

function drsNotifyDevice() {
  document.dispatchEvent(new Event('drs-device'));
}

function drsDeviceAvailable() {
  return drsConnection !== null && drsDevice !== null;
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

function drsDeviceSupportsRecipeSteps() {
  return drsDevice?.recipe_steps === 2;
}

function drsCustomRecipeName() {
  return drsDevice?.custom_recipe ?? null;
}

function drsSelectedRecipeName() {
  return drsDevice?.mode === 'recipe' ? drsDevice.name : null;
}

function drsConfirmedRecipe(name) {
  return drsSelectedRecipeName() === name && drsSameBoot(drsDevice, drsAppliedRecipe?.device) &&
    drsDevice.id === drsAppliedRecipe.device.id ? drsAppliedRecipe.recipe : null;
}

function drsSelectedRecipeSteps(guide) {
  if (!guide || drsSelectedRecipeName() !== guide.name) return null;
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

function drsGuidanceLabel() {
  if (!drsDeviceAvailable()) return '';
  if (drsTransferLink) return 'Applying guidance...';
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

async function drsReadBrewMode() {
  const connection = drsConnection;
  if (!connection) return null;
  const wasAvailable = drsDeviceAvailable();
  const status = await (drsTransferLink ? drsReadDevice() : drsRefreshDevice());
  if (connection !== drsConnection) return null;
  if (status === drsMissingDeviceApi) return wasAvailable ? null : 'free';
  if (status?.state === 'pending') return null;
  return status?.mode ?? null;
}

function drsRefreshDevice() {
  const connection = drsConnection;
  if (!connection) return Promise.resolve(null);
  if (drsProbe?.connection === connection) return drsProbe.pending;
  const pending = drsReadDevice().then(status => {
    if (connection !== drsConnection) return null;
    drsProbeResult = status;
    if (status !== null) {
      clearTimeout(drsProbeTimer);
      drsDevice = typeof status === 'object' ? status : null;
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
  const device = await drsRefreshDevice();
  if (connection === drsConnection && device === null && attempt < drsProbeDelays.length) {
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
  clearTimeout(drsProbeTimer);
  drsNotifyDevice();
}

async function drsTransfer(choice, restoreGhost = false) {
  if (drsTransferLink) throw new Error('Another guidance change is in progress.');
  if (!drsDeviceAvailable()) throw new Error('Scale guidance unavailable.');
  const connection = drsConnection;
  const expected = drsDevice;
  const mode = choice.mode === 'custom' ? 'recipe' : choice.mode;
  drsTransferLink = connection;
  drsNotifyDevice();
  try {
    const device = await drsRefreshDevice();
    if (!drsSameBoot(device, expected) || connection !== drsConnection) throw new Error('Scale connection changed. Try again.');
    if (restoreGhost && device.mode !== 'free') throw new Error('Select Free brewing before restoring Ghost.');
    if (choice.mode === 'custom' && !device.custom_recipe) throw new Error('No custom recipe on this scale.');
    if (!device.ready) throw new Error('The scale is busy. Try again when it is idle.');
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
    if (response.status !== 202) throw new Error('The scale rejected the guidance change.');
    const id = (await response.json())?.id;
    if (!drsUint32(id) || id === 0) throw new Error('Invalid scale response.');

    const deadline = performance.now() + 8000;
    while (connection === drsConnection && performance.now() < deadline) {
      const state = await drsRefreshDevice();
      if (state) {
        if (!drsSameBoot(state, expected) || state.id !== id || state.state === 'rejected') {
          throw new Error('The scale did not apply the guidance change.');
        }
        if (state.state === 'applied' && state.mode === mode) {
          drsAppliedRecipe = recipe ? { recipe: choice.recipe, device: state } : null;
          if (choice.mode === 'ghost') drsRememberGhost(choice, state);
          return;
        }
      }
      await new Promise(resolve => setTimeout(resolve, 400));
    }
    throw new Error('The scale did not confirm the guidance change.');
  } finally {
    if (drsTransferLink === connection) {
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
