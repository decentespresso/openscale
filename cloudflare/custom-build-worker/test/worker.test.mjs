import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import worker, { BuildCoordinator, identityForSelection } from "../src/worker.mjs";


const encoder = new TextEncoder();
const token = "test-token-with-at-least-32-characters";
const origin = "https://decentespresso.github.io";

test("combined integrations use supported refs and reject invalid overrides", async () => {
  const catalog = JSON.parse(await readFile(new URL("../../../docs/custom-build/service-catalog.json", import.meta.url), "utf8"));
  const selection = {firmware_ref: "main", features: [], plugins: ["pressensor", "grind-by-weight"]};
  const identity = identityForSelection(catalog, "1".repeat(40), selection);
  assert.deepEqual(identity.plugins.map(plugin => plugin.id), ["grind-by-weight", "pressensor"]);
  assert.deepEqual(identity.features, ["grinder"]);
  for (const ref of ["v3.1.16", "v3.1.17", "v3.1.18", "v3.1.19"]) {
    assert.doesNotThrow(() => identityForSelection(catalog, "1".repeat(40), {...selection, firmware_ref: ref}));
  }
  for (const ref of ["v3.1.15", "v3.1.14", "v3.1.14-preview.3", "v3.1.14-preview.4"]) {
    assert.throws(() => identityForSelection(catalog, "1".repeat(40), {...selection, firmware_ref: ref}), /plugin_conflict/);
  }
  for (const conflicts of [null, [], {unknown: []}, {main: "bad"}, {main: ["pressensor"]},
    {main: ["missing"]}, {main: ["grind-by-weight", "grind-by-weight"]}]) {
    const invalid = {...catalog, plugins: {...catalog.plugins, pressensor: {...catalog.plugins.pressensor, conflicts_by_ref: conflicts}}};
    assert.throws(() => identityForSelection(invalid, "1".repeat(40), selection), /invalid_service_catalog/);
  }
});

test("SofronioDRS build identity matches supported combined selections", async () => {
  const catalog = JSON.parse(await readFile(new URL("../../../docs/custom-build/service-catalog.json", import.meta.url), "utf8"));
  const commit = "1".repeat(40);
  const selected = {
    firmware_ref: "v3.1.17", features: ["energy-menu"],
    plugins: ["default-web-apps", "grind-by-weight", "hds-drs", "pressensor"],
  };
  for (const ref of ["main", "v3.1.17", "v3.1.18", "v3.1.19"]) {
    const identity = identityForSelection(catalog, commit, {...selected, firmware_ref: ref});
    assert.deepEqual(identity.plugins.map(plugin => plugin.id), selected.plugins);
    assert.equal(identity.platformio_environment, "esp32s3-energy-menu-custom");
  }
});

test("grinder needs WiFi on legacy refs only", async () => {
  const catalog = JSON.parse(await readFile(new URL("../../../docs/custom-build/service-catalog.json", import.meta.url), "utf8"));
  const selection = {firmware_ref: "main", features: [], plugins: ["grind-by-weight"]};
  const commit = "1".repeat(40);
  const {firmware_refs, requires_by_ref} = catalog.features.grinder;
  assert.equal(Object.hasOwn(catalog.features.grinder, "requires"), false);
  assert.deepEqual(identityForSelection(catalog, commit, selection).features, ["grinder"]);
  assert.deepEqual(identityForSelection(catalog, commit, {...selection, firmware_ref: "v3.1.18"}).features, ["grinder"]);
  assert.deepEqual(identityForSelection(catalog, commit, {...selection, firmware_ref: "v3.1.19"}).features, ["grinder"]);
  assert.deepEqual(identityForSelection(catalog, commit, {...selection, firmware_ref: "v3.1.17"}).features,
    ["grinder", "mdns", "webserver", "wifi"]);
  const legacyGrinder = {firmware_refs, requires: requires_by_ref["v3.1.17"]};
  const legacyCatalog = {...catalog, features: {...catalog.features, grinder: legacyGrinder}};
  assert.deepEqual(identityForSelection(legacyCatalog, commit, selection).features, ["grinder", "mdns", "webserver", "wifi"]);
  for (const grinder of [
    {firmware_refs},
    {...legacyGrinder, requires_by_ref},
    ...[null, [], {main: []}, {...requires_by_ref, unknown: []}, {...requires_by_ref, main: "wifi"},
      {...requires_by_ref, main: ["missing"]}].map(requires_by_ref => ({firmware_refs, requires_by_ref})),
  ]) {
    const features = {...catalog.features, grinder};
    assert.throws(() => identityForSelection({...catalog, features}, commit, selection), /invalid_service_catalog/);
  }
});

