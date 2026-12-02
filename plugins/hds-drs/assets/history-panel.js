function makeDrsHistoryPanel(getLiveShot, onTraceChange) {
  const history = makeDrsHistory();
  const byId = id => document.getElementById(id);
  const settings = byId('drs-settings');
  const dialog = byId('shot-history');
  const list = byId('shot-history-list');
  const liveButton = byId('shot-history-live');
  const listStatus = byId('shot-history-status');
  const status = byId('settings-status');
  const nameForm = byId('shot-name-form');
  const nameInput = byId('shot-name');
  const fileInput = byId('shot-file');
  const saved = new WeakMap();
  const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'short', timeStyle: 'short' });
  let archived = null;
  let editing = null;
  let request = 0;
  let noticeTimer;

  function notice(message) {
    status.textContent = message;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { status.textContent = ''; }, 4500);
  }

  function record(shot) {
    if (!shot?.result || !shot.samples.length || saved.has(shot)) return;
    const traceId = makeDrsTraceId();
    const pending = history.save(shot, traceId).then(entry => {
      saved.set(shot, { traceId, entry });
      return entry;
    }, () => {
      notice('Could not save this shot.');
      return null;
    });
    saved.set(shot, { traceId, pending });
  }

  function show(shot, entry) {
    archived = entry ? { shot, entry } : null;
    onTraceChange();
  }

  function isCurrent(token) {
    return dialog.open && request === token;
  }

  async function openTrace(entry) {
    const token = ++request;
    listStatus.textContent = 'Opening trace...';
    try {
      const shot = await history.read(entry.key);
      if (!isCurrent(token)) return;
      if (!shot) {
        listStatus.textContent = 'This trace is no longer saved.';
        return;
      }
      show(shot, entry);
      dialog.close();
    } catch {
      if (isCurrent(token)) listStatus.textContent = 'Could not open this trace.';
    }
  }

  function nameShot(entry, button) {
    ++request;
    editing = { entry, button };
    nameInput.value = entry.name;
    nameForm.hidden = false;
    listStatus.textContent = '';
    nameInput.focus();
    nameInput.select();
  }

  function renderRow(entry, currentKey) {
    const row = document.createElement('li');
    row.className = 'shot-history-row';
    const open = document.createElement('button');
    open.type = 'button';
    const mode = entry.mode === 1 ? 'Espresso' : 'Pour over';
    const weight = entry.weight.toFixed(entry.precision);
    const title = document.createElement('span');
    title.className = 'shot-row-title';
    title.textContent = entry.name || `${mode} | ${weight} g`;
    const detail = document.createElement('span');
    detail.className = 'shot-row-detail';
    detail.textContent = `${entry.name ? `${weight} g | ` : ''}${formatHeldTimer(entry.duration)} | ` +
      `${dateFormat.format(entry.savedAt)}${entry.partial ? ' | Partial' : ''}`;
    open.append(title, detail);
    if (entry.key === currentKey) open.setAttribute('aria-current', 'true');
    open.addEventListener('click', () => openTrace(entry));
    const rename = document.createElement('button');
    rename.type = 'button';
    rename.className = 'shot-rename';
    const label = entry.name ? 'Rename shot' : 'Name shot';
    rename.setAttribute('aria-label', label);
    rename.title = label;
    rename.append(byId('shot-rename-icon').content.cloneNode(true));
    rename.addEventListener('click', () => nameShot(entry, rename));
    row.append(open, rename);
    return { row, open, rename };
  }

  async function loadList(focusKey) {
    const token = ++request;
    listStatus.textContent = 'Loading traces...';
    try {
      const liveRecord = saved.get(getLiveShot());
      const liveEntry = liveRecord?.entry ?? await liveRecord?.pending;
      if (!isCurrent(token)) return;
      const entries = await history.list();
      if (!isCurrent(token)) return;
      if (archived && !entries.some(entry => entry.key === archived.entry.key)) show();
      const currentKey = archived?.entry.key ?? liveEntry?.key;
      const currentSaved = entries.some(entry => entry.key === currentKey);
      if (currentSaved) liveButton.removeAttribute('aria-current');
      else liveButton.setAttribute('aria-current', 'true');
      const rows = entries.map(entry => renderRow(entry, currentKey));
      list.replaceChildren(...rows.map(({ row }) => row));
      listStatus.textContent = entries.length ? '' : 'No saved traces';
      const focus = focusKey === undefined
        ? rows.find(({ open }) => open.hasAttribute('aria-current'))?.open
        : rows[entries.findIndex(entry => entry.key === focusKey)]?.rename;
      (focus ?? liveButton).focus();
    } catch {
      if (isCurrent(token)) listStatus.textContent = 'Could not load shot history.';
    }
  }

  async function saveName(event) {
    event.preventDefault();
    if (!editing) return;
    const { entry } = editing;
    const token = ++request;
    try {
      const updated = await history.rename(entry.key, nameInput.value);
      if (updated) {
        if (archived?.entry.key === updated.key) archived = { ...archived, entry: updated };
        const live = getLiveShot();
        const record = saved.get(live);
        if (record?.entry?.key === updated.key) saved.set(live, { ...record, entry: updated });
      }
      if (!isCurrent(token)) return;
      nameForm.hidden = true;
      editing = null;
      loadList(entry.key);
    } catch {
      if (isCurrent(token)) listStatus.textContent = 'Could not save the shot name.';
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
      notice('Not a valid SofronioDRS JSON trace.');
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
    settings.hidePopover();
    list.replaceChildren();
    dialog.showModal();
    loadList();
  });
  dialog.addEventListener('close', () => {
    ++request;
    editing = null;
    nameForm.hidden = true;
    byId('settings-toggle').focus();
  });
  liveButton.addEventListener('click', () => {
    show();
    dialog.close();
  });
  byId('cancel-shot-name').addEventListener('click', () => {
    ++request;
    nameForm.hidden = true;
    editing?.button.focus();
    editing = null;
  });
  nameForm.addEventListener('submit', saveName);
  byId('import-shot').addEventListener('click', () => {
    settings.hidePopover();
    fileInput.click();
  });
  fileInput.addEventListener('change', importTrace);

  return {
    record,
    displayed(live) { return archived?.shot ?? live; },
    isArchived() { return archived !== null; },
    metadata(shot) {
      const record = saved.get(shot);
      return archived?.entry ?? record?.entry ?? record;
    },
  };
}
