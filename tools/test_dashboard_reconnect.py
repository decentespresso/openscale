from pathlib import Path
import subprocess


ROOT = Path(__file__).resolve().parents[1]
CHECK = r'''
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const assets = process.argv[1];
const html = fs.readFileSync(path.join(assets, 'index.html'), 'utf8');
assert(html.includes('<script src="shared/reconnecting-websocket.js"></script>'));
const start = html.indexOf('    async function addPluginApps()');
const end = html.indexOf('</script>', start);
assert(start >= 0 && end > start, 'Dashboard WebSocket script is missing');
const timers = new Map();
const sockets = [];
const elements = new Map();
const appAttributes = new Set();
const items = [];
elements.set('app-list', {
  append(item) { items.push(item); },
  toggleAttribute(key, enabled) {
    if (enabled) appAttributes.add(key);
    else appAttributes.delete(key);
  }
});
assert.match(html, /#app-list:not\(\[data-drs-wifi\]\) \[data-app="hds-drs"\]\s*\{\s*display: none;/);
let timerId = 0;
let polls = 0;
class Socket {
  static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3;
  constructor() { this.readyState = 0; this.events = {}; this.sent = []; sockets.push(this); }
  addEventListener(name, listener) { this.events[name] = listener; }
  emit(name, event = {}) { this.events[name](event); }
  send(value) { assert.equal(this.readyState, 1); this.sent.push(value); }
  close() { this.readyState = 3; this.emit('close'); }
}
const context = vm.createContext({
  WebSocket: Socket, alert() {},
  async fetch(url) {
    assert.equal(url, '/webapps.json');
    return {ok: true, json: async () => ({schema: 1, apps: [
      {id: 'hds-drs', name: 'SofronioDRS', href: '/apps/hds-drs/index.html'},
      {id: 'other', name: 'Other', href: '/apps/other/index.html'},
      {id: 'bad', name: 'Bad', href: '/wrong/index.html'}
    ]})};
  },
  document: {
    createElement() { return {dataset: {}, append(link) { this.link = link; }}; },
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, {style: {}, addEventListener() {}});
      return elements.get(id);
    }
  },
  setTimeout(callback, delay) { const id = ++timerId; timers.set(id, {callback, delay}); return id; },
  clearTimeout(id) { timers.delete(id); },
  setInterval() { ++polls; }
});
context.window = context;
context.location = {host: 'scale.test'};
vm.runInContext(fs.readFileSync(path.join(assets, 'shared/reconnecting-websocket.js'), 'utf8'), context);
vm.runInContext(html.slice(start, end), context);
for (let cycle = 0; cycle < 3; ++cycle) {
  const socket = sockets[cycle];
  socket.readyState = 1;
  socket.emit('open');
  assert.deepEqual(socket.sent, ['status']);
  assert.equal(elements.get('weight-value').style.color, '');
  for (const drs_enabled of [undefined, false, true, undefined, 'false']) {
    socket.emit('message', {data: JSON.stringify({type: 'status', drs_enabled})});
    assert.equal(appAttributes.has('data-drs-wifi'), typeof drs_enabled === 'boolean');
  }
  socket.emit('message', {data: '{"grams":12.3}'});
  assert.equal(elements.get('weight-value').textContent, '12.3 g');
  socket.close();
  assert.equal(elements.get('connection-status').textContent, 'Disconnected');
  const pending = [...timers.entries()];
  assert.equal(pending.length, 1);
  const [id, timer] = pending[0];
  assert.equal(timer.delay, 1000);
  timers.delete(id);
  timer.callback();
  assert.equal(sockets.length, cycle + 2);
}
assert.equal(polls, 1);
setImmediate(() => {
  assert.deepEqual(items.map(item => item.dataset.app), ['hds-drs', 'other']);
  assert.equal(items[0].link.href, '/apps/hds-drs/index.html');
  console.log('Dashboard reconnects, restores readings and gates the DRS launcher on WiFi status');
});
'''


if __name__ == "__main__":
    subprocess.run(["node", "-e", CHECK,
                    str(ROOT / "plugins/default-web-apps/assets")], check=True)
