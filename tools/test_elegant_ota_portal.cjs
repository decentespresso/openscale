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
  const mode = html.match(/<select\b[^>]*\bid=["']otaMode["'][^>]*>\s*<option\b[^>]*\bvalue=["']([\w-]+)/i);
  assert.equal(mode?.[1], 'fr', 'Expected firmware as the first update mode');
  const success = html.match(/<div\b[^>]*\bid=["']successColumn["'][^>]*\bclass=["']([^"']+)["'][^>]*>([\s\S]*?)<\/div>/i);
  assert.ok(success, 'Expected the upload success view');
  const successClasses = success[1].split(/\s+/);
  assert.ok(successClasses.includes('hidden'), 'Success view must start hidden');
  const successText = success[2].match(/<p\b[^>]*>([^<]+)<\/p>/i)?.[1].trim();
  return { script: script[1], firmwareMode: mode[1], successClasses, successText };
}

async function assertFirmwareUpload({ script, firmwareMode, successClasses, successText }, bytes) {
  const elements = new Map();
  const baseUrl = 'http://scale.invalid';
  const window = {};
  let requests = [];
  function element(id) {
    if (!elements.has(id)) {
      let classes = id === 'successColumn' ? successClasses : [];
      elements.set(id, {
        addEventListener() {},
        classList: {
          add: (name) => { classes = [...classes, name]; },
          remove: (name) => { classes = classes.filter((item) => item !== name); },
          contains: (name) => classes.includes(name),
        },
        style: {},
        value: firmwareMode,
      });
    }
    return elements.get(id);
  }
  class XMLHttpRequest {
    upload = { addEventListener() {} };

    open(method, path) {
      this.request = { method, url: new URL(path, baseUrl) };
    }

    send(body) {
      const complete = () => {
        this.readyState = 4;
        this.status = 200;
        this.onreadystatechange();
      };
      requests = [...requests, { ...this.request, body, complete }];
    }
  }
  runInNewContext(`
    class FileReader {
      readAsArrayBuffer(file) {
        file.arrayBuffer().then((buffer) => {
          this.onload({ target: { result: Uint8Array.from(new Uint8Array(buffer)).buffer } });
        });
      }
    }
    ${script}
  `, {
    document: {
      createElement: () => ({ relList: { supports: () => true } }),
      documentElement: element('html'),
      getElementById: element,
    },
    localStorage: { theme: 'light' },
    window,
    fetch: async (path, { method = 'GET' } = {}) => {
      requests = [...requests, { method, url: new URL(path, baseUrl) }];
      return { ok: true, text: async () => 'OK' };
    },
    FormData,
    XMLHttpRequest,
  });

  const file = new File([bytes], 'firmware.bin');
  window.onFileInput([file]);
  await setImmediate();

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

  const successView = element('successColumn').classList;
  assert.ok(successView.contains('hidden'));
  upload.complete();
  assert.ok(!successView.contains('hidden'));
  assert.equal(successText, 'Update successful. The scale is restarting automatically.');
}

async function main() {
  const [, , assetPath, firmwarePath] = process.argv;
  assert.ok(assetPath, 'Usage: node tools/test_elegant_ota_portal.cjs <elop.cpp|-> [firmware.bin]');
  const portal = loadPortal(assetPath, firmwarePath);
  await assertFirmwareUpload(portal, Buffer.from([0xe9, 0x00, 0x0d, 0x0a, 0xff]));
  await assertFirmwareUpload(portal, Buffer.from([0xe9, 0x80, 0x2d, 0x00, 0xfe]));
  console.log('ElegantOTA portal verifies firmware upload bytes and announces the automatic restart.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