test("stable identities retain older refs and bind candidate and builder", async () => {
  const catalog = JSON.parse(await readFile(
    new URL("../../../docs/custom-build/service-catalog.json", import.meta.url), "utf8",
  ));
  const candidate = "1".repeat(40);
  const builder = "2".repeat(40);
  const selection = {firmware_ref: "v3.1.19", features: ["pull-ota"], plugins: []};
  const identity = identityForSelection(catalog, candidate, selection, builder);
  assert.equal(identity.firmware_version, "3.1.19-custom");
  assert.equal(identity.base_source, candidate);
  assert.equal(identity.builder_source, builder);
  assert.ok(identity.features.includes("pull-ota"));
  assert.ok(!identity.features.includes("littlefs"));
  for (const ref of ["v3.1.14", "v3.1.14-preview.3", "v3.1.14-preview.4", "main", "v3.1.15", "v3.1.16", "v3.1.17", "v3.1.18"]) {
    assert.ok(catalog.firmware_refs.includes(ref));
    assert.ok(catalog.firmware[ref]);
  }
  assert.notDeepEqual(identity, identityForSelection(catalog, "3".repeat(40), selection, builder));
  assert.notDeepEqual(identity, identityForSelection(catalog, candidate, selection, "4".repeat(40)));
});


test("main build identities distinguish development firmware from the stable tag", async () => {
  const catalog = JSON.parse(await readFile(
    new URL("../../../docs/custom-build/service-catalog.json", import.meta.url), "utf8",
  ));
  const source = "1".repeat(40);
  const builder = "2".repeat(40);
  const selection = {firmware_ref: "main", features: ["pull-ota"], plugins: []};
  const development = identityForSelection(catalog, source, selection, builder);
  const header = await readFile(new URL("../../../include/config.h", import.meta.url), "utf8");
  const [, base] = header.match(/^#define HDS_FIRMWARE_VERSION "([^"]+)"$/m);
  assert.equal(development.firmware_version, `${base}-main-custom`);
  for (const tag of ["3.1.17", "3.1.18", "3.1.19"]) {
    const stable = identityForSelection(catalog, source, {...selection, firmware_ref: `v${tag}`}, builder);
    assert.equal(stable.firmware_version, `${tag}-custom`);
    assert.notEqual(development.firmware_version, stable.firmware_version);
  }
});


class Bucket {
  constructor() {
    this.objects = new Map();
  }

  async put(key, body, options) {
    const bytes = new Uint8Array(body);
    this.objects.set(key, {
      body: bytes,
      size: bytes.byteLength,
      customMetadata: options.customMetadata,
      httpMetadata: options.httpMetadata,
      httpEtag: `"${key}"`,
    });
  }

  async head(key) {
    return this.objects.get(key) || null;
  }

  async get(key) {
    return this.objects.get(key) || null;
  }
}


class Storage {
  constructor() {
    this.values = new Map();
  }

  async get(key) {
    return this.values.get(key);
  }

  async put(key, value) {
    if (typeof key === "object") {
      Object.entries(key).forEach(([entryKey, entryValue]) => this.values.set(entryKey, entryValue));
    } else {
      this.values.set(key, value);
    }
  }

  async delete(key) {
    this.values.delete(key);
  }

  async list({prefix}) {
    return new Map([...this.values].filter(([key]) => key.startsWith(prefix)));
  }

  async setAlarm(value) {
    this.alarm = value;
  }

  async deleteAlarm() {
    this.alarm = null;
  }

  async transaction(action) {
    return action(this);
  }
}


class CoordinatorNamespace {
  constructor(env) {
    this.coordinator = new BuildCoordinator({storage: new Storage()}, env);
  }

  idFromName(name) {
    return name;
  }

  get() {
    return {
      fetch: (input, options) => this.coordinator.fetch(new Request(input, options)),
    };
  }
}


async function sha256(payload) {
  const bytes = typeof payload === "string" ? encoder.encode(payload) : payload;
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}


async function put(env, hash, filename, payload, authorization = token) {
  const bytes = typeof payload === "string" ? encoder.encode(payload) : payload;
  return worker.fetch(new Request(`https://example.test/internal/v1/${hash}/${filename}`, {
    method: "PUT",
    body: bytes,
    headers: {
      Authorization: `Bearer ${authorization}`,
      "X-OpenScale-SHA256": await sha256(bytes),
    },
  }), env);
}


async function api(env, path, method = "GET", body) {
  return worker.fetch(new Request(`https://example.test${path}`, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: {
      Origin: origin,
      ...(body === undefined ? {} : {"Content-Type": "application/json"}),
    },
  }), env);
}


