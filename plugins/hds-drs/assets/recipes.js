const drsRecipeFormat = 'openscale.drs-recipe/v2';
const drsLegacyRecipeFormat = 'openscale.drs-recipe/v1';
const drsRecipeLibraryKey = 'openscale.drs-recipe-library/v1';
const drsRecipeFileLimit = 8192;
const drsRecipeLibraryLimit = 32;
const drsRecipeStepLimit = 16;
const drsRecipeNotesLimit = 1000;
const drsRecipeCueLimit = 48;
const drsRecipePrepLimit = 80;

const drsRecipePresets = [
  {
    name: 'Hoffmann 1-Cup', dose_dg: 150,
    prep: { brewer: 'Hario V60 (1 cup)' },
    notes: 'Swirl gently at 0:10 after the bloom pour. Swirl again at 2:00 after the final pour. Let the brew drain; around 3:00 is a guide, not a stop time.',
    steps: [[500, 10, 'Bloom'], [0, 35, 'Swirl gently'], [1000, 15], [0, 10], [1500, 10], [0, 10], [2000, 10], [0, 10], [2500, 10]],
  },
  {
    name: 'Kasuya 4:6', dose_dg: 200,
    prep: { brewer: 'Hario V60', grind: 'Coarse', temperature_c: 92 },
    notes: 'Stop pouring at each target and wait for the next start. Remove the dripper at 3:30.',
    noPace: true,
    steps: [[500, 45], [1200, 45], [1800, 40], [2400, 30], [3000, 50]],
  },
  {
    name: 'Howell V60', dose_dg: 260,
    prep: { brewer: 'Hario V60-02' },
    notes: 'Rinse the filter and discard the rinse water. Level the grounds and tare. Pour from the center outward and back inward. Let the brew drain; expect around 3:30.',
    steps: [[650, 15, 'Pour in circles'], [0, 15], [1300, 15], [0, 15], [1950, 15], [0, 15], [2600, 15], [0, 15], [3250, 15], [0, 15], [3900, 15]],
  },
].map(({ steps, noPace, ...preset }) => ({ ...preset, timing: 'time', steps: steps.map(([target_dg, seconds, cue]) =>
  ({ target_dg, seconds, ...(cue ? { cue } : {}), ...(noPace ? { pace_s: 0 } : {}) })) }));

function drsRecipeNotes(value) {
  return typeof value === 'string' ? value.slice(0, drsRecipeNotesLimit) : '';
}

function drsRecipeInteger(value, min, max) {
  return Number.isInteger(value) && value >= min && value <= max;
}

function drsRecipeDecigrams(raw) {
  return /^(?:\d+(?:\.\d)?|\.\d)$/.test(raw) ? Math.round(Number(raw) * 10) : NaN;
}

function drsRecipeTiming(steps) {
  const timed = steps.some(step => step.target_dg > 0 && step.seconds > 0);
  const weight = steps.some(step => step.target_dg > 0 && step.seconds === 0);
  return timed ? (weight ? 'mixed' : 'time') : 'weight';
}

function drsRecipeStepPace(step) {
  return step.target_dg > 0 ? (step.pace_s ?? step.seconds) : 0;
}

const drsCoverIcons = ['cone', 'flat', 'robot', 'flair'];
const drsCoverThemes = {
  mint: 'Finca', rose: 'Cherries', amber: 'Crema', blue: 'Ice',
  plum: 'Grind', gold: 'Harvest', teal: 'Rain', iris: 'Bloom',
};
const drsCoverColors = Object.keys(drsCoverThemes);

function drsRecipeCover(cover) {
  if (!drsCoverIcons.includes(cover?.icon) || !drsCoverColors.includes(cover?.color)) return null;
  return { icon: cover.icon, color: cover.color };
}

function drsRecipeBrowserDetails(raw) {
  const cover = drsRecipeCover(raw.cover);
  const notes = drsRecipeNotes(raw.notes);
  const guide = typeof raw.guide === 'string' && /^[\x20-\x7e]{1,16}$/.test(raw.guide) ? raw.guide : '';
  const text = value => typeof value === 'string' ? value.trim().slice(0, drsRecipePrepLimit) : '';
  const brewer = text(raw.prep?.brewer);
  const grind = text(raw.prep?.grind);
  const temperature_c = raw.prep?.temperature_c;
  if (temperature_c !== undefined && (!Number.isFinite(temperature_c) || !drsRecipeInteger(temperature_c * 10, 1, 1000))) {
    throw new Error('Enter a temperature from 0.1 to 100 C.');
  }
  const prep = {
    ...(brewer ? { brewer } : {}),
    ...(grind ? { grind } : {}),
    ...(temperature_c !== undefined ? { temperature_c } : {}),
  };
  return { ...(notes ? { notes } : {}), ...(Object.keys(prep).length ? { prep } : {}),
    ...(cover ? { cover } : {}), ...(guide ? { guide } : {}) };
}

