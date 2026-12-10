const confirmDrsAction = (() => {
  const dialog = document.getElementById('drs-confirmation');
  const heading = document.getElementById('drs-confirm-title');
  const detail = document.getElementById('drs-confirm-message');
  const accept = document.getElementById('drs-confirm-accept');
  let pending = false;

  return ({ title, message, action, destructive = false }) => {
    if (pending) return Promise.resolve(false);
    heading.textContent = title;
    detail.textContent = message;
    accept.textContent = action;
    accept.toggleAttribute('data-danger', destructive);
    dialog.returnValue = '';
    dialog.showModal();
    pending = true;
    return new Promise(resolve => {
      dialog.addEventListener('close', () => {
        pending = false;
        resolve(dialog.returnValue === 'accept');
      }, { once: true });
    });
  };
})();