test("schema 2 webapps use normalized assets and reject collisions", () => {
  const catalog = {
    schema: 2,
    custom_ota_signing_key_generation: 1,
    firmware_refs: ["main"],
    platformio_environment: "esp32s3-custom",
    firmware: {
      main: {
        custom_version: "3.1.14-custom",
        partition_schema: {path: "partitions/default.csv", sha256: "2".repeat(64)},
      },
    },
    features: {
      littlefs: {requires: [], firmware_refs: ["main"]},
      webserver: {requires: [], firmware_refs: ["main"]},
    },
    plugins: {
      alpha: {
        version: "1.0.0", firmware_refs: ["main"], requires: ["littlefs", "webserver"],
        depends_on: [], conflicts: [], patches: {},
        assets: [{target: "apps/alpha/index.html", sha256: "3".repeat(64)}],
        webapp: {name: "Alpha", href: "/apps/alpha/index.html"},
      },
      beta: {
        version: "1.0.0", firmware_refs: ["main"], requires: ["littlefs", "webserver"],
        depends_on: [], conflicts: [], patches: {},
        assets: [{target: "apps/beta/index.html", sha256: "4".repeat(64)}],
        webapp: {name: "Beta", href: "/apps/beta/index.html"},
      },
    },
  };
  const selection = {firmware_ref: "main", features: [], plugins: ["beta", "alpha"]};
  const identity = identityForSelection(catalog, "1".repeat(40), selection);
  assert.deepEqual(identity.plugins.map(plugin => plugin.id), ["alpha", "beta"]);
  assert.equal(identity.plugins[0].webapp.name, "Alpha");
  catalog.plugins.beta.assets[0].target = "apps/alpha/index.html";
  assert.throws(() => identityForSelection(catalog, "1".repeat(40), selection),
    error => error.code === "plugin_asset_collision");
  catalog.plugins.beta.assets[0].target = "apps/alpha/index.html/child";
  assert.throws(() => identityForSelection(catalog, "1".repeat(40), selection),
    error => error.code === "plugin_asset_collision");
});


