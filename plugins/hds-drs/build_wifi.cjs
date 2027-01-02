const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const check = process.argv.includes('--check');
const root = path.join(__dirname,'assets','wifi');
const read = file => fs.readFileSync(path.join(__dirname,'external',file),'utf8').replaceAll('\r\n','\n');

function emit(name, contents) {
  const target = path.join(root,name);
  if (check) {
    assert.equal(fs.readFileSync(target,'utf8').replaceAll('\r\n','\n'),contents,'Stale WiFi asset: ' + name);
  } else fs.writeFileSync(target,contents);
}

function collection(file, variable) {
  const prefix = 'const ' + variable + ' = ';
  const script = read(file).trim();
  assert(script.startsWith(prefix) && script.endsWith(';'));
  const recipes = JSON.parse(script.slice(prefix.length,-1));
  return prefix + JSON.stringify(recipes, (key, value) => {
    if (key === 'photo') return undefined;
    if (key !== 'steps') return value;
    return value.map(({target_dg, seconds, cue, pace_s, ...rest}) => {
      assert.deepEqual(rest,{});
      if (pace_s !== undefined) return [target_dg,seconds,cue,pace_s];
      return cue ? [target_dg,seconds,cue] : [target_dg,seconds];
    });
  }) + ';\n';
}

function entry() {
  const html = read('index.html');
  const scripts = html.indexOf('<script defer src=');
  assert(scripts > 0);
  const header = html.slice(0,scripts)
    .replace('<html lang="en"','<html data-wifi lang="en"')
    .replace('</head>','  <link rel="stylesheet" href="wifi.css">\n</head>')
    .replace('icons.svg#bluetooth','icons.svg#wifi');
  return header + readWifiLoader();
}

function readWifiLoader() {
  return fs.readFileSync(path.join(__dirname,'wifi-loader.html'),'utf8').replaceAll('\r\n','\n');
}

for (const name of ['profiles.js','motion.js','scaling.js','discovery.js','espresso.js','instrument.js','brew.js','icons.svg','favicon.svg','LICENSE-lucide-static']) {
  emit(name,read(name));
}
const library = read('library.js');
const photoStart = library.indexOf('async function photo(');
const photoEnd = library.indexOf('function download(');
assert(photoStart > 0 && photoEnd > photoStart);
emit('library.js',library.slice(0,photoStart) + library.slice(photoEnd));
for (const file of ['brew.css','motion.css']) {
  emit(file,read(file).split('\n').filter(line => !line.startsWith('@font-face')).join('\n')
    .replaceAll(/\b(Manrope|Archivo)(?:,sans-serif)?\b/g,'system-ui,sans-serif'));
}
emit('collection.js',collection('collection.js','brewCollection') + collection('pour-overs.js','brewerGuides') +
  `for (const {document:{recipe}} of [...brewCollection.pour_over,...brewerGuides]) {
  recipe.steps = recipe.steps.map(([target_dg,seconds,cue,pace_s]) =>
    ({target_dg,seconds,...(pace_s !== undefined ? {pace_s} : {}),...(cue ? {cue} : {})}));
}
`);
function withoutClassicPanel(name, marker) {
  const script = fs.readFileSync(path.join(__dirname,'assets',name),'utf8').replaceAll('\r\n','\n');
  const panel = script.indexOf(marker);
  assert(panel > 0,'Missing classic panel in ' + name);
  emit(name,script.slice(0,panel).trimEnd()+'\n');
}
withoutClassicPanel('device-transfer.js',"(() => {\n  const settings = document.getElementById('drs-settings');");
withoutClassicPanel('drs-targets.js','function makeDrsDoseControl(');
emit('index.html',entry());
console.log(check ? 'WiFi assets up to date' : 'Built WiFi dashboard');
