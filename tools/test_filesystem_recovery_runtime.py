from pathlib import Path
import re
import shutil
import subprocess
import tempfile

from test_custom_build_ota_contract import function_body
import configure_custom_build as custom_build
import generate_custom_ota_manifest as custom_manifest
import generate_release_manifest as release_manifest


ROOT = Path(__file__).resolve().parents[1]


def fileBufferChecks(web):
    staticRoute = web[web.index("server.serveStatic("):web.index('server.on("/", HTTP_GET')]
    assert staticRoute.index(".setFilter(") < staticRoute.index(".addMiddleware(limitStaticFileBuffer)")
    return r'''
struct FileRequest {
  struct File {
    size_t bytes, requested = 0;
    bool available = true, closed = false;
    size_t size() const { return bytes; }
    bool setBufferSize(size_t n) { requested = n; return available; }
    void close() { closed = true; }
  } _tempFile;
  bool conditional;
  int status = 0;
  bool hasHeader(const String &name) const { return conditional && name == "If-None-Match"; }
  void send(int code, const char *, const char *) { status = code; }
};
void checkFileBuffer(size_t bytes, bool conditional, bool available, size_t expected) {
  FileRequest input{{bytes, 0, available}, conditional};
  int calls = 0;
  auto middleware = [&](FileRequest *request, auto next) {
''' + function_body(web, "static void limitStaticFileBuffer(") + r'''
  };
  middleware(&input, [&] { ++calls; });
  const bool refused = expected && !available;
  assert(input._tempFile.requested == expected);
  assert(input._tempFile.closed == refused);
  assert(input.status == (refused ? 503 : 0));
  assert(calls == (refused ? 0 : 1));
}
'''


