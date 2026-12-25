function connections() {
  const title = connected ? 'WiFi · ' + deviceName : 'WiFi disconnected';
  modal('Scale connection', `<p>${esc(title)}</p>
    <div class="stack">${connected && !live ?
      `<button id="extract">${frame?.extract ? 'Exit extraction' : 'Enter extraction'}</button>
       ${frame?.extract && frame.mode ? '<button id="rearm">Reset for next shot</button>' : ''}` : ''}
      ${action('reconnect','rotate-ccw','Reconnect',true)}
      ${!connected && live ? action('leave','arrow-left','Leave live view',true) : ''}</div>`);
  click('reconnect', () => { $('dialog').close(); transport.connect(); });
  if ($('extract')) click('extract',async () => {
    await transport.send('extract',!frame.extract);
    $('dialog').close();
  });
  if ($('rearm')) click('rearm',async () => {
    await transport.send('rearm');
    $('dialog').close();
  });
  if ($('leave')) click('leave', () => { $('dialog').close(); leave(); });
}

function saveScaleSetting(key, amount) {
  if (key === 'pour' && drsScaleGuideMode() !== 'free') throw Error('Select a free pour-over on the scale first.');
  if (!Number.isFinite(amount) || amount < 1 || amount > 100 || !Number.isInteger(amount*2))
    throw Error('Use 1 to 100 g in 0.5 g steps.');
  return transport.send(6,[Number(key === 'espresso'),amount*10]);
}
