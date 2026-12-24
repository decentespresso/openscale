const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || "playwright");

const site = path.resolve(__dirname, "../docs/custom-build");
const output = path.resolve(__dirname, "../.pio.nosync/custom-build-ui");
const hash = "ab12cd34".repeat(8);
const zip = "HDS_FW_custom.zip";
const origin = "http://127.0.0.1";
const worker = "https://openscale-custom-builds.odevstudio.workers.dev";
const catalog = JSON.parse(fs.readFileSync(path.join(site, "catalog.json")));

async function exercise(browser, width, height, colorScheme) {
  const page = await browser.newPage({
    viewport: {width, height}, colorScheme, reducedMotion: "reduce", serviceWorkers: "block",
  });
  const errors = [];
  const requests = [];
  const builds = [];
  const scales = [];
  let state = "missing";
  const screenshot = async label => {
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    await page.screenshot({path: path.join(output, `${width}-${label}.png`)});
  };
  page.setDefaultTimeout(5000);
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin) {
      const file = path.join(site, url.pathname === "/" ? "index.html" : url.pathname);
      if (file.startsWith(site + path.sep) && fs.existsSync(file)) return route.fulfill({path: file});
    }
    const api = url.pathname.replace(/^\/api\/v1/, "");
    const body = request.postDataJSON();
    if (url.origin !== worker) {
      errors.push(request.url());
      return route.abort();
    }
    requests.push({api, body});
    if (api === "/status" || api === "/build") {
      if (api === "/build") state = "ready";
      return route.fulfill({json: {state, combination_hash: hash, downloads: {[zip]: worker + "/" + zip}}});
    }
    if (api === "/fleet/overview") return route.fulfill({json: {builds, scales}});
    if (api === "/fleet/builds") {
      builds.push({...body, label: "Kitchen setup", state: "ready", firmware_version: "3.1.18-custom"});
    } else if (api === "/fleet/claim") {
      if (body.pair_code === "A3F921-000000") return route.fulfill({status: 400, json: {error: "expired"}});
      scales.push({device_id: "one", name: "Kitchen", serial_hint: "A3F921"});
    } else if (api === "/fleet/assignments") {
      scales[0].desired_combination = body.combination_hash;
    } else {
      errors.push(api);
      return route.abort();
    }
    return route.fulfill({json: {}});
  });

  await page.goto(origin);
  const el = selector => page.locator(selector);
  await page.waitForSelector("#request-build:enabled");
  assert.equal(await el("#firmware-ref").inputValue(), catalog.firmware_refs[0]);
  assert.match(await el("#summary-plugins").innerText(), /Dashboard/);
  assert.equal(await el(".option-card .example").count(), 5);
  await screenshot("start");
  await el("#start-wizard").click();
  await el('[data-action="next"]').click();
  assert.match(await el("#plugins-heading").innerText(), /Extra features/);
  await el('[data-example="pressensor"]').click();
  await page.keyboard.press("Escape");
  assert.ok(await el("#build-wizard").isVisible());
  await page.keyboard.press("Escape");
  assert.ok(await el("#start-wizard").evaluate(node => node === document.activeElement));
  for (const id of ["default-web-apps", "hds-drs", "pressensor", "energy-menu", "grind-by-weight"]) {
    await el(`[data-example="${id}"]`).click();
    await el("#plugin-preview-image").evaluate(image => image.decode());
    assert.ok(await el("#plugin-preview-image").getAttribute("alt"));
    assert.equal(await el("#grinder-setup").isVisible(), id === "grind-by-weight");
    if (id === "grind-by-weight") await screenshot("preview");
    await el("#plugin-preview-close").click();
  }
  await el("#plugins").evaluate(node => node.scrollIntoView());
  await screenshot("extras");
  await el("#feature-energy-menu").focus();
  await page.keyboard.press("Space");
  assert.match(await el("#summary-plugins").innerText(), /Energy saving/);
  await el('label[for="plugin-grind-by-weight"]').click();
  await el("#firmware-ref").selectOption("v3.1.15");
  assert.ok(await el("#plugin-pressensor").isDisabled());
  assert.ok(await el("#plugin-hds-drs").isDisabled());
  assert.match(await el("#plugin-grind-by-weight-description").innerText(), /WiFi/);
  await el("#firmware-ref").selectOption(catalog.firmware_refs[0]);
  assert.match(await el("#plugin-grind-by-weight-description").innerText(), /Bluetooth/);
  const drs = page.getByRole("checkbox", {name: "Espresso and pour-over tracking"});
  assert.match(await el("#plugin-hds-drs-description").innerText(), /SofronioDRS/);
  await drs.focus();
  await page.keyboard.press("Space");
  assert.ok(await drs.isChecked());
  assert.match(await el("#summary-plugins").innerText(), /Espresso and pour-over tracking/);
  await el('[data-id="hds-drs"]').evaluate(node => node.scrollIntoView());
  await screenshot("sofroniodrs");
  await el('label[for="feature-websocket"]').click();
  assert.ok(await el("#feature-websocket").isDisabled());
  assert.match(await el("#feature-websocket-reason").innerText(), /Dashboard/);
  await el("#features").evaluate(node => node.scrollIntoView());
  await screenshot("settings");
  if (width < 930) await el(".review-link").click();
  page.once("dialog", dialog => dialog.dismiss());
  await el(".recommend-button").click();
  assert.ok(await el("#feature-energy-menu").isChecked());
  await el("#request-build").click();
  await el("#add-fleet-build").waitFor();
  const build = requests.find(entry => entry.api === "/build");
  assert.ok(build.body.features.includes("energy-menu") && build.body.features.includes("websocket"));
  assert.deepEqual(build.body.plugins, ["default-web-apps", "grind-by-weight", "hds-drs"]);
  assert.match(await el(".install-options").innerText(), /USB power/);
  await el("#restore-access").click();
  await page.waitForSelector("#existing-fleet-key:focus");
  assert.ok(!requests.some(entry => entry.api.startsWith("/fleet/")));
  await el("#fleet-settings-toggle").click();
  await el("#install-guide summary").click();
  assert.match(await el("#wifi-guide").innerText(), /USB power.*restarts/);
  await el("#wifi-guide img").evaluate(image => image.decode());
  await el("#install-guide").evaluate(node => node.scrollIntoView());
  await screenshot("wifi");
  await el("#add-fleet-build").click();
  await page.waitForSelector("#pair-code:focus");
  assert.equal(builds[0].combination_hash, hash);
  assert.ok(await el("#restore-prompt").isHidden());
  await el("#pair-code").fill("A3F921-000000");
  await el("#pair-code").press("Enter");
  await el("#pair-retry").waitFor();
  assert.match(await el("#pair-retry").innerText(), /Relink/);
  await el("#pair-code").fill("A3F921-482193");
  await el("#pair-code").press("Enter");
  await el(".scale-select input").check();
  assert.ok(!requests.some(entry => entry.api === "/fleet/assignments"));
  assert.ok(await el("#pair-retry").isHidden());
  assert.equal(requests.findLast(entry => entry.api === "/fleet/claim").body.pair_code, "A3F921-482193");
  await el("#assign-selected").click();
  await el("#assignment-help").filter({hasText: /AB12CD34.*hold Square to install/}).waitFor();
  assert.deepEqual(requests.find(entry => entry.api === "/fleet/assignments").body,
    {device_ids: ["one"], combination_hash: hash});
  await el(".fleet-scales-section").evaluate(node => node.scrollIntoView());
  await screenshot("assigned");
  assert.ok(await el(".deployment-toolbar").evaluate(node => node.clientWidth >= node.scrollWidth));
  await el('input[value="usb"]').check();
  assert.ok(await el("#add-fleet-build").isHidden());
  assert.ok(await el("#fleet-panel").isHidden());
  await el("#downloads a").waitFor();
  assert.equal(await el("#downloads a").getAttribute("href"), worker + "/" + zip);
  assert.equal(await el("#open-updater").getAttribute("href"), "https://decentespresso.github.io/hds-updater/");
  assert.ok(await el("#usb-guide").isVisible());
  await el("#usb-guide img").evaluate(image => image.decode());
  await el("#downloads").evaluate(node => node.scrollIntoView());
  await screenshot("usb");
  await el("#reset").click();
  assert.ok(await el("#downloads a").count() === 0);
  assert.ok(!await el("#feature-energy-menu").isChecked());
  assert.equal(requests.filter(entry => entry.api === "/build").length, 1);
  assert.deepEqual(errors, []);
  await page.close();
}

async function main() {
  fs.mkdirSync(output, {recursive: true});
  const browser = await chromium.launch({channel: "chrome"});
  try {
    await exercise(browser, 1440, 960, "light");
    await exercise(browser, 390, 844, "dark");
    await exercise(browser, 320, 680, "light");
    console.log("Custom build UI passed in desktop and mobile Chrome");
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
