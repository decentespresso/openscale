(() => {
  const storageKey = 'hds-web-theme-v1';
  const choices = ['system', 'light', 'dark'];
  const system = matchMedia('(prefers-color-scheme: dark)');
  const root = document.documentElement;
  let picker;

  function read(key) {
    try {
      const saved = JSON.parse(localStorage.getItem(key));
      if (saved?.version === 1 && choices.includes(saved.preference)) return saved.preference;
    } catch {}
    return null;
  }

  let preference = read(storageKey) ?? read('hds-custom-build-theme-v1') ?? 'system';

  function render() {
    root.dataset.themePreference = preference;
    root.dataset.theme = preference === 'system' ? (system.matches ? 'dark' : 'light') : preference;
    if (picker) picker.value = preference;
  }

  render();
  document.addEventListener('DOMContentLoaded', () => {
    picker = document.getElementById('theme-preference');
    picker.addEventListener('change', () => {
      if (!choices.includes(picker.value)) return;
      preference = picker.value;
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