test("publishes immutable cache entries and deduplicates public builds", async () => {
  const commit = "1".repeat(40);
  const stableCommit = "5".repeat(40);
  const previewCommit = "7".repeat(40);
  const dependencyPlugin = (depends_on = []) => ({
    version: "1.0.0",
    firmware_refs: ["main"],
    requires: [],
    depends_on,
    conflicts: [],
    conflicts_features: [],
    patches: {},
    assets: [],
  });
  const serviceCatalog = {
    schema: 2,
    custom_ota_signing_key_generation: 1,
    catalog_revision: "a".repeat(64),
    firmware_refs: ["main", "v1.2.3", "v3.1.14-preview.1"],
    platformio_environment: "esp32s3-custom",
    firmware: {
      main: {
        custom_version: "3.1.13-dev-custom",
        partition_schema: {path: "partitions/default.csv", sha256: "2".repeat(64)},
      },
      "v1.2.3": {
        custom_version: "1.2.3-custom",
        partition_schema: {path: "partitions/default.csv", sha256: "2".repeat(64)},
      },
      "v3.1.14-preview.1": {
        custom_version: "3.1.14-preview.1-custom",
        partition_schema: {path: "partitions/default.csv", sha256: "2".repeat(64)},
      },
    },
    features: {
      wifi: {requires: [], firmware_refs: ["main"]},
      mdns: {requires: [], firmware_refs: ["main"]},
      webserver: {requires: [], firmware_refs: ["main"]},
      littlefs: {requires: [], firmware_refs: ["main"]},
      "elegant-ota": {requires: [], firmware_refs: ["main"]},
      "energy-menu": {requires: [], firmware_refs: ["main"]},
      "stable-only": {requires: [], firmware_refs: ["v1.2.3"]},
    },
    plugins: {
      "asset-sort": {
        version: "1.0.0",
        firmware_refs: ["main"],
        requires: [],
        depends_on: ["base-plugin"],
        conflicts: [],
        conflicts_features: [],
        patches: {},
        assets: [
          {target: "plugins/z.txt", sha256: "3".repeat(64)},
          {target: "Plugins/A.txt", sha256: "4".repeat(64)},
        ],
      },
      "base-plugin": {
        version: "1.0.0",
        firmware_refs: ["main"],
        requires: ["wifi"],
        depends_on: [],
        conflicts: [],
        conflicts_features: [],
        patches: {},
        assets: [],
      },
      alpha: dependencyPlugin(),
      bravo: dependencyPlugin(["delta"]),
      charlie: dependencyPlugin(["alpha"]),
      delta: dependencyPlugin(),
      "feature-blocker": dependencyPlugin(),
      "wifi-client": {...dependencyPlugin(), requires: ["wifi"]},
      "wifi-root": dependencyPlugin(["wifi-client"]),
      "plugin-blocker": {...dependencyPlugin(), conflicts: ["delta"]},
      "compatibility-root": dependencyPlugin(["plugin-blocker", "bravo"]),
      "compatibility-recommender": {
        ...dependencyPlugin(),
        recommends: {features: [], plugins: ["plugin-blocker", "bravo"]},
      },
    },
  };
  serviceCatalog.plugins["feature-blocker"].conflicts_features = ["wifi"];
  const keyPair = await crypto.subtle.generateKey(
    {name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256"},
    true,
    ["sign", "verify"],
  );
  const privateKey = await crypto.subtle.exportKey("pkcs8", keyPair.privateKey);
  const env = {
    ALLOWED_ORIGIN: origin,
    ALLOWED_FIRMWARE_REFS: "main,v1.2.3,v3.1.14-preview.1",
    BUILDER_REF: "main",
    BUILDS: new Bucket(),
    GITHUB_APP_ID: "123",
    GITHUB_APP_INSTALLATION_ID: "456",
    GITHUB_APP_PRIVATE_KEY_PKCS8: Buffer.from(privateKey).toString("base64"),
    GITHUB_REPOSITORY: "decentespresso/openscale",
    GITHUB_WORKFLOW: "custom-build.yml",
    PUBLIC_BASE_URL: "https://example.test",
    RATE_LIMIT_SALT: "rate-limit-salt-with-at-least-32-characters",
    UPLOAD_TOKEN: token,
  };
  env.COORDINATOR = new CoordinatorNamespace(env);
  const originalFetch = globalThis.fetch;
  let dispatches = 0;
  let failDispatch = false;
  let servedCatalog = serviceCatalog;
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target.includes("/commits/main")) return Response.json({sha: commit});
    if (target.includes("/commits/v1.2.3")) return Response.json({sha: stableCommit});
    if (target.includes("/commits/v3.1.14-preview.1")) return Response.json({sha: previewCommit});
    if (target.includes("raw.githubusercontent.com")) return Response.json(servedCatalog);
    if (target.includes("/access_tokens")) {
      assert.deepEqual(JSON.parse(options.body), {
        repositories: ["openscale"], permissions: {actions: "write"},
      });
      return Response.json({token: "installation-token", expires_at: new Date(Date.now() + 3600000).toISOString()});
    }
    if (target.includes("/dispatches")) {
      dispatches += 1;
      const request = JSON.parse(options.body);
      assert.equal(request.ref, "main");
      assert.equal(request.inputs.builder_ref, "main");
      assert.equal(request.inputs.builder_commit, commit);
      assert.equal(request.inputs.source_commit, commit);
      if (dispatches === 1) {
        assert.equal(request.inputs.combination_hash, "8c6df20ccb1b9855f19dce3868b9310ecb26238cccf48557843bd428ebbc1f63");
        assert.equal(request.inputs.features, ",");
        assert.equal(request.inputs.plugins, ",");
      }
      if (failDispatch) return Response.json({message: "unavailable"}, {status: 503});
      return new Response(null, {status: 204});
    }
    throw new Error(`unexpected fetch: ${target}`);
  };
  try {
    const selection = {firmware_ref: "main", features: [], plugins: []};
    const missing = await api(env, "/api/v1/status", "POST", selection);
    assert.equal(missing.status, 200);
    const missingStatus = await missing.json();
    const hash = missingStatus.combination_hash;
    assert.equal(hash, "8c6df20ccb1b9855f19dce3868b9310ecb26238cccf48557843bd428ebbc1f63");
    assert.equal(missingStatus.state, "missing");

    const energyMenu = await api(env, "/api/v1/status", "POST", {
      firmware_ref: "main", features: ["energy-menu"], plugins: [],
    });
    assert.equal(
      (await energyMenu.json()).combination_hash,
      "4ac4a6589c1362b75e2f3c9b9abc50a395ae88926be7adaf56152409976f0023",
    );

    const stable = await api(env, "/api/v1/status", "POST", {
      firmware_ref: "v1.2.3", features: [], plugins: [],
    });
    assert.equal(stable.status, 200);
    assert.notEqual((await stable.json()).combination_hash, hash);

    const preview = await api(env, "/api/v1/status", "POST", {
      firmware_ref: "v3.1.14-preview.1", features: [], plugins: [],
    });
    assert.equal(preview.status, 200);
    assert.equal(
      (await preview.json()).combination_hash,
      "29cabc732c6ab83b66e11e330e966951602aa8963feeb6ba0057e5a714af9ae7",
    );

    const sortedAssets = await api(env, "/api/v1/status", "POST", {
      firmware_ref: "main", features: [], plugins: ["asset-sort"],
    });
    assert.equal((await sortedAssets.json()).combination_hash, "0c49e75c970b46a4ae1d79eb4d70e8d45369cec119aeb86d27bdfa9773c6ecb7");

    const dependencyRoots = await api(env, "/api/v1/status", "POST", {
      firmware_ref: "main", features: [], plugins: ["bravo", "charlie"],
    });
    const dependencyClosure = await api(env, "/api/v1/status", "POST", {
      firmware_ref: "main", features: [], plugins: ["alpha", "bravo", "charlie", "delta"],
    });
    assert.equal(
      (await dependencyRoots.json()).combination_hash,
      (await dependencyClosure.json()).combination_hash,
    );

    const unknown = await api(env, "/api/v1/status", "POST", {
      firmware_ref: "main", features: ["unknown"], plugins: [],
    });
    assert.equal(unknown.status, 400);

    const revised = await api(env, "/api/v1/status", "POST", {
      ...selection, catalog_revision: serviceCatalog.catalog_revision,
    });
    assert.equal(revised.status, 200);
    const stale = await api(env, "/api/v1/status", "POST", {
      ...selection, catalog_revision: "b".repeat(64),
    });
    assert.equal(stale.status, 409);
    assert.deepEqual(await stale.json(), {error: "catalog_stale"});
    assert.equal((await api(env, "/api/v1/status", "POST", {
      ...selection, catalog_revision: "invalid",
    })).status, 400);

    for (const conflictingSelection of [
      {firmware_ref: "main", features: ["wifi"], plugins: ["feature-blocker"]},
      {firmware_ref: "main", features: [], plugins: ["feature-blocker", "wifi-root"]},
      {firmware_ref: "main", features: [], plugins: ["plugin-blocker", "bravo"]},
    ]) {
      assert.equal((await api(env, "/api/v1/status", "POST", conflictingSelection)).status, 400);
    }
    for (const compatibleSelection of [
      {firmware_ref: "main", features: [], plugins: ["compatibility-root"]},
      {
        firmware_ref: "main",
        features: [],
        plugins: ["compatibility-recommender", "plugin-blocker", "bravo"],
      },
    ]) {
      assert.equal((await api(env, "/api/v1/status", "POST", compatibleSelection)).status, 200);
    }
    assert.equal((await api(env, "/api/v1/status", "POST", {
      firmware_ref: "main", features: ["stable-only"], plugins: [],
    })).status, 400);
    assert.equal((await api(env, "/api/v1/status", "POST", {
      firmware_ref: "v1.2.3", features: ["stable-only"], plugins: [],
    })).status, 200);

    servedCatalog = {...serviceCatalog, custom_ota_signing_key_generation: 2};
    const rotatedKey = await api(env, "/api/v1/status", "POST", selection);
    assert.notEqual((await rotatedKey.json()).combination_hash, hash);
    servedCatalog = {...serviceCatalog, custom_ota_signing_key_generation: 0};
    assert.equal((await api(env, "/api/v1/status", "POST", selection)).status, 503);
    servedCatalog = serviceCatalog;

    const {catalog_revision, ...legacyCatalog} = serviceCatalog;
    servedCatalog = {
      ...legacyCatalog,
      features: Object.fromEntries(
        Object.entries(serviceCatalog.features).map(([id, definition]) => [id, definition.requires]),
      ),
    };
    assert.equal((await api(env, "/api/v1/status", "POST", selection)).status, 200);
    servedCatalog = serviceCatalog;

    const queued = await api(env, "/api/v1/build", "POST", selection);
    assert.equal(queued.status, 202);
    assert.equal((await queued.json()).state, "queued");
    const attemptId = (await env.COORDINATOR.coordinator.state.storage.get(`build:${hash}`)).attempt_id;
    const duplicate = await api(env, "/api/v1/build", "POST", selection);
    assert.equal(duplicate.status, 202);
    assert.equal(dispatches, 1);

    const building = await worker.fetch(new Request(`https://example.test/internal/v1/status/${hash}`, {
      method: "PUT",
      body: JSON.stringify({state: "building", attempt_id: attemptId}),
      headers: {Authorization: `Bearer ${token}`, "Content-Type": "application/json"},
    }), env);
    assert.equal(building.status, 204);
    assert.equal((await (await api(env, `/api/v1/status/${hash}`)).json()).state, "building");

    const binaryPayloads = {
      "firmware.bin": "firmware",
      "bootloader.bin": "bootloader",
      "partitions.bin": "partitions",
      "littlefs.bin": "littlefs",
    };
    const payloads = {
      "HDS_FW_custom.zip": "archive",
      "dependencies.txt": "dependencies",
      "firmware.bin": binaryPayloads["firmware.bin"],
      "littlefs.bin": binaryPayloads["littlefs.bin"],
      "ota-manifest.json": "ota manifest",
      "ota-manifest.sig": "ota signature",
    };
    assert.equal((await put(env, hash, "HDS_FW_custom.zip", payloads["HDS_FW_custom.zip"], "wrong-token-with-at-least-32-chars")).status, 401);
    assert.equal((await put(env, hash, "bootloader.bin", binaryPayloads["bootloader.bin"])).status, 404);
    assert.equal((await put(env, hash, "HDS_FW_custom.zip", new Uint8Array(12 * 1024 * 1024 + 1))).status, 413);
    for (const [filename, payload] of Object.entries(payloads)) {
      assert.equal((await put(env, hash, filename, payload)).status, 201);
    }
    const manifestBinaries = {};
    for (const [filename, payload] of Object.entries(binaryPayloads)) {
      manifestBinaries[filename] = {
        bytes: encoder.encode(payload).byteLength,
        sha256: await sha256(payload),
      };
    }
    const completeManifest = {
      combination_hash: hash,
      binaries: manifestBinaries,
      archive: {
        bytes: encoder.encode(payloads["HDS_FW_custom.zip"]).byteLength,
        sha256: await sha256(payloads["HDS_FW_custom.zip"]),
      },
      dependencies: {
        bytes: encoder.encode(payloads["dependencies.txt"]).byteLength,
        sha256: await sha256(payloads["dependencies.txt"]),
      },
      custom_ota: {
        manifest: {
          bytes: encoder.encode(payloads["ota-manifest.json"]).byteLength,
          sha256: await sha256(payloads["ota-manifest.json"]),
        },
        signature: {
          bytes: encoder.encode(payloads["ota-manifest.sig"]).byteLength,
          sha256: await sha256(payloads["ota-manifest.sig"]),
        },
      },
    };
    assert.equal((await put(env, hash, "build-manifest.json", JSON.stringify(completeManifest))).status, 201);
    const readyUpdate = await worker.fetch(new Request(`https://example.test/internal/v1/status/${hash}`, {
      method: "PUT",
      body: JSON.stringify({state: "ready", attempt_id: attemptId}),
      headers: {Authorization: `Bearer ${token}`, "Content-Type": "application/json"},
    }), env);
    assert.equal(readyUpdate.status, 204);
    const ready = await (await api(env, `/api/v1/status/${hash}`)).json();
    assert.equal(ready.state, "ready");
    assert.deepEqual(Object.keys(ready.downloads), ["HDS_FW_custom.zip"]);
    assert.equal(ready.downloads["HDS_FW_custom.zip"], `https://example.test/v1/${hash}/HDS_FW_custom.zip`);
    assert.equal(ready.manifest_url, `https://example.test/v1/${hash}/build-manifest.json`);
    assert.equal((await put(env, hash, "HDS_FW_custom.zip", "replacement")).status, 409);

    const preflight = await worker.fetch(new Request("https://example.test/api/v1/status", {
      method: "OPTIONS",
      headers: {Origin: origin, "Access-Control-Request-Method": "POST"},
    }), env);
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get("Access-Control-Allow-Origin"), origin);

    const retrySelection = {firmware_ref: "main", features: ["mdns"], plugins: []};
    const firstFailure = await api(env, "/api/v1/build", "POST", retrySelection);
    assert.equal(firstFailure.status, 202);
    const retryHash = (await firstFailure.json()).combination_hash;
    const firstAttempt = (await env.COORDINATOR.coordinator.state.storage.get(`build:${retryHash}`)).attempt_id;
    assert.equal((await worker.fetch(new Request(`https://example.test/internal/v1/status/${retryHash}`, {
      method: "PUT",
      body: JSON.stringify({state: "failed", attempt_id: firstAttempt}),
      headers: {Authorization: `Bearer ${token}`, "Content-Type": "application/json"},
    }), env)).status, 204);
    assert.equal(
      (await env.COORDINATOR.coordinator.state.storage.get(`build:${retryHash}`)).failure_code,
      "build_failed",
    );
    const retry = await api(env, "/api/v1/build", "POST", retrySelection);
    assert.equal(retry.status, 202);
    const secondAttempt = (await env.COORDINATOR.coordinator.state.storage.get(`build:${retryHash}`)).attempt_id;
    assert.notEqual(secondAttempt, firstAttempt);
    assert.equal((await worker.fetch(new Request(`https://example.test/internal/v1/status/${retryHash}`, {
      method: "PUT",
      body: JSON.stringify({state: "building", attempt_id: firstAttempt}),
      headers: {Authorization: `Bearer ${token}`, "Content-Type": "application/json"},
    }), env)).status, 409);
    assert.equal((await worker.fetch(new Request(`https://example.test/internal/v1/status/${retryHash}`, {
      method: "PUT",
      body: JSON.stringify({state: "failed", failure_code: "build_failed", attempt_id: secondAttempt}),
      headers: {Authorization: `Bearer ${token}`, "Content-Type": "application/json"},
    }), env)).status, 204);
    const terminal = await api(env, "/api/v1/build", "POST", retrySelection);
    assert.equal(terminal.status, 409);
    assert.deepEqual(await terminal.json(), {
      state: "failed",
      failure_code: "build_failed",
      combination_hash: retryHash,
      attempts: 2,
      max_attempts: 2,
      retryable: false,
      updated_at: (await env.COORDINATOR.coordinator.state.storage.get(`build:${retryHash}`)).updated_at,
    });
    failDispatch = true;
    const dispatchFailure = await api(env, "/api/v1/build", "POST", {
      firmware_ref: "main", features: [], plugins: ["alpha"],
    });
    assert.equal(dispatchFailure.status, 503);
    const dispatchStatus = await dispatchFailure.json();
    assert.equal(dispatchStatus.state, "failed");
    assert.equal(dispatchStatus.failure_code, "dispatch_failed");
    assert.equal(dispatchStatus.retryable, true);
    failDispatch = false;
    const burstFeatures = ["wifi", "mdns", "webserver", "littlefs", "elegant-ota"];
    const burstSelections = Array.from({length: 31}, (_, index) =>
      burstFeatures.filter((_, bit) => (index + 1) & (1 << bit)),
    ).filter(features => ![["mdns"], ["webserver"]].some(skip =>
      skip.length === features.length && skip.every((feature, index) => feature === features[index]),
    ));
    for (const features of burstSelections.slice(0, 17)) {
      assert.equal((await api(env, "/api/v1/build", "POST", {
        firmware_ref: "main", features, plugins: [],
      })).status, 202);
    }
    const limited = await api(env, "/api/v1/build", "POST", {
      firmware_ref: "main", features: ["webserver"], plugins: [],
    });
    assert.equal(limited.status, 429);
    assert.ok(Number(limited.headers.get("Retry-After")) <= 7 * 24 * 60 * 60);
    const rates = await env.COORDINATOR.coordinator.state.storage.get("rates");
    assert.equal(rates.global, 21);
    assert.deepEqual(Object.values(rates.clients), [21]);
    assert.equal(Object.hasOwn(rates, "day"), false);
    assert.equal(new Date(rates.expires_at).getUTCDay(), 1);
    assert.equal(new Date(rates.expires_at).toISOString().slice(11), "00:00:00.000Z");
    await env.COORDINATOR.coordinator.state.storage.put("rates", {
      ...rates, global: 140, clients: {},
    });
    const globallyLimited = await api(env, "/api/v1/build", "POST", {
      firmware_ref: "main", features: ["webserver"], plugins: [],
    });
    assert.equal(globallyLimited.status, 429);
    await env.COORDINATOR.coordinator.state.storage.put("rates", {
      ...rates, week: rates.week - 1, global: 140, clients: {},
    });
    assert.equal((await api(env, "/api/v1/build", "POST", {
      firmware_ref: "main", features: ["webserver"], plugins: [],
    })).status, 202);

    const rejectedOrigin = await worker.fetch(new Request("https://example.test/api/v1/status", {
      method: "POST",
      body: JSON.stringify(selection),
      headers: {Origin: "https://example.invalid", "Content-Type": "application/json"},
    }), env);
    assert.equal(rejectedOrigin.status, 403);
    env.GITHUB_REPOSITORY = "decentespresso/other";
    const wrongRepository = await api(env, "/api/v1/status", "POST", selection);
    assert.equal(wrongRepository.status, 503);
    assert.deepEqual(await wrongRepository.json(), {error: "github_repository_misconfigured"});
    env.GITHUB_REPOSITORY = "decentespresso/openscale";
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("production budget guards cover public downloads and authenticated uploads", async () => {
  const env = {BUILDS: new Bucket(), UPLOAD_TOKEN: token, FREE_TIER_GUARDS: "true"};
  env.COORDINATOR = new CoordinatorNamespace(env);
  const storage = env.COORDINATOR.coordinator.state.storage;
  await storage.put("budget:inventory", {complete: true, bytes: 0});
  const hash = "c".repeat(64);
  assert.equal((await put(env, hash, "firmware.bin", "firmware")).status, 201);
  await env.BUILDS.put(`v1/${hash}/build-manifest.json`, encoder.encode("{}"), {});
  const response = await worker.fetch(new Request(`https://example.test/v1/${hash}/firmware.bin`), env);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "firmware");
  assert.equal((await storage.get(`retention:${hash}`)).pinned, true);
  const budget = await storage.get("budget:operations");
  assert.equal(budget.writes, 1);
  await storage.put("budget:operations", {...budget, daily: 10000});
  const refused = await worker.fetch(new Request(`https://example.test/v1/${hash}/firmware.bin`), env);
  assert.equal(refused.status, 503);
  assert.equal((await refused.json()).error, "free_tier_operation_budget");
});