function validateDrsRecipe(raw) {
  const name = typeof raw?.name === 'string' ? raw.name.trim() : '';
  if (!/^[\x20-\x7e]{1,16}$/.test(name)) throw new Error('Use 1 to 16 printable ASCII characters for the name.');
  const { dose_dg, timing, steps } = raw;
  if (!drsRecipeInteger(dose_dg, 1, 3000)) throw new Error('Enter a dose from 0.1 to 300 g.');
  if (!['weight', 'time', 'mixed'].includes(timing)) throw new Error('Choose a valid pour timing.');
  if (!Array.isArray(steps) || steps.length < 1 || steps.length > drsRecipeStepLimit) {
    throw new Error('Use 1 to 16 steps.');
  }
  let totalSeconds = 0;
  let previousTarget = 0;
  const validated = Array.from(steps, (step, index) => {
    const { target_dg, seconds, pace_s, cue: rawCue } = step ?? {};
    const hold = target_dg === 0;
    if (hold && index === 0) throw new Error('The first step must be a pour.');
    if (!hold && !drsRecipeInteger(target_dg, previousTarget + 1, 15000)) {
      throw new Error(`Step ${index + 1}: enter an increasing total water weight, up to 1500 g.`);
    }
    if (!drsRecipeInteger(seconds, hold ? 1 : 0, 600)) {
      throw new Error(`Step ${index + 1}: enter a valid whole-second duration.`);
    }
    const defaultPace = hold ? 0 : seconds;
    const maxPace = hold ? 0 : seconds || 600;
    if (pace_s !== undefined && !drsRecipeInteger(pace_s, 0, maxPace)) {
      throw new Error(`Step ${index + 1}: pace time must fit the pour and use whole seconds.`);
    }
    const cue = typeof rawCue === 'string' ? rawCue.trim() : '';
    if ((rawCue !== undefined && typeof rawCue !== 'string') || cue.length > drsRecipeCueLimit || !/^[\x20-\x7e]*$/.test(cue)) {
      throw new Error(`Step ${index + 1}: use up to ${drsRecipeCueLimit} printable ASCII characters for the cue.`);
    }
    totalSeconds += seconds;
    if (!hold) previousTarget = target_dg;
    return { target_dg, seconds, ...(pace_s !== undefined && pace_s !== defaultPace ? { pace_s } : {}), ...(cue ? { cue } : {}) };
  });
  if (totalSeconds > 600) throw new Error('Total step time cannot exceed 600 seconds.');
  if (timing !== drsRecipeTiming(validated)) throw new Error('Recipe timing must match the programmed pour steps.');
  return { name, dose_dg, timing, steps: validated, ...drsRecipeBrowserDetails(raw) };
}

function drsRecipeForScale(raw) {
  const { name, dose_dg, timing, steps } = validateDrsRecipe(raw);
  return { name, dose_dg, timing, steps };
}

function drsRecipeNeedsStepSupport(recipe) {
  return recipe.timing === 'mixed' || recipe.steps.some(step => step.cue || step.pace_s !== undefined);
}

function drsReadRecipePlanSteps(recipe) {
  if (!Array.isArray(recipe?.steps) || recipe.steps.length > drsRecipeStepLimit ||
      recipe.steps.some(step => !drsRecipeInteger(step?.pace_s, 0, 600))) return null;
  try {
    return validateDrsRecipe({ name: recipe.name, dose_dg: recipe.dose_dg,
      timing: drsRecipeTiming(recipe.steps), steps: recipe.steps }).steps;
  } catch { return null; }
}

function drsBuildRecipePlan(recipe) {
  const steps = drsReadRecipePlanSteps(recipe);
  if (!steps) return null;
  let durationMs = 0;
  let mass = 0;
  let weight = [[0, 0]];
  let flow = [];
  for (const step of steps) {
    const pace = drsRecipeStepPace(step);
    const duration = step.seconds || pace;
    if (!duration) break;
    const start = durationMs;
    durationMs += duration * 1000;
    if (!step.target_dg) {
      weight = [...weight, [durationMs, mass]];
      flow = [...flow, [start, 0], [durationMs, 0]];
      continue;
    }
    const target = step.target_dg / 10;
    if (pace) {
      const endPour = start + pace * 1000;
      const rate = (target - mass) / pace;
      weight = [...weight, [endPour, target], ...(endPour < durationMs ? [[durationMs, target]] : [])];
      flow = [...flow, [start, rate], [endPour, rate], ...(endPour < durationMs ? [[endPour, 0], [durationMs, 0]] : [])];
    } else {
      weight = [...weight, [durationMs, target]];
      if (flow.length && flow.at(-1) !== null) flow = [...flow, null];
    }
    mass = target;
  }
  return durationMs ? { durationMs, weight, flow } : null;
}

