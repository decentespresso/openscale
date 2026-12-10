const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

const html = readFileSync(join(__dirname, 'assets', 'index.html'), 'utf8');
const boot = html.match(/<script>([\s\S]+?)<\/script>/)[1];

async function checkBoot(recover) {
  const attempts = [];
  const status = {};
  let start;
  let active = false;
  runInNewContext(boot, {
    window: { addEventListener(event, action) { assert.equal(event, 'load'); start = action; } },
    document: {
      createElement() { return { remove() {} }; },
      getElementById() { return status; },
      head: { append(script) {
        assert.equal(active, false);
        active = true;
        const fail = script.src === './history-panel.js' && (!recover || !attempts.includes(script.src));
        attempts.push(script.src);
        queueMicrotask(() => { active = false; (fail ? script.onerror : script.onload)(); });
      } },
    },
    setTimeout: queueMicrotask,
  });
  await start();
  assert.equal(attempts.filter(path => path === './history-panel.js').length, recover ? 2 : 3);
  assert.equal(attempts.at(-1), recover ? './app.js' : './history-panel.js');
  assert.equal(Boolean(status.textContent), !recover);
}

checkBoot(true).then(() => checkBoot(false)).then(() => {
  console.log('SofronioDRS dashboard startup checks passed');
}, error => { console.error(error); process.exitCode = 1; });
