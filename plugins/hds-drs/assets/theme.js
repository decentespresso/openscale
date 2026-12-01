(() => {
  const storageKey = 'hds-web-theme-v1';
  const choices = ['system', 'light', 'dark'];
  const system = matchMedia('(prefers-color-scheme: dark)');
  const root = document.documentElement;
  let toggle;

  function read(key) {
    try {
      const saved = JSON.parse(localStorage.getItem(key));
      if (saved?.version === 1 && choices.includes(saved.preference)) return saved.preference;
    } catch {}
    return null;
  }

  let preference = read(storageKey) ?? read('hds-custom-build-theme-v1') ?? 'system';

  function render() {
    const dark = preference === 'dark' || (preference === 'system' && system.matches);
    root.dataset.themePreference = preference;
    root.dataset.theme = dark ? 'dark' : 'light';
    if (toggle) {
      const current = preference === 'system' ? 'System' : dark ? 'Dark' : 'Light';
      toggle.setAttribute('aria-pressed', String(dark));
      toggle.title = `${current} theme; switch to ${dark ? 'light' : 'dark'} theme`;
    }
  }

  render();
  document.addEventListener('DOMContentLoaded', () => {
    toggle = document.getElementById('theme-toggle');
    toggle.addEventListener('click', () => {
      preference = root.dataset.theme === 'dark' ? 'light' : 'dark';
      try {
        localStorage.setItem(storageKey, JSON.stringify({ version: 1, preference }));
      } catch {}
      render();
    });
    render();
  }, { once: true });

  system.addEventListener('change', () => {
    if (preference === 'system') render();
  });
  window.addEventListener('storage', event => {
    if (event.key === storageKey || event.key === null) {
      preference = read(storageKey) ?? 'system';
      render();
    }
  });
})();