function drsRecipeFromGhost(ghost, doseG) {
  const end = ghost.start_s + ghost.weights_dg.length - 1;
  let start = 0;
  let lastRise = 0;
  let target = 0;
  let steps = [];

  function appendStep(targetDg, seconds) {
    if (steps.length < drsRecipeStepLimit) {
      steps = [...steps, { target_dg: targetDg, seconds }];
    } else {
      const last = steps.at(-1);
      steps = [...steps.slice(0, -1), { target_dg: targetDg || last.target_dg, seconds: last.seconds + seconds }];
    }
  }

  for (const [index, weight] of ghost.weights_dg.entries()) {
    if (weight - target < 3) continue;
    const time = ghost.start_s + index;
    const pourEnd = Math.max(start + 1, lastRise);
    const nextStart = time - 1;
    if (target > 0 && nextStart - pourEnd >= 3) {
      appendStep(target, pourEnd - start);
      appendStep(0, nextStart - pourEnd);
      start = nextStart;
    }
    target = weight;
    lastRise = time;
  }
  if (!target) throw new Error('No measurable pour in this reference.');
  const pourEnd = Math.max(start + 1, lastRise);
  const wait = end - pourEnd >= 3 ? end - pourEnd : 0;
  appendStep(target, end - start - wait);
  if (wait) appendStep(0, wait);
  return validateDrsRecipe({ name: ghost.name, dose_dg: Math.round(doseG * 10), timing: 'time', steps });
}

function readDrsRecipeFile(text) {
  const data = JSON.parse(text);
  if (![drsRecipeFormat, drsLegacyRecipeFormat].includes(data?.format)) throw new Error('Not a SofronioDRS recipe file.');
  return validateDrsRecipe(data.recipe);
}

function encodeDrsRecipeFile(recipe) {
  return JSON.stringify({ format: drsRecipeFormat, recipe: validateDrsRecipe(recipe) }, null, 2);
}

function readDrsLegacyRecipeLibrary(storage) {
  const raw = JSON.parse(storage?.getItem(drsRecipeLibraryKey) ?? 'null');
  if (raw === null) return [];
  if (!Array.isArray(raw)) throw new Error('Invalid recipe library.');
  const recipes = raw.slice(0, drsRecipeLibraryLimit).flatMap(entry => {
    try { return [validateDrsRecipe(entry)]; } catch { return []; }
  });
  return recipes.filter((recipe, index) => recipes.findIndex(item => item.name === recipe.name) === index);
}

function loadDrsRecipeLibrary(storage) {
  try { return readDrsLegacyRecipeLibrary(storage); } catch { return []; }
}

function makeDrsRecipeLibrary(legacyStorage, idb = globalThis.indexedDB) {
  const storeName = 'library';
  const recordKey = 'recipes';
  const unavailable = () => new Error('Recipe library could not be saved in this browser.');
  let connection;

  function open() {
    if (!connection) {
      connection = new Promise((resolve, reject) => {
        const request = idb.open('openscale-drs-recipes', 1);
        let blocked = false;
        request.onupgradeneeded = () => request.result.createObjectStore(storeName);
        request.onblocked = () => {
          blocked = true;
          reject(unavailable());
        };
        request.onerror = () => reject(unavailable());
        request.onsuccess = () => {
          const db = request.result;
          if (blocked) {
            db.close();
            return;
          }
          db.onclose = () => { connection = undefined; };
          db.onversionchange = () => {
            db.close();
            connection = undefined;
          };
          resolve(db);
        };
      }).catch(() => {
        connection = undefined;
        throw unavailable();
      });
    }
    return connection;
  }

  async function access(edit) {
    const db = await open();
    return new Promise((resolve, reject) => {
      let transaction;
      try { transaction = db.transaction(storeName, edit ? 'readwrite' : 'readonly'); } catch {
        reject(unavailable());
        return;
      }
      const store = transaction.objectStore(storeName);
      const request = store.get(recordKey);
      let result;
      let reason;
      transaction.onabort = () => reject(reason ?? unavailable());
      transaction.oncomplete = () => resolve(result);
      request.onsuccess = () => {
        try {
          const current = request.result ?? readDrsLegacyRecipeLibrary(legacyStorage);
          if (!Array.isArray(current)) throw unavailable();
          result = edit ? edit(current) : current;
          if (edit && result) store.put(result, recordKey);
        } catch (error) {
          reason = error;
          transaction.abort();
        }
      };
    });
  }

  return {
    async read() {
      try { return await access(); } catch { return loadDrsRecipeLibrary(legacyStorage); }
    },
    update: access,
  };
}

let drsLegacyRecipeStorage;
try { drsLegacyRecipeStorage = globalThis.window?.localStorage; } catch {}
const drsBrowserRecipes = makeDrsRecipeLibrary(drsLegacyRecipeStorage);
