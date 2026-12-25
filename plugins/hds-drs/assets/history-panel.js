function drsHasPopover(menu) {
  return typeof menu.showPopover === 'function' && typeof menu.hidePopover === 'function';
}

function drsCloseMenu(menu) {
  if (drsHasPopover(menu)) menu.hidePopover();
  else if (menu.open) menu.close();
}

function makeDrsHistoryPanel(getLiveShot, onTraceChange, canUsePourTools, canTransferGuidance = () => true) {
  const history = makeDrsHistory();
  const byId = id => document.getElementById(id);
  const settings = byId('drs-settings');
  const dialog = byId('shot-history');
  const heading = byId('shot-history-heading');
  const entries = byId('shot-history-entries');
  const list = byId('shot-history-list');
  const listStatus = byId('shot-history-status');
  const saveStatus = byId('shot-history-save-status');
  const status = byId('settings-status');
  const menu = byId('shot-history-menu');
  const menuIcon = byId('shot-history-menu-icon');
  if (!drsHasPopover(settings)) {
    settings.removeAttribute('popover');
    menu.removeAttribute('popover');
    const toggle = byId('settings-toggle');
    toggle.removeAttribute('popovertarget');
    toggle.addEventListener('click', () => {
      settings.showModal();
      settings.dispatchEvent(new Event('drs-menu-open'));
    });
  }
  const rename = byId('shot-history-rename');
  const deleteShot = byId('delete-shot');
  const nameForm = byId('shot-name-form');
  const nameInput = byId('shot-name');
  const saveButton = byId('save-shot-name');
  const fileInput = byId('shot-file');
  const ghostClear = byId('ghost-clear');
  const ghostSend = byId('ghost-send');
  const ghostEdit = byId('ghost-edit-recipe');
  const ghostBanner = byId('ghost-reference-banner');
  const ghostName = byId('ghost-reference-name');
  const ghostCompare = byId('ghost-compare');
  const saved = new WeakMap();
  const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'short', timeStyle: 'short' });
  let archived = null;
  let reference = null;
  let selected = null;
  let transferring = false;
  let request = 0;
  let noticeTimer;
  let noticeShot;

  function notice(message, shot) {
    status.textContent = message;
    noticeShot = shot;
    clearTimeout(noticeTimer);
    if (message) noticeTimer = setTimeout(() => {
      status.textContent = '';
      noticeShot = undefined;
    }, 4500);
  }

  function updateSaveStatus(shot) {
    if (!dialog.open) return;
    const message = saved.get(shot)?.failed
      ? 'Current shot not saved. Reopen this history to retry, or close and export the trace.' : '';
    if (saveStatus.textContent !== message) saveStatus.textContent = message;
  }

  function record(shot, retry = false) {
    updateSaveStatus(shot);
    if (!shot?.result || !shot.samples.length) return;
    const previous = saved.get(shot);
    if (previous && (previous.pending || !retry || !previous.failed)) return previous.pending;
    const traceId = previous?.traceId ?? makeDrsTraceId(shot);
    const pending = history.save(shot, traceId).catch(async () => {
      await new Promise(resolve => setTimeout(resolve, 1000));
      return history.save(shot, traceId);
    }).then(entry => {
      saved.set(shot, { traceId, entry });
      if (noticeShot === shot) notice('');
      updateSaveStatus(getLiveShot());
      return entry;
    }, () => {
      saved.set(shot, { traceId, failed: true });
      notice('Shot not saved. Reopen Shot history to retry, or export the trace.', shot);
      updateSaveStatus(getLiveShot());
      return null;
    });
    saved.set(shot, { traceId, pending, failed: previous?.failed });
    return pending;
  }

  function show(shot, entry) {
    archived = entry ? { shot, entry } : null;
    onTraceChange();
  }

  function isCurrent(token) {
    return dialog.open && request === token;
  }

  function canReference(shot) {
    return shot?.mode === 0 && Number.isFinite(shot.timer_start_ms) && shot.samples.length >= 2;
  }

  function updateActions() {
    const pourOver = canUsePourTools();
    const isReference = Boolean(reference && selected?.entry.key === reference.entry.key);
    ghostBanner.hidden = !reference;
    ghostName.textContent = reference ? `Reference: ${drsReferenceTitle(reference.entry)}` : '';
    ghostCompare.hidden = !canReference(selected?.shot) || (isReference && !pourOver);
    ghostCompare.disabled = !selected || transferring;
    ghostCompare.textContent = isReference ? 'Compare live' : 'Use as dashboard reference';
    ghostSend.hidden = !pourOver || !selected?.ghostPacket || !drsDeviceAvailable();
    ghostSend.disabled = ghostSend.hidden || transferring || !canTransferGuidance() || !drsDeviceCanApply();
    ghostEdit.hidden = !pourOver || !selected?.ghostRecipe;
    ghostEdit.disabled = ghostEdit.hidden || transferring;
  }

  function setRenameMode(editing) {
    nameForm.hidden = !editing;
    entries.hidden = editing;
  }

  function shotDescription(entry) {
    const method = entry.mode === 1 ? 'Espresso' : 'Pour over';
    const weight = entry.weight.toFixed(entry.precision);
    return {
      title: entry.name || `${method} | ${weight} g`,
      meta: `${entry.name ? `${method} | ${weight} g | ` : ''}${formatHeldTimer(entry.duration)} | ` +
        `${dateFormat.format(entry.savedAt)}${entry.partial ? ' | Partial' : ''}`,
    };
  }

  function prepareActions(shot, entry, source) {
    const ghostPacket = canReference(shot) ? drsGhostPacket(shot, entry.name) : null;
    let ghostRecipe = null;
    if (ghostPacket) {
      try { ghostRecipe = drsRecipeFromGhost(ghostPacket.ghost, shot.dose_g); } catch {}
    }
    selected = { shot, entry, source, ghostPacket, ghostRecipe };
    updateActions();
  }

  async function openEntry(entry, source) {
    const token = ++request;
    const closing = source && source === selected?.source && (drsHasPopover(menu) ? menu.matches(':popover-open') : menu.open);
    drsCloseMenu(menu);
    if (closing) return;
    listStatus.textContent = 'Opening shot...';
    try {
      const shot = await history.read(entry.key);
      if (!isCurrent(token)) return;
      if (!shot) {
        listStatus.textContent = 'This trace is no longer saved.';
        return;
      }
      listStatus.textContent = '';
      if (source) {
        prepareActions(shot, entry, source);
        if (drsHasPopover(menu)) menu.showPopover({ source });
        else menu.showModal();
      } else {
        show(shot, entry);
        dialog.close('trace');
      }
    } catch {
      if (isCurrent(token)) listStatus.textContent = 'Could not open this trace.';
    }
  }

  function renderRow(entry) {
    const row = document.createElement('li');
    row.className = 'shot-history-row';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'shot-row-open';
    const description = shotDescription(entry);
    const title = document.createElement('span');
    title.className = 'shot-row-title';
    title.textContent = description.title;
    const meta = document.createElement('span');
    meta.className = 'shot-row-detail';
    meta.textContent = description.meta;
    button.append(title, meta);
    const isReference = entry.key === reference?.entry.key;
    const onChart = entry.key === archived?.entry.key;
    if (isReference || onChart) {
      const badges = document.createElement('span');
      badges.className = 'shot-row-badges';
      for (const [visible, label, kind] of [[isReference, 'Reference', 'reference'], [onChart, 'On chart', 'current']]) {
        if (!visible) continue;
        const badge = document.createElement('span');
        badge.className = `shot-row-${kind}`;
        badge.textContent = label;
        badges.append(badge);
      }
      button.append(badges);
    }
    if (onChart) button.setAttribute('aria-current', 'true');
    button.addEventListener('click', () => openEntry(entry));
    const actions = document.createElement('button');
    actions.type = 'button';
    actions.className = 'shot-row-menu icon-button';
    actions.title = 'Shot actions';
    actions.setAttribute('aria-label', `Actions for ${description.title}`);
    actions.setAttribute('aria-haspopup', 'dialog');
    actions.setAttribute('aria-controls', menu.id);
    if (drsHasPopover(menu)) actions.setAttribute('popovertarget', menu.id);
    actions.append(menuIcon.content.cloneNode(true));
    actions.addEventListener('click', event => {
      event.preventDefault();
      return openEntry(entry, actions);
    });
    row.append(button, actions);
    return { row, actions, key: entry.key };
  }

  async function showList(focusKey, message) {
    const token = ++request;
    selected = null;
    drsCloseMenu(menu);
    setRenameMode(false);
    updateActions();
    listStatus.textContent = 'Loading traces...';
    try {
      const live = getLiveShot();
      updateSaveStatus(live);
      await saved.get(live)?.pending;
      if (!isCurrent(token)) return;
      const records = await history.list();
      if (!isCurrent(token)) return;
      const archivedMissing = archived && !records.some(entry => entry.key === archived.entry.key);
      if (reference && !records.some(entry => entry.key === reference.entry.key)) {
        reference = null;
        updateActions();
        if (!archivedMissing) onTraceChange();
      }
      if (archivedMissing) show();
      const rows = records.map(renderRow);
      list.replaceChildren(...rows.map(({ row }) => row));
      listStatus.textContent = message ?? (records.length ? '' : 'No saved traces');
      (rows.find(({ key }) => key === focusKey)?.actions ?? heading).focus();
    } catch {
      if (isCurrent(token)) listStatus.textContent = 'Could not load shot history.';
    }
  }

  async function saveName(event) {
    event.preventDefault();
    if (!selected || nameForm.hidden || saveButton.disabled) return;
    const { entry } = selected;
    const token = ++request;
    saveButton.disabled = true;
    try {
      const updated = await history.rename(entry.key, nameInput.value);
      if (!updated) throw new Error('This trace is no longer saved.');
      const wasArchived = archived?.entry.key === updated.key;
      const wasReference = reference?.entry.key === updated.key;
      if (wasArchived) archived = { ...archived, entry: updated };
      if (wasReference) reference = { ...reference, entry: updated };
      const live = getLiveShot();
      const record = saved.get(live);
      if (record?.entry?.key === updated.key) saved.set(live, { ...record, entry: updated });
      if (wasArchived || wasReference) onTraceChange();
      if (!isCurrent(token)) return;
      return showList(updated.key);
    } catch (error) {
      if (isCurrent(token)) listStatus.textContent = error.message || 'Could not save the shot name.';
    } finally {
      saveButton.disabled = false;
    }
  }

  async function removeShot() {
    if (!selected || deleteShot.disabled) return;
    const { entry, source } = selected;
    const token = ++request;
    const { title, meta } = shotDescription(entry);
    drsCloseMenu(menu);
    source.focus();
    deleteShot.disabled = true;
    try {
      const confirmed = await confirmDrsAction({
        title: 'Delete shot?',
        message: `${title} (${meta}) will be removed from this browser's history. This cannot be undone.`,
        action: 'Delete shot',
      });
      if (!confirmed || !isCurrent(token)) return;
      const removed = await history.remove(entry.key);
      const wasReference = reference?.entry.key === entry.key;
      if (wasReference) reference = null;
      const live = getLiveShot();
      const record = saved.get(live);
      if (record?.entry?.key === entry.key) saved.set(live, { traceId: record.traceId });
      if (archived?.entry.key === entry.key) show();
      else if (wasReference) onTraceChange();
      if (isCurrent(token)) return showList(undefined, removed ? 'Shot deleted.' : 'Shot already removed.');
      updateActions();
    } catch {
      if (isCurrent(token)) listStatus.textContent = 'Could not delete this shot.';
    } finally {
      deleteShot.disabled = false;
    }
  }

  async function sendGhost() {
    const requested = selected;
    if (!requested?.ghostPacket || ghostSend.disabled || ghostSend.hidden) return;
    drsCloseMenu(menu);
    transferring = true;
    updateActions();
    listStatus.textContent = 'Applying Ghost...';
    try {
      await drsTransfer(requested.ghostPacket);
      if (dialog.open && selected === requested) listStatus.textContent = 'OLED ghost active until the scale restarts. Restore it from this browser in Settings.';
    } catch (error) {
      if (dialog.open && selected === requested) listStatus.textContent = error.message || 'Could not apply this Ghost.';
    } finally {
      transferring = false;
      updateActions();
    }
  }

  async function importTrace(event) {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    let imported;
    try {
      if (file.size > drsTraceFileLimit) throw new Error('Shot file too large');
      imported = readDrsTraceFile(await file.text());
    } catch {
      notice('Not a valid SofronioDRS trace.');
      return;
    }
    try {
      const existing = await history.find(imported.traceId);
      const entry = existing ?? await history.save(imported.shot, imported.traceId, imported.name);
      const shot = await history.read(entry.key);
      if (!shot) throw new Error('Shot no longer saved');
      show(shot, entry);
      notice(existing ? 'Saved trace opened.' : 'Trace imported.');
    } catch {
      notice('Could not import this trace.');
    }
  }

  byId('open-shot-history').addEventListener('click', () => {
    drsCloseMenu(settings);
    list.replaceChildren();
    dialog.showModal();
    const live = getLiveShot();
    if (saved.get(live)?.failed) record(live, true);
    return showList();
  });
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    drsCloseMenu(menu);
    ++request;
    const destination = dialog.returnValue;
    dialog.returnValue = '';
    if (destination === 'brew') {
      document.dispatchEvent(new Event('drs-show-brew'));
    } else if (destination === 'trace') {
      byId('shot-heading').focus();
    } else {
      byId('settings-toggle').focus();
    }
  });
  rename.addEventListener('click', () => {
    if (!selected) return;
    drsCloseMenu(menu);
    listStatus.textContent = '';
    nameInput.value = selected.entry.name;
    setRenameMode(true);
    nameInput.focus();
    nameInput.select();
  });
  byId('cancel-shot-name').addEventListener('click', () => {
    ++request;
    listStatus.textContent = '';
    setRenameMode(false);
    selected?.source.focus();
  });
  nameForm.addEventListener('submit', saveName);
  byId('import-shot').addEventListener('click', () => {
    drsCloseMenu(settings);
    fileInput.click();
  });
  fileInput.addEventListener('change', importTrace);
  deleteShot.addEventListener('click', removeShot);
  ghostClear.addEventListener('click', () => {
    if (!reference) return;
    const key = reference.entry.key;
    reference = null;
    onTraceChange();
    return showList(key);
  });
  ghostCompare.addEventListener('click', () => {
    if (ghostCompare.disabled || ghostCompare.hidden || !canReference(selected?.shot)) return;
    drsCloseMenu(menu);
    reference = { shot: selected.shot, entry: selected.entry };
    if (canUsePourTools()) {
      show();
      dialog.close('brew');
    } else {
      onTraceChange();
      return showList(selected.entry.key);
    }
  });
  ghostSend.addEventListener('click', sendGhost);
  ghostEdit.addEventListener('click', () => {
    const recipe = selected?.ghostRecipe;
    if (recipe && !ghostEdit.disabled && !ghostEdit.hidden) return drsOpenRecipeDraft(recipe, () => {
      drsCloseMenu(menu);
      dialog.close();
    });
  });
  document.addEventListener('drs-device', updateActions);

  return {
    record,
    showLive() { show(); },
    updateMode: updateActions,
    displayed(live) { return archived?.shot ?? live; },
    reference() { return reference; },
    isArchived() { return archived !== null; },
    metadata(shot) {
      const record = saved.get(shot);
      return archived?.entry ?? record?.entry ?? record;
    },
  };
}