def main():
    ota = (ROOT / "include/pull_ota.h").read_text(encoding="utf-8")
    recovery = (ROOT / "include/filesystem_recovery.h").read_text(encoding="utf-8")
    rollback = (ROOT / "include/ota_rollback.h").read_text(encoding="utf-8")
    web = (ROOT / "include/webserver.h").read_text(encoding="utf-8")
    setupPage = (ROOT / "include/wifi_setup_page.h").read_text(encoding="utf-8")
    custom = (ROOT / "include/custom_build_ota.h").read_text(encoding="utf-8")
    setup = (ROOT / "src/hds.ino").read_text(encoding="utf-8")
    loader = function_body(ota, "bool pullOtaLoadPendingLittleFs(")
    assert 'preferences.getBool("paused", false) && filesystemRecoveryActive.load()' in loader
    assert "filesystemRecoveryLoad();" in function_body(rollback, "const char *hdsOtaRollbackBegin(")
    assert "filesystemRecoveryActive.load()" in function_body(custom, "bool customBuildCheckIn(")
    assert "assignment.combinationHash == installedCombination && !filesystemRecoveryActive.load()" in custom
    manifest = (ROOT / "include/pull_ota_manifest.h").read_text(encoding="utf-8")
    assert "currentCompare != 0 || currentIsPrerelease || currentIsCustom || filesystemRecoveryActive.load()" in manifest
    assert "if (filesystemRecoveryActive.load())" in setup
    assert web.index('server.serveStatic("/", LittleFS, "/")') < web.index('server.on("/", HTTP_GET')
    assert "return webFilesystemReady.load() && !filesystemRecoveryActive.load();" in web
    assert "#if !HDS_FEATURE_LITTLEFS" not in web
    assert 'response->addHeader("Cache-Control", "no-store")' in web
    assert "while (true)" not in function_body(ota, "bool pullOtaRecoveryError() {")
    assert "pullOtaPartitionShaMatches(recoveryFirmware, esp_ota_get_running_partition())" in loader
    assert "!loaded.restore && !loaded.forwardRecovery" in loader
    assert 'preferences.putString("fw_sha", manifest.firmware.sha256)' in ota
    assert 'preferences.putUInt("fw_size", (uint32_t)manifest.firmware.size)' in ota
    assert 'loaded.installCombinationHash = preferences.getString("install_combo", "");' in loader

    with tempfile.TemporaryDirectory() as directory:
        root = Path(directory)
        (root / "include").mkdir()
        header = root / "include/pull_ota_version.h"
        config = root / "include/config.h"
        features = {"features": ["pull-ota"]}
        assert release_manifest.forward_recovery_version(config) == 0
        assert custom_build.forwardRecoveryVersion(features, root) == 0
        for version in (0, 1, 2):
            header.write_text(f"#define HDS_OTA_FORWARD_RECOVERY_VERSION {version}\n", encoding="utf-8")
            assert release_manifest.forward_recovery_version(config) == int(version == 1)
            assert custom_build.forwardRecoveryVersion(features, root) == int(version == 1)
            assert custom_build.forwardRecoveryVersion({"features": ["wifi"]}, root) == 0
        for name in ("firmware.bin", "littlefs.bin"):
            (root / name).write_bytes(b"test")
        for capability in (0, 1):
            manifest = release_manifest.build_manifest(root, "v3.1.14", "decentespresso/openscale", "hds", "3.1.13", forward_recovery=capability)
            assert manifest.get("forward_recovery", 0) == capability
            build = {"combination_hash": "a" * 64, "firmware_version": "3.1.14-custom", "forward_recovery": capability}
            manifest = custom_manifest.customManifest(root, build, "https://example.com")
            assert manifest["forward_recovery"] == capability

    source = r'''
#include <algorithm>
#include <atomic>
#include <cassert>
#include <cstdint>
#include <map>
#include <string>
#include <vector>
#define CONFIG_APP_ROLLBACK_ENABLE 1
struct String : std::string {
  using std::string::string;
  String(const std::string &value) : std::string(value) {}
  void trim() {}
  void toLowerCase() {}
};
volatile std::atomic<bool> filesystemRecoveryActive{false}, webFilesystemReady{true};
std::map<String, uint8_t> nvs;
std::map<String, String> strings;
std::map<String, uint32_t> numbers;
std::vector<String> events;
String runningCombination, reportedCombination;
bool storageOk = true, acceptOk = true, clearOk = true;
bool hdsOtaPendingVerify = true;
bool b_ota = true;
bool pauseReady = true;
bool otaRuntimeIsPaused() { return pauseReady; }
const int ESP_OK = 0;
using esp_err_t = int;
using nvs_handle_t = String;
const int NVS_READONLY = 0, ESP_ERR_NVS_NOT_FOUND = 1;
int nvs_open(const char *name, int, nvs_handle_t *handle) {
  *handle = name;
  return storageOk ? ESP_OK : -1;
}
int nvs_get_u8(nvs_handle_t handle, const char *key, uint8_t *out) {
  if (!nvs.count(handle + key)) return ESP_ERR_NVS_NOT_FOUND;
  *out = nvs.at(handle + key);
  return ESP_OK;
}
void nvs_close(nvs_handle_t) {}
const int HDS_OTA_FORWARD_RECOVERY_VERSION = 1;
const uint32_t HDS_OTA_FS_PARTITION_SIZE = 1, HDS_OTA_FS_SCHEMA = 1;
const char *HDS_OTA_FS_PARTITION_LABEL = "spiffs";
struct Interrupted {};
int writesLeft = -1;
void beforeWrite() {
  if (writesLeft == 0) throw Interrupted{};
  if (writesLeft > 0) --writesLeft;
}
bool pullOtaShaLooksValid(const String &value) {
  return value.size() == 64 && value.find_first_not_of("0123456789abcdef") == String::npos;
}
struct Preferences {
  String name;
  bool begin(const char *value, bool) { name = value; return storageOk; }
  bool getBool(const char *key, bool fallback) {
    const auto found = nvs.find(name + key);
    return found == nvs.end() ? fallback : found->second;
  }
  int putBool(const char *key, bool value) { beforeWrite(); nvs[name + key] = value; return 1; }
  bool isKey(const char *key) { return strings.count(name + key); }
  bool remove(const char *key) { beforeWrite(); return strings.erase(name + key); }
  String getString(const char *key, const String &fallback) {
    const auto found = strings.find(name + key);
    return found == strings.end() ? fallback : found->second;
  }
  uint32_t getUInt(const char *key, uint32_t fallback) {
    return numbers.count(name + key) ? numbers.at(name + key) : fallback;
  }
  uint8_t getUChar(const char *key, uint8_t fallback) { return getUInt(key, fallback); }
  size_t putString(const char *key, const String &value) { beforeWrite(); strings[name + key] = value; return value.size(); }
  int putUInt(const char *key, uint32_t value) { beforeWrite(); numbers[name + key] = value; return 4; }
  int putUChar(const char *key, uint8_t value) { beforeWrite(); numbers[name + key] = value; return 1; }
  bool clear() {
    beforeWrite();
    for (auto it = nvs.begin(); it != nvs.end();) {
      if (it->first.rfind(name, 0) == 0) it = nvs.erase(it); else ++it;
    }
    for (auto it = strings.begin(); it != strings.end();) {
      if (it->first.rfind(name, 0) == 0) it = strings.erase(it); else ++it;
    }
    for (auto it = numbers.begin(); it != numbers.end();) {
      if (it->first.rfind(name, 0) == 0) it = numbers.erase(it); else ++it;
    }
    return true;
  }
  void end() {}
};
struct Logger { void println(const char *) {};} Serial;
int esp_ota_mark_app_valid_cancel_rollback() {
  assert(nvs["ota_recoveryactive"]);
  events.push_back("accept-recovery");
  return acceptOk ? ESP_OK : -1;
}
void hdsOtaClearAttempts() {}
void pullOtaPauseFilesystemServices() { webFilesystemReady.store(false); events.push_back("stop-fs"); }
String pullOtaCurrentCombinationHash() { return runningCombination; }
void customBuildReportInstallState(const String &combination, const char *state) {
  reportedCombination = combination; events.push_back(state);
}
bool pullOtaFail(const char *, const char * = "") { events.push_back("error"); return false; }
struct PullOtaAsset {
  bool present = true, required = true;
  String url = "asset", sha256 = String(64, 'c');
  size_t size = 1;
};
struct PullOtaManifest {
  PullOtaAsset firmware, littlefs;
  int forwardRecoveryVersion = 1;
  String version = "3.1.14", fsPartitionLabel = "spiffs";
  uint32_t fsPartitionSize = 1, fsSchema = 1;
};
struct PullOtaPendingLittleFs {
  bool present = false;
  bool restore = false, restoreAttempted = false, filesystemDirty = false;
  bool forwardRecovery = false;
  uint8_t targetAttempts = 0;
  String combinationHash, rollbackCombinationHash, installCombinationHash;
  PullOtaAsset asset, rollbackAsset;
  String version;
  String rollbackVersion = "3.1.14", fsPartitionLabel = "spiffs";
  uint32_t fsPartitionSize = 1, fsSchema = 1;
};
PullOtaPendingLittleFs saved;
bool verified = false, succeeds = false, activateOk = true, pending = true;
int attempts = 0;
bool loadFromNvs(PullOtaPendingLittleFs &out);
bool useNvs = false;
bool pullOtaLoadPendingLittleFs(PullOtaPendingLittleFs &out) {
  if (useNvs) return loadFromNvs(out);
  out = saved;
  return pending;
}
bool pullOtaUrlAllowed(const String &url) { return url == "official"; }
bool pullOtaCustomLittleFsUrlAllowed(const String &url, const String &id) { return url == id + "/littlefs.bin"; }
bool pullOtaVersionIsRelease(const char *version) { return *version != 0; }
bool pullOtaIdentityMatches(const String &version, const String &id) {
  return id == runningCombination && (!id.empty() || version == "3.1.15");
}
int esp_ota_get_running_partition() { return 1; }
bool pullOtaPartitionShaMatches(const PullOtaAsset &, int) { return true; }
bool pullOtaVerifyPendingLittleFs(const PullOtaPendingLittleFs &) { return verified; }
bool pullOtaBeginRollbackLittleFsAttempt() { return true; }
bool pullOtaBeginTargetLittleFsAttempt(uint8_t) { return true; }
bool pullOtaAttemptPendingLittleFs(const PullOtaPendingLittleFs &, bool &dirty) {
  if (saved.forwardRecovery) assert(!hdsOtaPendingVerify && nvs["ota_recoveryactive"]);
  attempts++; dirty = saved.filesystemDirty; return succeeds;
}
bool activateRollback(const PullOtaPendingLittleFs &);
bool pullOtaActivateRollbackLittleFs(const PullOtaPendingLittleFs &value) {
  events.push_back("rollback"); return activateOk && activateRollback(value);
}
void hdsOtaRollbackMarkValid() { events.push_back("valid"); }
void customBuildReportInstalled(const String & = "") { assert(!filesystemRecoveryActive.load()); events.push_back("installed"); }
bool pullOtaClearPendingLittleFs() { events.push_back("clear"); return clearOk; }
void pullOtaDraw(const char *, const char *) {}
void delay(int) {}
unsigned long millis() { return 0; }
void remoteQueueOtaResetAt(unsigned long) { events.push_back("restart"); }
void reset() {
  writesLeft = -1; useNvs = false;
  pauseReady = true;
  filesystemRecoveryActive.store(false); webFilesystemReady.store(true);
  nvs.clear(); strings.clear(); numbers.clear(); events.clear(); saved = {};
  runningCombination = String(64, 'a'); reportedCombination.clear();
  strings["ota_fsinstall_combo"] = String(64, 'b');
  storageOk = acceptOk = clearOk = hdsOtaPendingVerify = b_ota = activateOk = pending = true;
  verified = succeeds = false; attempts = 0;
}
'''
    source += re.sub(r"^#include[^\n]*", "", recovery, flags=re.MULTILINE)
    source += fileBufferChecks(web)
    source += "bool activateRollback(const PullOtaPendingLittleFs &pending) {" + function_body(
        ota, "bool pullOtaActivateRollbackLittleFs(const PullOtaPendingLittleFs &pending) {") + "}\n"
    source += "bool pullOtaStorePendingLittleFs(const PullOtaManifest &manifest, const PullOtaManifest &rollbackManifest, const String &combinationHash, const String &rollbackCombinationHash) {" + function_body(
        ota, "bool pullOtaStorePendingLittleFs(") + "}\n"
    for text, declaration in (
        (rollback, "bool hdsOtaAcceptFilesystemRecovery()"),
        (ota, "bool pullOtaRecoveryError()"),
        (ota, "bool pullOtaResumePendingLittleFs()"),
    ):
        source += declaration + " {" + function_body(text, declaration + " {") + "}\n"
    source += "bool loadFromNvs(PullOtaPendingLittleFs &pending) {" + function_body(
        ota, "bool pullOtaLoadPendingLittleFs(") + "}\n"
    source += r'''
void checkRollbackInterruption(const String &targetId, const String &previousId) {
  PullOtaManifest target, previous;
  target.littlefs.url = targetId.empty() ? String("official") : String(targetId + "/littlefs.bin");
  previous.littlefs.url = previousId.empty() ? String("official") : String(previousId + "/littlefs.bin");
  previous.littlefs.sha256 = String(64, 'd');
  previous.version = "3.1.15";
  for (int cut = 0; cut < 20; ++cut) {
    reset();
    useNvs = true;
    assert(pullOtaStorePendingLittleFs(target, previous, targetId, previousId));
    nvs["ota_fsfs_dirty"] = true;
    PullOtaPendingLittleFs value;
    value.combinationHash = targetId;
    value.rollbackAsset = previous.littlefs;
    value.rollbackVersion = previous.version;
    value.rollbackCombinationHash = previousId;
    writesLeft = cut;
    bool complete = false;
    try { complete = activateRollback(value); } catch (const Interrupted &) {}
    writesLeft = -1;
    assert(nvs.at("ota_fspending") && nvs.at("ota_fsfs_dirty"));
    runningCombination = previousId;
    PullOtaPendingLittleFs restore;
    assert(pullOtaLoadPendingLittleFs(restore));
    assert(restore.restore && !restore.restoreAttempted && restore.filesystemDirty);
    assert(restore.asset.url == previous.littlefs.url && restore.asset.sha256 == previous.littlefs.sha256);
    assert(restore.version == previous.version && restore.combinationHash == previousId);
    assert(restore.installCombinationHash == targetId);
    if (complete) {
      assert(nvs.at("ota_fsrestore") && strings.at("ota_fssha") == previous.littlefs.sha256);
      assert(strings["ota_fscombo"] == previousId);
      nvs["ota_fsrestore_try"] = true;
      assert(pullOtaLoadPendingLittleFs(restore) && restore.restoreAttempted);
      nvs.erase("ota_fsrb_stage");
      nvs.erase("ota_fsfs_dirty");
      nvs.erase("ota_fsrestore_try");
      assert(pullOtaLoadPendingLittleFs(restore) && restore.restore && restore.restoreAttempted);
      assert(restore.filesystemDirty && restore.asset.url == previous.littlefs.url);
      runningCombination = String(64, 'f');
      assert(!pullOtaLoadPendingLittleFs(restore) && filesystemRecoveryActive.load());
      assert(nvs.at("ota_fspaused") && !webFilesystemReady.load());
      return;
    }
  }
  assert(false);
}
int main() {
  checkFileBuffer(0, false, false, 0);
  checkFileBuffer(930, false, true, 930);
  checkFileBuffer(2048, false, true, 2048);
  checkFileBuffer(71696, false, true, 2048);
  checkFileBuffer(4096, false, false, 2048);
  checkFileBuffer(94, true, false, 0);
  const String buildA(64, 'a'), buildB(64, 'b');
  checkRollbackInterruption(buildB, buildA);
  checkRollbackInterruption(buildB, "");
  checkRollbackInterruption("", buildA);
  checkRollbackInterruption("", "");
  reset();
  filesystemRecoveryLoad();
  assert(!filesystemRecoveryActive.load());
  nvs["ota_recoveryactive"] = 2;
  filesystemRecoveryLoad();
  assert(filesystemRecoveryActive.load());
  reset();
  nvs["ota_fspending"] = 2;
  assert(!loadFromNvs(saved) && filesystemRecoveryActive.load());
  reset();
  storageOk = false;
  filesystemRecoveryLoad();
  assert(filesystemRecoveryActive.load());
  filesystemRecoveryActive.store(false);
  assert(!loadFromNvs(saved) && filesystemRecoveryActive.load());
  reset();
  PullOtaManifest target, previous;
  target.littlefs.url = buildA + "/littlefs.bin";
  previous.littlefs.url = "official";
  assert(pullOtaStorePendingLittleFs(target, previous, buildA, ""));
  assert(loadFromNvs(saved) && !saved.filesystemDirty && saved.targetAttempts == 0);
  nvs.erase("ota_fsfs_dirty");
  numbers.erase("ota_fstarget_try");
  assert(loadFromNvs(saved) && saved.filesystemDirty && saved.targetAttempts == 2);
  reset();
  pauseReady = false;
  assert(!pullOtaResumePendingLittleFs() && attempts == 0);
  assert(nvs.empty() && strings.size() == 1 && events == std::vector<String>{"error"});
  reset();
  assert(pullOtaStorePendingLittleFs({}, {}, buildB, buildA));
  assert(strings["ota_fsinstall_combo"] == buildB);
  customBuildReportInstallState(buildB, "installing");
  assert(reportedCombination == buildB);
  runningCombination = buildB;
  saved.combinationHash = strings["ota_fscombo"];
  saved.rollbackCombinationHash = strings["ota_fsrb_combo"];
  saved.filesystemDirty = true;
  assert(!pullOtaResumePendingLittleFs() && attempts == 2);
  assert(strings["ota_fscombo"] == buildA && strings["ota_fsinstall_combo"] == buildB);
  runningCombination = buildA; hdsOtaPendingVerify = false; saved = {};
  saved.restore = nvs["ota_fsrestore"];
  assert(saved.restore && pullOtaResumePendingLittleFs());
  assert(reportedCombination == buildB && events[events.size() - 2] == "failed");
  assert(nvs["ota_fspaused"] && strings["ota_fsinstall_combo"] == buildB);
  for (const String &legacyTarget : {buildB, String("invalid"), String("")}) {
    reset(); strings.erase("ota_fsinstall_combo"); strings["ota_fscombo"] = legacyTarget;
    assert(pullOtaRecoveryError());
    assert(reportedCombination == (legacyTarget == buildB ? buildB : String("")));
  }
  reset(); strings.erase("ota_fsinstall_combo"); strings["ota_fscombo"] = buildA;
  nvs["ota_fsrestore"] = true;
  assert(pullOtaRecoveryError() && reportedCombination.empty());
  reset(); strings.erase("ota_fsinstall_combo");
  saved.combinationHash = buildB; saved.rollbackCombinationHash = buildA;
  assert(activateRollback(saved) && strings["ota_fsinstall_combo"] == buildB);
  reset();
  assert(pullOtaStorePendingLittleFs({}, {}, "", buildA));
  assert(pullOtaRecoveryError() && reportedCombination.empty());
  reset(); saved.restore = true;
  assert(pullOtaResumePendingLittleFs());
  assert(attempts == 1 && filesystemRecoveryActive.load() && !webFilesystemReady.load());
  assert((events == std::vector<String>{"stop-fs", "accept-recovery", "failed", "error"}));
  assert(!hdsOtaPendingVerify && nvs["ota_fspaused"]);
  filesystemRecoveryActive.store(false); filesystemRecoveryLoad();
  assert(filesystemRecoveryActive.load());
  reset(); saved.restore = saved.restoreAttempted = true;
  assert(pullOtaResumePendingLittleFs() && attempts == 0);
  reset(); saved.filesystemDirty = true;
  assert(!pullOtaResumePendingLittleFs() && attempts == 2);
  assert((events == std::vector<String>{"rollback"}));
  reset();
  assert(!pullOtaResumePendingLittleFs() && attempts == 2 && events.empty());
  reset(); saved.filesystemDirty = true; activateOk = false;
  assert(pullOtaResumePendingLittleFs() && filesystemRecoveryActive.load());
  reset(); saved.restore = true; storageOk = false;
  assert(!pullOtaResumePendingLittleFs() && hdsOtaPendingVerify);
  reset(); saved.restore = true; acceptOk = false;
  assert(!pullOtaResumePendingLittleFs() && hdsOtaPendingVerify);
  reset(); filesystemRecoveryStore(true); verified = true;
  assert(pullOtaResumePendingLittleFs() && attempts == 0);
  assert(!filesystemRecoveryActive.load() && !nvs["ota_recoveryactive"]);
  assert((events == std::vector<String>{"valid", "clear", "installed", "restart"}));
  reset(); verified = true; clearOk = false;
  assert(pullOtaResumePendingLittleFs() && filesystemRecoveryActive.load());
  for (const auto &event : events) assert(event != "installed" && event != "restart");
  reset(); saved.forwardRecovery = true;
  assert(pullOtaResumePendingLittleFs() && attempts == 2);
  assert(filesystemRecoveryActive.load() && nvs["ota_fspaused"]);
  for (const auto &event : events) assert(event != "rollback" && event != "installed");
  reset(); saved.forwardRecovery = true; succeeds = true;
  assert(pullOtaResumePendingLittleFs() && attempts == 1);
  assert(!filesystemRecoveryActive.load() && events.back() == "restart");
  reset(); saved.forwardRecovery = true; acceptOk = false;
  assert(!pullOtaResumePendingLittleFs() && attempts == 0);
  reset(); saved.forwardRecovery = true; saved.targetAttempts = 2;
  assert(pullOtaResumePendingLittleFs() && attempts == 0 && nvs["ota_fspaused"]);
}
'''
    compiler = shutil.which("g++")
    assert compiler, "g++ is required"
    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory)
        cpp, binary = path / "recovery.cpp", path / "recovery.exe"
        cpp.write_text(source, encoding="utf-8")
        subprocess.run([compiler, "-std=c++17", "-Wall", "-Wextra", "-Werror", str(cpp), "-o", str(binary)], check=True)
        subprocess.run([str(binary)], check=True)
    print("filesystem recovery runtime tests passed")
    inlinePage = setupPage.split('R"html(', 1)[1].split(')html";', 1)[0]
    assert '<script src="/setup/wifi.js" defer></script>' in inlinePage
    script = inlinePage.split("<script>", 1)[1].split("</script>", 1)[0]
    subprocess.run(["node", "-e", r'''
const assert = require('node:assert/strict');
const vm = require('node:vm');
const elements = {
  name: {addEventListener(type, handler) { assert.equal(type, 'submit'); this.submit = handler; }},
  'wifi-form': {dataset: {}},
  'device-name': {value: 'scale'},
  'name-status': {}
};
const calls = [];
let responseStatus = 200;
let responseError = '';
let restarting = true;
let interrupted = false;
vm.runInNewContext(process.argv[1], {
  document: {getElementById: id => elements[id]},
  fetch: async (path, options) => {
    calls.push([path, options.method, options.headers['Content-Type'],
      options.headers['X-HDS-Device-ID'], JSON.parse(options.body)]);
    if (interrupted) throw Error('Connection interrupted');
    return {ok: responseStatus === 200, status: responseStatus,
      json: async () => ({name: 'scale', restarting, error: responseError}),
      clone() { return this; }};
  }
});
(async () => {
  const submit = () => elements.name.submit({preventDefault() {}});
  await submit();
  assert.equal(calls.length, 0);
  assert.equal(elements['name-status'].textContent, 'Checking scale identity...');
  elements['wifi-form'].dataset = {wifiDevice: '111111111111'};
  await submit();
  assert.deepEqual(calls.at(-1), ['/setup/name', 'POST', 'application/json',
    '111111111111', {name: 'scale'}]);
  assert.equal(elements['name-status'].textContent, 'Saved as scale. Restarting.');
  restarting = false;
  await submit();
  assert.equal(elements['name-status'].textContent, 'Already named scale.');
  for (const [status, error, message] of [
    [409, 'wifi_busy', 'Another WiFi operation is running.'],
    [409, 'wifi_device_mismatch', 'This address reached a different scale. Open the original scale before renaming it.'],
    [500, 'device_name_save_failed', 'Could not save the device name.']
  ]) {
    responseStatus = status;
    responseError = error;
    await submit();
    assert.equal(elements['name-status'].textContent, message);
  }
  interrupted = true;
  await submit();
  assert.equal(elements['name-status'].textContent, 'Connection interrupted');
  console.log('fallback HTTP page rename tests passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
''', script], check=True)


if __name__ == "__main__":
    main()
