const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { setImmediate } = require('node:timers/promises');
const { runInNewContext } = require('node:vm');
const { gunzipSync } = require('node:zlib');

function loadPortal(assetPath, firmwarePath) {
  const source = readFileSync(assetPath === '-' ? 0 : assetPath, 'utf8');
  const asset = source.match(/\bELEGANT_HTML\[(\d+)\][^{]*\{([\d,\s]+)\}/);
  assert.ok(asset, 'Expected a compressed ElegantOTA portal');
  const bytes = Buffer.from(asset[2].match(/\d+/g).map(Number));
  assert.equal(bytes.length, Number(asset[1]));
  if (firmwarePath) {
    assert.ok(readFileSync(firmwarePath).includes(bytes), 'Firmware must embed the tested portal');
  }
  const html = gunzipSync(bytes).toString('utf8');
  const script = html.match(/<script\b[^>]*>([\s\S]*?)<\/script>/i);
  assert.ok(script, 'Expected the portal script');
  const mode = html.match(/<select\b[^>]*\bid=["']?mode["']?[^>]*>\s*<option\b[^>]*\bvalue=["']?([\w-]+)/i);
  assert.equal(mode?.[1], 'fr', 'Expected firmware as the first update mode');
  return { script: script[1], firmwareMode: mode[1] };
}

async function assertFirmwareUpload({ script, firmwareMode }, bytes) {
  const elements = new Map();
  const baseUrl = 'http://scale.invalid';
  let requests = [];
  function element(id) {
    if (!elements.has(id)) {
      const listeners = new Map();
      elements.set(id, {
        addEventListener: (event, handler) => listeners.set(event, handler),
        dispatch: (event, data) => listeners.get(event)(data),
        children: [], classList: { remove() {}, toggle() {} }, style: {}, value: firmwareMode,
      });
    }
    return elements.get(id);
  }
  class XMLHttpRequest {
    upload = {};

    open(method, path) {
      this.request = { method, url: new URL(path, baseUrl) };
    }

    send(body) {
      requests = [...requests, { ...this.request, body }];
    }
  }
  runInNewContext(script, {
    document: {
      createElement: () => ({ relList: { supports: () => true } }),
      documentElement: { dataset: {} },
      getElementById: element,
    },
    localStorage: { eotaTheme: 'l' },
    window: { addEventListener() {} },
    fetch: async (path, { method = 'GET' } = {}) => {
      const url = new URL(path, baseUrl);
      if (url.pathname === '/ota/metadata') return { json: async () => ({ fwa: 1024 }) };
      requests = [...requests, { method, url }];
      return { ok: true };
    },
    FormData,
    XMLHttpRequest,
  });

  const file = new File([bytes], 'firmware.bin');
  element('picker').dispatch('change', { target: { files: [file] } });
  await setImmediate();
  await element('f-write').onclick();

  assert.equal(requests.length, 2);
  const [start, upload] = requests;
  assert.equal(start.method, 'GET');
  assert.equal(start.url.pathname, '/ota/start');
  assert.equal(start.url.searchParams.get('mode'), firmwareMode);
  assert.equal(start.url.searchParams.get('hash'), createHash('md5').update(bytes).digest('hex'));
  assert.equal(upload.method, 'POST');
  assert.equal(upload.url.pathname, '/ota/upload');
  assert.ok(upload.body instanceof FormData);
  assert.deepEqual([...upload.body.keys()], ['file']);
  const uploadedFile = upload.body.get('file');
  assert.equal(uploadedFile.name, file.name);
  assert.deepEqual(Buffer.from(await uploadedFile.arrayBuffer()), bytes);
}

async function main() {
  const [, , assetPath, firmwarePath] = process.argv;
  assert.ok(assetPath, 'Usage: node tools/test_elegant_ota_portal.cjs <elop.cpp|-> [firmware.bin]');
  const portal = loadPortal(assetPath, firmwarePath);
  await assertFirmwareUpload(portal, Buffer.from([0xe9, 0x00, 0x0d, 0x0a, 0xff]));
  await assertFirmwareUpload(portal, Buffer.from([0xe9, 0x80, 0x2d, 0x00, 0xfe]));
  console.log('ElegantOTA portal sends the firmware MD5 and uploads unchanged bytes.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