test("expires stale build attempts", async () => {
  const storage = new Storage();
  const coordinator = new BuildCoordinator({storage}, {});
  const hash = "a".repeat(64);
  const attemptId = "11111111-1111-4111-8111-111111111111";
  await storage.put({
    [`build:${hash}`]: {
      state: "queued",
      combination_hash: hash,
      attempts: 1,
      attempt_id: attemptId,
      lease_expires_at: 0,
      updated_at: new Date(0).toISOString(),
    },
    pending: {[hash]: {attempt_id: attemptId, lease_expires_at: 0}},
  });
  await coordinator.alarm();
  const record = await storage.get(`build:${hash}`);
  assert.equal(record.state, "failed");
  assert.equal(record.failure_code, "build_timeout");
  assert.equal(Object.hasOwn(record, "lease_expires_at"), false);
  assert.deepEqual(await storage.get("pending"), {});
});

test("budget refusals preserve attempts and weekly slots for a later dispatch", async () => {
  const storage = new Storage();
  const keyPair = await crypto.subtle.generateKey(
    {name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256"},
    true, ["sign", "verify"],
  );
  const env = {FREE_TIER_GUARDS: "true", GITHUB_APP_ID: "123", GITHUB_APP_INSTALLATION_ID: "456",
    GITHUB_APP_PRIVATE_KEY_PKCS8: Buffer.from(await crypto.subtle.exportKey("pkcs8", keyPair.privateKey)).toString("base64")};
  const coordinator = new BuildCoordinator({storage}, env);
  const hash = "d".repeat(64);
  const requestBuild = () => coordinator.fetch(new Request(`https://coordinator/build/${hash}`, {
    method: "POST",
    body: JSON.stringify({configuration: {firmware_ref: "main", features: [], plugins: []},
      builderRef: "main", builderCommit: "1".repeat(40), sourceCommit: "1".repeat(40),
      combinationHash: hash, clientKey: "test"}),
  }));
  for (const code of ["storage_inventory_pending", "free_tier_storage_budget"]) {
    if (code === "free_tier_storage_budget") {
      await storage.put("budget:inventory", {complete: true, bytes: 4_000_000_000});
    }
    for (let index = 0; index < 22; index += 1) {
      const response = await requestBuild();
      assert.equal(response.status, 503);
      assert.equal((await response.json()).error, code);
      assert.equal((await storage.get(`build:${hash}`)).state, "missing");
      assert.equal((await storage.get(`build:${hash}`)).attempts, 0);
      assert.deepEqual(await storage.get("pending"), {});
      const rates = await storage.get("rates");
      assert.equal(rates.global, 0);
      assert.equal(rates.clients.test, 0);
    }
  }
  await storage.put("budget:inventory", {complete: true, bytes: 0});
  let dispatches = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async url => {
    if (String(url).endsWith("/access_tokens")) return Response.json({token: "test-token", expires_at: new Date(Date.now() + 3600000).toISOString()});
    assert.ok(String(url).endsWith("/custom-build.yml/dispatches"));
    dispatches += 1;
    return new Response(null, {status: 204});
  };
  try {
    assert.equal((await requestBuild()).status, 202);
    assert.equal((await requestBuild()).status, 200);
    assert.equal(dispatches, 1);
    assert.equal((await storage.get(`build:${hash}`)).attempts, 1);
    const rates = await storage.get("rates");
    assert.equal(rates.global, 1);
    assert.equal(rates.clients.test, 1);
    await coordinator.updateAttempt(hash, {state: "failed", failure_code: "build_failed",
      attempt_id: (await storage.get(`build:${hash}`)).attempt_id});
    const budget = await storage.get("budget:operations");
    await storage.put("budget:operations", {...budget, daily: 10000});
    const refusedRetry = await requestBuild();
    assert.equal(refusedRetry.status, 503);
    assert.equal((await refusedRetry.json()).error, "free_tier_operation_budget");
    assert.equal((await storage.get(`build:${hash}`)).attempts, 1);
    assert.equal((await storage.get("rates")).global, 1);
    assert.equal((await storage.get("rates")).clients.test, 1);
    await storage.put("budget:operations", {...budget, day: budget.day - 1});
    assert.equal((await requestBuild()).status, 202);
    const retry = await storage.get(`build:${hash}`);
    assert.equal(retry.attempts, 2);
    assert.equal(dispatches, 2);
    assert.equal((await storage.get("rates")).global, 2);
    assert.equal((await storage.get("rates")).clients.test, 2);
    await coordinator.updateAttempt(hash, {state: "failed", failure_code: "build_failed", attempt_id: retry.attempt_id});
    const terminal = await requestBuild();
    assert.equal(terminal.status, 409);
    assert.equal((await terminal.json()).attempts, 2);
    assert.equal(dispatches, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("budget rollback does not refund a newer week's counters", async () => {
  const storage = new Storage();
  const get = storage.get.bind(storage);
  storage.get = async key => {
    if (key === "budget:inventory") {
      const rates = await get("rates");
      await storage.put("rates", {...rates, week: rates.week + 1, global: 7, clients: {test: 2, peer: 5}});
    }
    return get(key);
  };
  const coordinator = new BuildCoordinator({storage}, {FREE_TIER_GUARDS: "true"});
  const response = await coordinator.fetch(new Request(`https://coordinator/build/${"e".repeat(64)}`, {
    method: "POST", body: JSON.stringify({configuration: {firmware_ref: "main"}, clientKey: "test"}),
  }));
  assert.equal(response.status, 503);
  const rates = await get("rates");
  assert.equal(rates.global, 7);
  assert.deepEqual(rates.clients, {test: 2, peer: 5});
});
