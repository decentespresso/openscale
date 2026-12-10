const drsOpenRecipeDraft = (() => {
  const byId = id => document.getElementById(id);
  const dialog = byId('drs-recipes');
  const form = byId('recipe-form');
  const library = byId('recipe-library');
  const name = byId('recipe-name');
  const dose = byId('recipe-dose');
  const brewer = byId('recipe-brewer');
  const grind = byId('recipe-grind');
  const temperature = byId('recipe-temperature');
  const notes = byId('recipe-notes');
  const steps = byId('recipe-steps');
  const template = byId('recipe-step-template');
  const add = byId('recipe-add');
  const removeSaved = byId('recipe-delete');
  const fileInput = byId('recipe-file');
  const useRecipe = byId('recipe-use');
  const saveRecipe = byId('recipe-save');
  const availability = byId('recipe-availability');
  const locationHint = byId('recipe-storage');
  const reader = byId('recipe-reader');
  const edit = byId('recipe-edit');
  const preview = byId('recipe-done');
  const openButton = byId('open-recipes');
  const status = byId('recipe-status');
  const blank = { name: '', dose_dg: null, timing: 'weight', steps: [{ target_dg: null, seconds: 0 }] };
  const cueTemplates = { stir: 'Stir', swirl: 'Swirl', press: 'Press' };
  const stepActions = { insert: 'Insert after', duplicate: 'Duplicate', up: 'Move up', down: 'Move down', remove: 'Remove' };
  const presetFor = title => drsRecipePresets.find(recipe => recipe.name === title);
  const savedKey = title => `saved:${title}`;
  const sameRecipe = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  brewer.maxLength = grind.maxLength = drsRecipePrepLimit;
  notes.maxLength = drsRecipeNotesLimit;

  let saved = loadDrsRecipeLibrary(drsLegacyRecipeStorage);
  let selection = drsRecipePresets[0].name;
  let currentRecipe;
  let openedSaved;
  let dirty = false;
  let revision = 0;
  let writing = false;
  let sending = false;
  let confirming = false;
  let brewIssue = '';
  let refreshTimer;
  let returnFocus;

  function showStatus(message, focus = false) {
    status.textContent = message;
    if (focus && dialog.open) status.focus();
  }

  function grams(value) {
    return value == null ? '' : String(value / 10);
  }

  function stepFields(row) {
    return Object.fromEntries(Array.from(row.querySelectorAll('[data-step-field]'), field => [field.dataset.stepField, field]));
  }

  function setFieldVisible(field, visible) {
    field.closest('.recipe-field').hidden = !visible;
    field.disabled = !visible;
  }

  function durationPicker(field, index, title, optional) {
    const group = field.closest('.recipe-time-field');
    const select = group.querySelector('[data-time-select]');
    const value = Number(field.value);
    const custom = Number.isInteger(value) && value > 50 && value <= 600 ? value : null;
    const choices = `${optional}:${custom}`;
    if (select.dataset.choices !== choices) {
      const option = seconds => new Option(String(seconds), String(seconds));
      select.replaceChildren(new Option(optional ? 'No pace' : 'Select seconds', ''),
        ...Array.from({ length: 50 }, (_, index) => option(index + 1)), ...(custom ? [option(custom)] : []),
        new Option('Other...', 'other'));
      select.dataset.choices = choices;
    }
    select.id = `recipe-step-${index + 1}-time`;
    const caption = group.querySelector('label');
    caption.htmlFor = select.id;
    caption.textContent = `${title} (s${optional ? ', optional' : ''})`;
    const label = `Step ${index + 1} ${title.toLowerCase()} in seconds`;
    select.setAttribute('aria-label', label);
    field.setAttribute('aria-label', `${label} (custom)`);
    select.value = field.hidden ? field.value : 'other';
    const increase = group.querySelector('[data-time-adjust="up"]');
    const decrease = group.querySelector('[data-time-adjust="down"]');
    increase.disabled = value >= 600;
    decrease.disabled = !Number.isFinite(value) || value <= 1;
    increase.title = `Increase ${label.toLowerCase()}`;
    decrease.title = `Decrease ${label.toLowerCase()}`;
    increase.setAttribute('aria-label', increase.title);
    decrease.setAttribute('aria-label', decrease.title);
  }

  function describeStep({ kind, advance, target, time, cue }, previousTarget, intervalPace) {
    const pouring = kind.value === 'pour';
    const action = pouring ? (target.value ? `Pour to ${target.value}\u00a0g` : 'Pour')
      : cue.value.trim() || cueTemplates[kind.value] || (kind.value === 'text' ? 'Text cue' : 'Wait');
    const cadence = pouring && advance.value === 'weight' ? 'By weight' : time.value ? `${time.value}\u00a0s` : '';
    const increment = Number(target.value) - previousTarget;
    const pace = advance.value === 'interval' ? Math.min(Number(intervalPace), Number(time.value)) : Number(time.value);
    const metric = !pouring && previousTarget > 0 ? `Target ${previousTarget} g`
      : pouring && increment > 0 && pace > 0 ? `${(increment / pace).toFixed(1)}\u00a0g/s` : '';
    return [action, [cadence, metric]];
  }

  function updateSteps() {
    const count = steps.children.length;
    let previousTarget = 0;
    Array.from(steps.children, (row, index) => {
      const step = `Step ${index + 1}`;
      const fields = stepFields(row);
      const pouring = fields.kind.value === 'pour';
      setFieldVisible(fields.advance, pouring);
      setFieldVisible(fields.target, pouring);
      const labels = { kind: 'kind', advance: 'advance', target: 'total water in grams',
        cue: 'cue' };
      for (const [field, label] of Object.entries(labels)) fields[field].setAttribute('aria-label', `${step} ${label}`);
      const title = pouring ? (fields.advance.value === 'interval' ? 'Interval' : 'Pour time')
        : fields.kind.value === 'wait' ? 'Wait time' : 'Duration';
      durationPicker(fields.time, index, title, pouring && fields.advance.value === 'weight');
      row.querySelector('.recipe-step-position').textContent = `${index + 1}.`;
      const [action, metrics] = describeStep(fields, previousTarget, row.dataset.intervalPace);
      row.querySelector('.recipe-step-action').textContent = action;
      row.querySelectorAll('.recipe-step-metric').forEach((metric, index) => {
        metric.textContent = metrics[index];
        metric.hidden = !metrics[index];
      });
      if (pouring && Number(fields.target.value) > 0) previousTarget = Number(fields.target.value);
      row.querySelector('.recipe-step-tools').setAttribute('aria-label', `${step} controls`);
      for (const button of row.querySelectorAll('[data-step-action]')) {
        const action = button.dataset.stepAction;
        const label = `${stepActions[action]} ${step.toLowerCase()}`;
        button.disabled = action === 'up' ? index === 0 : action === 'down' ? index + 1 === count
          : action === 'remove' ? count === 1 : count >= drsRecipeStepLimit;
        button.setAttribute('aria-label', label);
        button.title = label;
      }
    });
    add.disabled = count >= drsRecipeStepLimit;
  }

  function markDirty() {
    let draft;
    try { draft = readDraft(); } catch {}
    const source = openedSaved ?? presetFor(selection);
    dirty = !draft || !source || !sameRecipe(draft, validateDrsRecipe(source));
    ++revision;
    updateDraftActions(draft);
  }

  function updateDraftActions(recipe) {
    saveRecipe.hidden = !dirty;
    const preset = recipe && presetFor(recipe.name);
    const builtIn = preset && JSON.stringify(drsRecipeForScale(preset)) === JSON.stringify(drsRecipeForScale(recipe));
    const where = builtIn ? 'Built into the scale. Your custom slot stays unchanged.'
      : 'Use recipe writes to the scale\'s one custom slot, kept after restart.';
    locationHint.textContent = !recipe ? 'Draft in this browser. Not on the scale.'
      : (savedSelection(selection) && !dirty ? 'Saved in this browser. ' : '') + where;
  }

  function makeStep(step = blank.steps[0], savedIntervalPace = step.target_dg > 0 && step.seconds > 0 ? step.pace_s : undefined) {
    const row = template.content.firstElementChild.cloneNode(true);
    const { kind, advance, target, time, cue } = stepFields(row);
    kind.value = step.target_dg !== 0 ? 'pour' : Object.keys(cueTemplates).find(key => cueTemplates[key] === step.cue)
      ?? (step.cue ? 'text' : 'wait');
    row.dataset.stepKind = kind.value;
    if (savedIntervalPace !== undefined) {
      row.dataset.intervalPace = String(savedIntervalPace);
      advance.append(new Option('Interval timer', 'interval'));
    }
    advance.value = savedIntervalPace !== undefined ? 'interval' : step.target_dg == null || step.seconds > 0 ? 'time' : 'weight';
    target.value = step.target_dg ? grams(step.target_dg) : '';
    time.value = step.seconds || drsRecipeStepPace(step) || '';
    time.hidden = true;
    cue.value = step.cue ?? '';
    cue.maxLength = drsRecipeCueLimit;
    return row;
  }

  function wholeSeconds(field) {
    const seconds = /^\d+$/.test(field.value) ? Number(field.value) : NaN;
    return seconds > 0 && seconds <= 600 ? seconds : NaN;
  }

  function readStep(row, index) {
    const { kind, advance, target, time, cue } = stepFields(row);
    const pouring = kind.value === 'pour';
    const cueText = cue.value.trim();
    if (kind.value === 'text' && !cueText) throw new Error(`Step ${index + 1}: enter the cue text.`);
    const weighted = pouring && advance.value === 'weight';
    const seconds = weighted ? 0 : wholeSeconds(time);
    const pourTime = weighted ? (time.value || time.validity.badInput ? wholeSeconds(time) : 0)
      : pouring && advance.value === 'interval' ? Math.min(Number(row.dataset.intervalPace), seconds) : seconds;
    return { target_dg: pouring ? drsRecipeDecigrams(target.value) : 0, seconds,
      ...(pouring && pourTime !== seconds ? { pace_s: pourTime } : {}), ...(cueText ? { cue: cueText } : {}) };
  }

  function readDraft() {
    const recipeSteps = Array.from(steps.children, readStep);
    return validateDrsRecipe({ name: name.value, dose_dg: drsRecipeDecigrams(dose.value),
      timing: drsRecipeTiming(recipeSteps), steps: recipeSteps, notes: notes.value,
      prep: { brewer: brewer.value, grind: grind.value, temperature_c: temperature.value || temperature.validity.badInput
        ? drsRecipeDecigrams(temperature.value) / 10 : undefined } });
  }

  function stepCopy(row) {
    const copy = makeStep(blank.steps[0], row.dataset.intervalPace);
    const fields = stepFields(copy);
    for (const [field, input] of Object.entries(stepFields(row))) fields[field].value = input.value;
    copy.dataset.stepKind = fields.kind.value;
    return copy;
  }

  function openStep(row, field) {
    row.open = true;
    markDirty();
    updateSteps();
    stepFields(row)[field].focus();
  }

  function savedRecipe(title) {
    return saved.find(recipe => recipe.name === title);
  }

  function savedSelection(key) {
    return saved.find(recipe => savedKey(recipe.name) === key);
  }

  function recipeFor(key) {
    return presetFor(key) ?? savedSelection(key);
  }

  function refreshLibrary() {
    library.replaceChildren(new Option('New recipe', ''),
      ...drsRecipePresets.flatMap(({ name: title }) => savedRecipe(title) ? [
        new Option(`${title} (original)`, title), new Option(`${title} (edited)`, savedKey(title)),
      ] : [new Option(title, title)]),
      ...saved.filter(recipe => !presetFor(recipe.name)).map(({ name: title }) => new Option(title, savedKey(title))));
    if (dirty && !selection && !reader.hidden && currentRecipe) library.options[0].text = `${currentRecipe.name} (draft)`;
    library.value = selection;
    const stored = savedSelection(selection);
    removeSaved.hidden = !stored || !reader.hidden;
    removeSaved.querySelector('span').textContent = presetFor(stored?.name) ? 'Delete edited copy' : 'Delete from browser';
  }

  function node(tag, value) {
    const element = document.createElement(tag);
    element.textContent = value;
    return element;
  }

  function showMode(editing) {
    reader.hidden = byId('recipe-overview').hidden = edit.hidden = editing;
    steps.hidden = byId('recipe-editor-details').hidden = preview.hidden = add.hidden = !editing;
    removeSaved.hidden = !editing || !savedSelection(selection);
    form.scrollTop = 0;
  }

  function showReader(recipe) {
    currentRecipe = recipe;
    const pairs = entries => entries.flatMap(([label, value]) => value ? [node('dt', label), node('dd', value)] : []);
    const prep = recipe.prep ?? {};
    byId('recipe-reader-prep').replaceChildren(...pairs([['Brewer', prep.brewer], ['Grind', prep.grind],
      ['Water temp.', prep.temperature_c && `${prep.temperature_c} \u00b0C`]]));
    let water = 0;
    byId('recipe-reader-method').replaceChildren(...recipe.steps.map(step => {
      const pour = step.target_dg > 0;
      const pace = drsRecipeStepPace(step);
      const rest = pace > 0 && step.seconds > pace ? `, then wait ${step.seconds - pace} s` : '';
      const finish = pace ? ` in ${pace} s${rest}` : step.seconds ? ', then wait' : '';
      const description = pour ? `Add ${grams(step.target_dg - water)} g${finish}` : `Target ${grams(water)} g`;
      if (pour) water = step.target_dg;
      const row = document.createElement('li');
      const title = pour ? `Pour to ${grams(water)} g` : 'Wait';
      row.append(node('strong', title), node('span', step.seconds ? `${step.seconds} s` : 'By weight'));
      const detail = [description, step.cue].filter(Boolean).join(' \u00b7 ');
      if (detail) row.append(node('small', detail));
      return row;
    }));
    byId('recipe-reader-facts').replaceChildren(...pairs([
      ['Coffee', `${grams(recipe.dose_dg)} g`], ['Water', `${grams(water)} g`],
    ]));
    const readNotes = byId('recipe-reader-notes');
    readNotes.hidden = !recipe.notes;
    readNotes.querySelector('p').textContent = recipe.notes || '';
    if (!selection) library.options[0].text = `${recipe.name} (draft)`;
    steps.replaceChildren();
    showMode(false);
  }

  function showEditor(recipe) {
    name.value = recipe.name;
    name.readOnly = Boolean(selection && presetFor(recipe.name));
    dose.value = grams(recipe.dose_dg);
    brewer.value = recipe.prep?.brewer ?? '';
    grind.value = recipe.prep?.grind ?? '';
    temperature.value = recipe.prep?.temperature_c ?? '';
    notes.value = recipe.notes ?? '';
    steps.replaceChildren(...recipe.steps.map(step => makeStep(step)));
    if (!selection) steps.firstElementChild.open = true;
    updateSteps();
    showMode(true);
  }

  function loadDraft(recipe, key) {
    selection = key;
    openedSaved = key === savedKey(recipe.name) ? recipe : undefined;
    dirty = false;
    refreshLibrary();
    if (key) showReader(recipe);
    else showEditor(recipe);
    updateDraftActions(key ? recipe : null);
    ++revision;
  }

  async function storeLibrary(edit) {
    const requested = revision;
    writing = true;
    syncDevice();
    try {
      const next = await drsBrowserRecipes.update(latest => {
        if (requested !== revision || !dialog.open) return;
        return edit(latest);
      });
      if (next) {
        saved = next;
        document.dispatchEvent(new Event('drs-recipe-prep'));
      }
      return next && requested === revision && dialog.open;
    } finally {
      writing = false;
      syncDevice();
    }
  }

  async function confirmRecipeAction(options, isOpen = () => dialog.open) {
    if (confirming || !isOpen()) return false;
    const requested = revision;
    confirming = true;
    try {
      const accepted = await confirmDrsAction(options);
      return accepted && requested === revision && isOpen();
    } finally {
      confirming = false;
    }
  }

  function confirmDiscard(isOpen) {
    return confirmRecipeAction({
      title: 'Discard recipe changes?',
      message: 'Your unsaved recipe changes will be lost.',
      action: 'Discard changes',
    }, isOpen);
  }

  function unchangedRecipe(latest, name, expected) {
    if (!sameRecipe(latest.find(item => item.name === name), expected)) {
      throw new Error('Saved recipe changed in another tab. Load it again or export your draft.');
    }
  }

  function saveDraft(recipe, selected, duplicate) {
    return storeLibrary(latest => {
      if (selected) unchangedRecipe(latest, selected.name, selected);
      if (recipe.name !== selected?.name) unchangedRecipe(latest, recipe.name, duplicate);
      const next = [recipe, ...latest.filter(item => item.name !== selected?.name && item.name !== recipe.name)];
      if (next.length > drsRecipeLibraryLimit) throw new Error('Delete a saved recipe to make room.');
      return next;
    });
  }

  function syncDevice() {
    const issue = sending ? 'Activating recipe on the scale...' : writing ? 'Saving recipe in this browser...'
      : drsRecipeDeviceIssue() || brewIssue;
    availability.hidden = !issue;
    if (availability.textContent !== issue) availability.textContent = issue;
    useRecipe.disabled = Boolean(issue);
    saveRecipe.disabled = sending || writing;
    removeSaved.disabled = writing;
    if (dialog.open && !refreshTimer && !sending && !brewIssue && drsRecipeNeedsRefresh()) {
      refreshTimer = setTimeout(() => {
        refreshTimer = null;
        if (dialog.open && drsRecipeNeedsRefresh()) drsRefreshDevice();
      }, 2000);
    }
  }

  async function transfer(recipe, savedNow) {
    const requested = revision;
    sending = true;
    showStatus('');
    syncDevice();
    try {
      await drsTransfer({ version: 2, mode: 'recipe', recipe });
      document.dispatchEvent(new Event('drs-recipe-prep'));
      if (requested === revision && dialog.open) dialog.close('brew');
    } catch (error) {
      if (requested === revision && dialog.open)
        showStatus((savedNow ? 'Draft saved in this browser. ' : '') +
          (error.message || 'The scale did not confirm activation.'), true);
    } finally {
      sending = false;
      syncDevice();
    }
  }

  function openRecipes(focus, opener) {
    drsCloseMenu(byId('drs-settings'));
    if (!sending) showStatus('');
    ++revision;
    returnFocus = opener;
    dialog.showModal();
    syncDevice();
    focus.focus();
  }

  function selectRecipeOnOpen() {
    if (!dirty && !sending) {
      const current = drsSelectedRecipeName() ?? drsCustomRecipeName();
      const preset = presetFor(current);
      const stored = savedRecipe(current);
      const recipe = preset && stored ? null : preset ?? stored;
      const key = preset ? current : savedKey(current);
      const selected = recipeFor(selection);
      if (recipe && key !== selection) loadDraft(recipe, key);
      else if (!selected) loadDraft(drsRecipePresets[0], drsRecipePresets[0].name);
      else if (reader.hidden || !sameRecipe(currentRecipe, selected)) loadDraft(selected, selection);
    }
  }

  openButton.addEventListener('click', async () => {
    selectRecipeOnOpen();
    openRecipes(library, openButton);
    if (!sending) drsRefreshDevice();
    const requested = revision;
    const latest = await drsBrowserRecipes.read();
    if (requested !== revision || !dialog.open || writing || confirming) return;
    saved = latest;
    selectRecipeOnOpen();
    refreshLibrary();
  });
  dialog.addEventListener('close', () => {
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = null;
    ++revision;
    const opener = returnFocus;
    returnFocus = undefined;
    if (dialog.returnValue === 'brew') {
      dialog.returnValue = '';
      document.dispatchEvent(new Event('drs-show-brew'));
    } else {
      if (opener && !opener.disabled) opener.focus();
      if (!opener || document.activeElement !== opener) byId('settings-toggle').focus();
    }
  });
  library.addEventListener('change', async () => {
    const next = library.value;
    library.value = selection;
    if (writing || confirming || !dialog.open || (dirty && !await confirmDiscard())) return;
    const requested = ++revision;
    const latest = await drsBrowserRecipes.read();
    if (requested !== revision || !dialog.open || writing) return;
    saved = latest;
    const recipe = recipeFor(next);
    if (next && !recipe) {
      refreshLibrary();
      showStatus('This recipe was deleted in another tab.', true);
      return;
    }
    loadDraft(recipe ?? blank, next);
    showStatus('');
  });
  edit.addEventListener('click', () => {
    showEditor(currentRecipe);
    showStatus('');
    (name.readOnly ? dose : name).focus();
  });
  preview.addEventListener('click', () => {
    try {
      showReader(readDraft());
      showStatus(dirty ? 'Unsaved changes.' : '');
      edit.focus();
    } catch (error) { showStatus(error.message, true); }
  });
  form.addEventListener('input', event => {
    if (![library, fileInput].includes(event.target)) markDirty();
  });
  steps.addEventListener('input', event => {
    const row = event.target.closest('.recipe-step');
    if (event.target.matches('[data-time-select]')) {
      const field = event.target.closest('.recipe-time-field').querySelector('input');
      field.hidden = event.target.value !== 'other';
      if (field.hidden) field.value = event.target.value;
      else field.focus();
    }
    if (event.target.dataset.stepField === 'kind') {
      const { kind, cue } = stepFields(row);
      if (!cue.value || cue.value === cueTemplates[row.dataset.stepKind]) cue.value = cueTemplates[kind.value] ?? '';
      row.dataset.stepKind = kind.value;
    }
    updateSteps();
  });
  steps.addEventListener('click', event => {
    const adjust = event.target.closest('[data-time-adjust]');
    if (adjust && !adjust.disabled) {
      const field = adjust.closest('.recipe-time-field').querySelector('input');
      const previous = field.value;
      if (adjust.dataset.timeAdjust === 'up') field.stepUp();
      else field.stepDown();
      if (field.value !== previous) field.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    const action = event.target.closest('[data-step-action]');
    if (!action || action.disabled) return;
    const row = action.closest('.recipe-step');
    switch (action.dataset.stepAction) {
      case 'insert': {
        const inserted = makeStep();
        row.after(inserted);
        openStep(inserted, 'kind');
        return;
      }
      case 'duplicate': {
        const duplicate = stepCopy(row);
        row.after(duplicate);
        openStep(duplicate, stepFields(duplicate).kind.value === 'pour' ? 'target' : 'kind');
        return;
      }
      case 'up': row.previousElementSibling.before(row); break;
      case 'down': row.nextElementSibling.after(row); break;
      case 'remove': {
        const next = row.nextElementSibling ?? row.previousElementSibling;
        row.remove();
        openStep(next, 'kind');
        return;
      }
    }
    openStep(row, 'kind');
  });
  add.addEventListener('click', () => {
    const row = makeStep();
    steps.append(row);
    openStep(row, 'kind');
  });
  async function commitDraft(activate) {
    if (writing || sending || confirming || !dialog.open || (activate ? useRecipe.disabled : !dirty)) return;
    try {
      const recipe = reader.hidden ? readDraft() : validateDrsRecipe(currentRecipe);
      const preset = presetFor(recipe.name);
      const original = preset && sameRecipe(validateDrsRecipe(preset), recipe);
      const savedNow = dirty && !original;
      if (savedNow) {
        const selected = openedSaved;
        const requested = revision;
        const latest = await drsBrowserRecipes.read();
        if (requested !== revision || writing || sending || confirming || !dialog.open) return;
        const duplicate = latest.find(item => item.name === recipe.name);
        if (duplicate && duplicate.name !== selected?.name && !await confirmRecipeAction({
          title: 'Replace saved recipe?',
          message: `Replace ${recipe.name} in this browser with this draft?`,
          action: 'Replace recipe',
        })) return;
        if ((activate && useRecipe.disabled) || !await saveDraft(recipe, selected, duplicate)) return;
      }
      if (dirty) loadDraft(recipe, original ? recipe.name : savedKey(recipe.name));
      if (activate && useRecipe.disabled) {
        if (savedNow) showStatus('Draft saved in this browser. The scale was not changed.', true);
        return;
      }
      if (activate) return transfer(recipe, savedNow);
      showStatus(savedNow ? 'Saved in this browser. The scale was not changed.' : 'Matches the built-in recipe. Nothing to save.');
      edit.focus();
    } catch (error) { showStatus(error.message, true); }
  }
  form.addEventListener('submit', event => event.preventDefault());
  useRecipe.addEventListener('click', () => commitDraft(true));
  saveRecipe.addEventListener('click', () => commitDraft(false));
  removeSaved.addEventListener('click', async () => {
    const recipe = openedSaved;
    if (!recipe || writing) return;
    const preset = presetFor(recipe.name);
    try {
      if (!await confirmRecipeAction(preset ? {
        title: 'Delete edited copy?',
        message: `Delete your edited copy of ${recipe.name} from this browser? The scale will not change.`,
        action: 'Delete edited copy',
      } : {
        title: 'Delete recipe?',
        message: `Delete ${recipe.name} from this browser?`,
        action: 'Delete recipe',
      })) return;
      if (!await storeLibrary(latest => {
        unchangedRecipe(latest, recipe.name, recipe);
        return latest.filter(item => item.name !== recipe.name);
      })) return;
      loadDraft(preset ?? blank, preset?.name ?? '');
      showStatus(preset ? 'Edited copy deleted from this browser.' : 'Recipe deleted.');
    } catch (error) { showStatus(error.message, true); }
  });
  byId('recipe-import').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files[0];
    fileInput.value = '';
    if (!file || confirming || !dialog.open || (dirty && !await confirmDiscard())) return;
    const requested = revision;
    try {
      if (file.size > drsRecipeFileLimit) throw new Error('Recipe file is too large.');
      const recipe = readDrsRecipeFile(await file.text());
      if (requested !== revision || !dialog.open) return;
      loadDraft(recipe, '');
      markDirty();
      showStatus('Recipe imported.');
    } catch (error) {
      if (requested === revision && dialog.open) {
        showStatus(error instanceof SyntaxError ? 'Invalid recipe JSON.' : error.message, true);
      }
    }
  });
  byId('recipe-export').addEventListener('click', () => {
    try {
      const recipe = reader.hidden ? readDraft() : currentRecipe;
      const link = document.createElement('a');
      const url = URL.createObjectURL(new Blob([encodeDrsRecipeFile(recipe)], { type: 'application/json' }));
      link.href = url;
      link.download = `${recipe.name.replace(/[^\w-]/g, '_')}.drs-recipe.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) { showStatus(error.message, true); }
  });
  document.addEventListener('drs-device', syncDevice);
  document.addEventListener('drs-recipe-access', event => {
    brewIssue = event.detail;
    syncDevice();
    if (!brewIssue && dialog.open) drsRefreshDevice();
  });
  loadDraft(recipeFor(selection), selection);
  syncDevice();
  return async (recipe, closeHistory) => {
    const historyIsOpen = () => byId('shot-history').open;
    if (confirming || !historyIsOpen() || (dirty && !await confirmDiscard(historyIsOpen))) return;
    loadDraft(recipe, '');
    markDirty();
    closeHistory();
    openRecipes(name);
    showStatus('Estimated from Ghost. Review before saving.');
  };
})();
