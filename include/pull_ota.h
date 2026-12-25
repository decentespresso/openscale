#ifndef PULL_OTA_H
#define PULL_OTA_H

#include "config.h"
#if HDS_FEATURE_PULL_OTA

#include "display.h"
#include "parameter.h"
#include "filesystem_recovery.h"
#include "pull_ota_catalog.h"
#include "pull_ota_version.h"
#if HDS_FEATURE_WEBSERVER
#include "webserver.h"
#endif
#include "wifi_setup.h"
#include "wifi_settings.h"
#if __has_include("ota_public_key.h")
#include "ota_public_key.h"
#endif
#if __has_include("custom_ota_public_key.h")
#include "custom_ota_public_key.h"
#endif
#include <Arduino.h>
#include <ArduinoJson.h>
#include <HTTPClient.h>
#include <LittleFS.h>
#include <Preferences.h>
#include <Update.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <esp_partition.h>
#include <esp_ota_ops.h>
#include <mbedtls/md.h>
#include <mbedtls/pk.h>
#include <string.h>
#include <time.h>
#include <utility>

void wifi_init();
void hdsOtaRollbackMarkValid();
bool hdsOtaAcceptFilesystemRecovery();

#ifndef HDS_OTA_MANIFEST_URL
#define HDS_OTA_MANIFEST_URL "https://github.com/decentespresso/openscale/releases/latest/download/manifest.json"
#endif

#ifndef HDS_OTA_ASSET_URL_PREFIX
#define HDS_OTA_ASSET_URL_PREFIX "https://github.com/decentespresso/openscale/releases/download/"
#endif

#ifndef HDS_CUSTOM_BUILD_SERVICE_URL
#define HDS_CUSTOM_BUILD_SERVICE_URL "https://openscale-custom-builds.odevstudio.workers.dev"
#endif

#ifndef HDS_CUSTOM_BUILD_COMBINATION_HASH
#define HDS_CUSTOM_BUILD_COMBINATION_HASH ""
#endif

#ifndef HDS_OTA_MANIFEST_PUBLIC_KEY_1_PEM
#define HDS_OTA_MANIFEST_PUBLIC_KEY_1_PEM ""
#endif

#ifndef HDS_OTA_MANIFEST_PUBLIC_KEY_2_PEM
#define HDS_OTA_MANIFEST_PUBLIC_KEY_2_PEM ""
#endif

#ifndef HDS_OTA_MANIFEST_PUBLIC_KEY_3_PEM
#define HDS_OTA_MANIFEST_PUBLIC_KEY_3_PEM ""
#endif

static const size_t HDS_OTA_MANIFEST_MAX_BYTES = 16384;
static const size_t HDS_OTA_MANIFEST_SIGNATURE_MAX_BYTES = 1024;
static const size_t HDS_OTA_BUFFER_BYTES = 1024;
static const unsigned long HDS_OTA_WIFI_TIMEOUT_MS = 45000;
static const unsigned long HDS_OTA_PENDING_WIFI_TIMEOUT_MS = HDS_OTA_WIFI_TIMEOUT_MS;
static const unsigned long HDS_OTA_HTTP_TIMEOUT_MS = 20000;
static const unsigned long HDS_OTA_CLOCK_TIMEOUT_MS = 8000;
static const unsigned long HDS_OTA_CONFIRM_TIMEOUT_MS = 15000;
static const unsigned long HDS_OTA_CONFIRM_HOLD_MS = 1200;
static const unsigned long HDS_OTA_PICK_TIMEOUT_MS = 30000;
static const uint32_t HDS_OTA_TASK_STACK_BYTES = 24576;
static const uint8_t HDS_OTA_MAX_RELEASE_CHOICES = 10;
static const char *HDS_OTA_CHIP = "esp32s3";
static const char *HDS_OTA_ENVIRONMENT = "esp32s3";
static const char *HDS_OTA_PARTITION_SCHEMA = "esp32s3-default-8mb-ota-spiffs-1536k";
static const char *HDS_OTA_FS_PARTITION_LABEL = "spiffs";
static const uint32_t HDS_OTA_FLASH_SIZE = 8388608;
static const uint32_t HDS_OTA_APP_PARTITION_MIN_SIZE = 3342336;
static const uint32_t HDS_OTA_FS_PARTITION_SIZE = 1572864;
static const uint32_t HDS_OTA_FS_SCHEMA = 1;
static const char *HDS_OTA_MIN_INSTALL_VERSION = "3.1.13";

struct PullOtaAsset {
  bool present = false;
  bool required = false;
  String url = "";
  size_t size = 0;
  String sha256 = "";
};

struct PullOtaManifest {
  String model = "";
  String version = "";
  String minFrom = "";
  String releaseNotesUrl = "";
  String pcb = "";
  String chip = "";
  String environment = "";
  String partitionSchema = "";
  String fsPartitionLabel = "";
  uint32_t flashSize = 0;
  uint32_t appPartitionMinSize = 0;
  uint32_t fsPartitionSize = 0;
  uint32_t fsSchema = 0;
  uint8_t forwardRecoveryVersion = 0;
  PullOtaAsset firmware;
  PullOtaAsset littlefs;
};

bool customBuildFetchManifest(const String &combinationHash, PullOtaManifest &manifest);
void customBuildReportInstalled(const String &failedCombinationHash = "");
void customBuildReportInstallState(const String &combinationHash, const char *state);

struct PullOtaReleaseList {
  std::array<PullOtaManifest, HDS_OTA_MAX_RELEASE_CHOICES> releases;
  uint8_t count = 0;
};

struct PullOtaReleaseSelection {
  uint8_t indices[HDS_OTA_MAX_RELEASE_CHOICES];
  uint8_t count = 0;
};

struct PullOtaPendingLittleFs {
  bool present = false;
  bool restore = false;
  bool restoreAttempted = false;
  bool filesystemDirty = false;
  bool forwardRecovery = false;
  uint8_t targetAttempts = 0;
  String version = "";
  String rollbackVersion = "";
  String combinationHash = "";
  String rollbackCombinationHash = "";
  String installCombinationHash = "";
  String fsPartitionLabel = "";
  uint32_t fsPartitionSize = 0;
  uint32_t fsSchema = 0;
  PullOtaAsset asset;
  PullOtaAsset rollbackAsset;
};

#include "pull_ota_manifest.h"
#include "pull_ota_integrity.h"
#include "pull_ota_picker.h"

bool pullOtaEnsureWifi(unsigned long timeoutMs = HDS_OTA_WIFI_TIMEOUT_MS) {
  if (!wifiCredentialsSaved()) {
    return pullOtaFail("No saved WiFi", "Use setup first");
  }
  if (!b_wifiEnabled) {
    pullOtaDraw("Starting WiFi");
    b_wifiOnBoot = true;
    wifi_init();
  }
  unsigned long startedAt = millis();
  while (millis() - startedAt < timeoutMs) {
    if (wifiStationReadyForOta()) return true;
    wifiSupervise();
    delay(100);
  }
  return wifiStationReadyForOta() || pullOtaFail("WiFi failed", "Try again");
}

bool pullOtaClearPendingLittleFs() {
  Preferences preferences;
  if (!preferences.begin("ota_fs", false)) {
    return false;
  }
  bool ok = preferences.clear();
  preferences.end();
  return ok;
}

bool pullOtaStorePendingLittleFs(
    const PullOtaManifest &manifest,
    const PullOtaManifest &rollbackManifest,
    const String &combinationHash = "",
    const String &rollbackCombinationHash = "") {
  const bool forwardRecovery = !rollbackManifest.littlefs.present;
  if (!manifest.littlefs.present || !manifest.littlefs.required ||
      (forwardRecovery ? manifest.forwardRecoveryVersion != HDS_OTA_FORWARD_RECOVERY_VERSION
                       : !rollbackManifest.littlefs.required) ||
      (combinationHash.length() > 0 && !pullOtaShaLooksValid(combinationHash)) ||
      (rollbackCombinationHash.length() > 0 &&
       !pullOtaShaLooksValid(rollbackCombinationHash))) {
    return false;
  }
  Preferences preferences;
  if (!preferences.begin("ota_fs", false)) {
    return false;
  }
  bool ok = preferences.clear() &&
            (combinationHash.length() == 0 ||
             preferences.putString("install_combo", combinationHash) == 64) &&
            (!forwardRecovery ||
             (preferences.putUChar("recovery", HDS_OTA_FORWARD_RECOVERY_VERSION) > 0 &&
              preferences.putString("fw_sha", manifest.firmware.sha256) > 0 &&
              preferences.putUInt("fw_size", (uint32_t)manifest.firmware.size) > 0)) &&
            (combinationHash.length() == 0 ||
             preferences.putString("combo", combinationHash) == 64) &&
            (rollbackCombinationHash.length() == 0 ||
             preferences.putString("rb_combo", rollbackCombinationHash) == 64) &&
            preferences.putString("url", manifest.littlefs.url) > 0 &&
            preferences.putUInt("size", (uint32_t)manifest.littlefs.size) > 0 &&
            preferences.putString("sha", manifest.littlefs.sha256) > 0 &&
            preferences.putString("version", manifest.version) > 0 &&
            (forwardRecovery ||
            (preferences.putString("rb_url", rollbackManifest.littlefs.url) > 0 &&
            preferences.putUInt("rb_size", (uint32_t)rollbackManifest.littlefs.size) > 0 &&
            preferences.putString("rb_sha", rollbackManifest.littlefs.sha256) > 0 &&
            preferences.putString("rb_ver", rollbackManifest.version) > 0)) &&
            preferences.putString("label", manifest.fsPartitionLabel) > 0 &&
            preferences.putUInt("fs_size", manifest.fsPartitionSize) > 0 &&
            preferences.putUInt("fs_schema", manifest.fsSchema) > 0 &&
            preferences.putBool("restore", false) > 0 &&
            preferences.putBool("restore_try", false) > 0 &&
            preferences.putBool("fs_dirty", false) > 0 &&
            preferences.putUChar("target_try", 0) > 0 &&
            preferences.putBool("pending", true) > 0;
  preferences.end();
  return ok;
}

bool pullOtaActivateRollbackLittleFs(const PullOtaPendingLittleFs &pending);
bool pullOtaRecoveryError();

bool pullOtaLoadPendingLittleFs(PullOtaPendingLittleFs &pending) {
  bool hasPending;
  if (!filesystemReadFlag("ota_fs", "pending", hasPending)) {
    filesystemRecoveryActive.store(true);
    return false;
  }
  if (!hasPending) return false;
  Preferences preferences;
  if (!preferences.begin("ota_fs", true)) {
    filesystemRecoveryActive.store(true);
    return false;
  }
  if (preferences.getBool("paused", false) && filesystemRecoveryActive.load()) {
    preferences.end();
    return false;
  }
  PullOtaPendingLittleFs loaded;
  loaded.present = true;
  loaded.asset.present = true;
  loaded.asset.required = true;
  loaded.asset.url = preferences.getString("url", "");
  loaded.asset.size = (size_t)preferences.getUInt("size", 0);
  loaded.asset.sha256 = preferences.getString("sha", "");
  loaded.asset.sha256.trim();
  loaded.asset.sha256.toLowerCase();
  loaded.version = preferences.getString("version", "");
  loaded.version.trim();
  loaded.combinationHash = preferences.getString("combo", "");
  loaded.combinationHash.trim();
  loaded.combinationHash.toLowerCase();
  loaded.installCombinationHash = preferences.getString("install_combo", "");
  loaded.installCombinationHash.trim();
  loaded.installCombinationHash.toLowerCase();
  const bool rollbackStaged = preferences.getBool("rb_stage", false);
  loaded.restore = rollbackStaged || preferences.getBool("restore", false);
  loaded.restoreAttempted = preferences.getBool("restore_try", true);
  loaded.filesystemDirty = loaded.restore || preferences.getBool("fs_dirty", true);
  const uint8_t recoveryVersion = preferences.getUChar("recovery", 0);
  loaded.forwardRecovery = recoveryVersion == HDS_OTA_FORWARD_RECOVERY_VERSION;
  PullOtaAsset recoveryFirmware;
  recoveryFirmware.sha256 = preferences.getString("fw_sha", "");
  recoveryFirmware.size = preferences.getUInt("fw_size", 0);
  loaded.targetAttempts = preferences.getUChar("target_try", 2);
  loaded.rollbackAsset.present = true;
  loaded.rollbackAsset.required = true;
  loaded.rollbackAsset.url = preferences.getString("rb_url", "");
  loaded.rollbackAsset.size = (size_t)preferences.getUInt("rb_size", 0);
  loaded.rollbackAsset.sha256 = preferences.getString("rb_sha", "");
  loaded.rollbackAsset.sha256.trim();
  loaded.rollbackAsset.sha256.toLowerCase();
  loaded.rollbackVersion = preferences.getString("rb_ver", "");
  loaded.rollbackVersion.trim();
  loaded.rollbackCombinationHash = preferences.getString("rb_combo", "");
  loaded.rollbackCombinationHash.trim();
  loaded.rollbackCombinationHash.toLowerCase();
  loaded.fsPartitionLabel = preferences.getString("label", "");
  loaded.fsPartitionSize = preferences.getUInt("fs_size", 0);
  loaded.fsSchema = preferences.getUInt("fs_schema", 0);
  preferences.end();
  if (rollbackStaged) {
    loaded.asset = std::move(loaded.rollbackAsset);
    loaded.version = std::move(loaded.rollbackVersion);
    loaded.combinationHash = std::move(loaded.rollbackCombinationHash);
  }
  if (recoveryVersion != 0 &&
      (!loaded.forwardRecovery || loaded.restore || recoveryFirmware.size == 0 ||
       !pullOtaShaLooksValid(recoveryFirmware.sha256))) {
    pullOtaRecoveryError();
    return false;
  }
  const bool targetUrlAllowed = loaded.combinationHash.length() == 0
      ? pullOtaUrlAllowed(loaded.asset.url)
      : pullOtaCustomLittleFsUrlAllowed(
          loaded.asset.url, loaded.combinationHash);
  if (!targetUrlAllowed ||
      !pullOtaShaLooksValid(loaded.asset.sha256) ||
      loaded.asset.size != HDS_OTA_FS_PARTITION_SIZE ||
      loaded.fsPartitionLabel != HDS_OTA_FS_PARTITION_LABEL ||
      loaded.fsPartitionSize != HDS_OTA_FS_PARTITION_SIZE ||
      loaded.fsSchema != HDS_OTA_FS_SCHEMA) {
    if (loaded.filesystemDirty) pullOtaRecoveryError();
    else pullOtaClearPendingLittleFs();
    return false;
  }
  const bool rollbackUrlAllowed = loaded.rollbackCombinationHash.length() == 0
      ? pullOtaUrlAllowed(loaded.rollbackAsset.url)
      : pullOtaCustomLittleFsUrlAllowed(
          loaded.rollbackAsset.url, loaded.rollbackCombinationHash);
  if (!loaded.restore && !loaded.forwardRecovery &&
      (!rollbackUrlAllowed ||
       !pullOtaShaLooksValid(loaded.rollbackAsset.sha256) ||
       loaded.rollbackAsset.size != HDS_OTA_FS_PARTITION_SIZE ||
       (loaded.rollbackCombinationHash.length() == 0 &&
        !pullOtaVersionIsRelease(loaded.rollbackVersion.c_str())))) {
    if (loaded.filesystemDirty) pullOtaRecoveryError();
    else pullOtaClearPendingLittleFs();
    return false;
  }
  const bool recoveryFirmwareMatches = !loaded.forwardRecovery ||
      pullOtaPartitionShaMatches(recoveryFirmware, esp_ota_get_running_partition());
  if (!pullOtaIdentityMatches(loaded.version, loaded.combinationHash) || !recoveryFirmwareMatches) {
    if (loaded.forwardRecovery && loaded.filesystemDirty) {
      pullOtaRecoveryError();
      return false;
    }
    if (!loaded.restore && loaded.filesystemDirty &&
        pullOtaIdentityMatches(
            loaded.rollbackVersion, loaded.rollbackCombinationHash)) {
      if (!pullOtaActivateRollbackLittleFs(loaded)) {
        pullOtaRecoveryError();
        return false;
      }
      return pullOtaLoadPendingLittleFs(pending);
    }
    if (loaded.filesystemDirty) pullOtaRecoveryError();
    else pullOtaClearPendingLittleFs();
    return false;
  }
  pending = std::move(loaded);
  return true;
}

bool pullOtaActivateRollbackLittleFs(const PullOtaPendingLittleFs &pending) {
  Preferences preferences;
  if (!preferences.begin("ota_fs", false)) {
    return false;
  }
  const String attemptedCombination = preferences.getString("install_combo", pending.combinationHash);
  bool ok = (attemptedCombination.length() == 0 ||
             preferences.putString("install_combo", attemptedCombination) == 64) &&
            preferences.putBool("rb_stage", true) > 0 &&
            preferences.putString("url", pending.rollbackAsset.url) > 0 &&
            preferences.putUInt("size", (uint32_t)pending.rollbackAsset.size) > 0 &&
            preferences.putString("sha", pending.rollbackAsset.sha256) > 0 &&
            (pending.rollbackCombinationHash.length() == 0
                 ? !preferences.isKey("combo") || preferences.remove("combo")
                 : preferences.putString("combo", pending.rollbackCombinationHash) == 64) &&
            preferences.putString("version", pending.rollbackVersion) > 0 &&
            preferences.putBool("restore_try", false) > 0 &&
            preferences.putBool("restore", true) > 0;
  preferences.end();
  return ok;
}

bool pullOtaBeginRollbackLittleFsAttempt() {
  Preferences preferences;
  if (!preferences.begin("ota_fs", false)) {
    return false;
  }
  bool ok = preferences.putBool("restore_try", true) > 0;
  preferences.end();
  return ok;
}

bool pullOtaBeginTargetLittleFsAttempt(uint8_t attempt) {
  Preferences preferences;
  if (!preferences.begin("ota_fs", false)) {
    return false;
  }
  bool ok = preferences.putUChar("target_try", attempt) > 0;
  preferences.end();
  return ok;
}

bool pullOtaMarkPendingLittleFsDirty() {
  Preferences preferences;
  if (!preferences.begin("ota_fs", false)) {
    return false;
  }
  bool ok = preferences.putBool("fs_dirty", true) > 0;
  preferences.end();
  return ok;
}

bool pullOtaHasPendingLittleFs() {
  PullOtaPendingLittleFs pending;
  return pullOtaLoadPendingLittleFs(pending);
}

void pullOtaPauseFilesystemServices() {
  webFilesystemReady.store(false);
#if HDS_FEATURE_WEBSERVER
  stopWebServer();
#endif
  LittleFS.end();
  delay(200);
}

void pullOtaResumeFilesystemServices() {
  if (!filesystemRecoveryActive.load()) LittleFS.begin();
#if HDS_FEATURE_WEBSERVER
  if (b_wifiEnabled) {
    startWebServer();
  }
#endif
}

#include "pull_ota_download.h"

bool pullOtaInstall(
    const PullOtaManifest &manifest,
    const PullOtaManifest &rollbackManifest,
    const String &combinationHash = "",
    const String &rollbackCombinationHash = "") {
  if (!otaRuntimeIsPaused()) {
    return pullOtaFail("OTA runtime pause failed");
  }
  if (!rollbackManifest.littlefs.present &&
      manifest.forwardRecoveryVersion != HDS_OTA_FORWARD_RECOVERY_VERSION) {
    return pullOtaFail("Recovery unsupported", "Choose newer build");
  }
  if ((pullOtaCompareVersions(manifest.version, "3.1.15") < 0 ||
       (rollbackManifest.version.length() > 0 &&
        pullOtaCompareVersions(rollbackManifest.version, "3.1.15") < 0)) &&
      !params.prepareLegacyDowngrade()) {
    return pullOtaFail("WiFi storage failed", "Update cancelled");
  }
  b_ota = true;
  if (!pullOtaStorePendingLittleFs(
          manifest,
          rollbackManifest,
          combinationHash,
          rollbackCombinationHash)) {
    return pullOtaFail("FS state failed");
  }
  customBuildReportInstallState(combinationHash, "installing");
  if (!pullOtaStreamAsset(manifest.firmware, U_FLASH, "Firmware")) {
    customBuildReportInstallState(combinationHash, "failed");
    pullOtaClearPendingLittleFs();
    return false;
  }
  pullOtaDraw("Firmware done", "Restarting", "Web UI next");
  delay(1500);
  remoteQueueOtaResetAt(millis());
  return true;
}

bool pullOtaVerifyPendingLittleFs(const PullOtaPendingLittleFs &pending) {
  if (!pullOtaLittleFsPartitionSizeMatches(pending.fsPartitionSize)) {
    return false;
  }
  if (!pullOtaPartitionShaMatches(pending.asset)) {
    return false;
  }
  LittleFS.end();
  if (!LittleFS.begin()) {
    return false;
  }
  return LittleFS.totalBytes() > 0;
}

bool pullOtaRecoveryError() {
  filesystemRecoveryActive.store(true);
  pullOtaPauseFilesystemServices();
  if (!filesystemRecoveryStore(true)) return false;
  Preferences preferences;
  if (!preferences.begin("ota_fs", false)) return false;
  const String attemptedCombination = preferences.getString(
      "install_combo", (preferences.getBool("restore", false) || preferences.getBool("rb_stage", false))
          ? String("") : preferences.getString("combo", ""));
  const bool paused = preferences.putBool("paused", true) > 0;
  preferences.end();
  if (!paused || !hdsOtaAcceptFilesystemRecovery()) return false;
  if (pullOtaShaLooksValid(attemptedCombination)) {
    customBuildReportInstallState(attemptedCombination, "failed");
  }
  Serial.println("[pull-ota] LittleFS could not be installed; WiFi setup and OTA remain available");
  pullOtaFail("LittleFS could not", "be installed");
  return true;
}

bool pullOtaAttemptPendingLittleFs(
    const PullOtaPendingLittleFs &pending,
    bool &filesystemWriteStarted) {
  filesystemRecoveryActive.store(true);
  pullOtaDraw("Updating web UI", pending.version.c_str());
  if (!pullOtaEnsureWifi(HDS_OTA_PENDING_WIFI_TIMEOUT_MS)) {
    return false;
  }
  if (!pullOtaClockReady()) {
    pullOtaFail("Clock failed", "TLS blocked");
    return false;
  }
  b_ota = true;
  if (!pullOtaStreamAsset(
          pending.asset, U_SPIFFS, "LittleFS", &filesystemWriteStarted)) {
    return false;
  }
  if (!pullOtaVerifyPendingLittleFs(pending)) {
    pullOtaFail("FS verify failed", "Retry later");
    return false;
  }
  return true;
}

bool pullOtaResumePendingLittleFs() {
  if (!otaRuntimeIsPaused()) {
    return pullOtaFail("OTA runtime pause failed");
  }
  PullOtaPendingLittleFs pending;
  if (!pullOtaLoadPendingLittleFs(pending)) {
    return true;
  }
  uint8_t maxAttempts = pending.restore ? 1 : 2;
  uint8_t attempts = pending.restore ? 0 : pending.targetAttempts;
  bool filesystemWriteStarted = pending.filesystemDirty;
  bool updated = pullOtaVerifyPendingLittleFs(pending);
  if (pending.forwardRecovery && !updated &&
      (!filesystemRecoveryStore(true) || !hdsOtaAcceptFilesystemRecovery())) {
    return false;
  }
  while (!updated && attempts < maxAttempts) {
    attempts++;
    bool attemptRecorded = pending.restore
        ? !pending.restoreAttempted && pullOtaBeginRollbackLittleFsAttempt()
        : pullOtaBeginTargetLittleFsAttempt(attempts);
    if (!attemptRecorded) {
      return pullOtaRecoveryError();
    }
    bool attemptWriteStarted = false;
    if (pullOtaAttemptPendingLittleFs(pending, attemptWriteStarted)) {
      filesystemWriteStarted = filesystemWriteStarted || attemptWriteStarted;
      updated = true;
      break;
    }
    filesystemWriteStarted = filesystemWriteStarted || attemptWriteStarted;
    if (pending.restore) {
      return pullOtaRecoveryError();
    }
  }
  if (!updated) {
    if (pending.forwardRecovery) return pullOtaRecoveryError();
    if (filesystemWriteStarted && !pullOtaActivateRollbackLittleFs(pending)) {
      return pullOtaRecoveryError();
    }
    return false;
  }
  hdsOtaRollbackMarkValid();
  if (!filesystemRecoveryStore(false)) return pullOtaRecoveryError();
  if (!pullOtaClearPendingLittleFs()) {
    pullOtaFail("FS state failed");
    return pullOtaRecoveryError();
  }
  customBuildReportInstalled(pending.restore ? pending.installCombinationHash : "");
  pullOtaDraw("Update done", "Restarting");
  delay(1500);
  remoteQueueOtaResetAt(millis());
  return true;
}

bool pullOtaFindTargetRelease(
    const PullOtaReleaseList &catalog,
    const PullOtaReleaseSelection &selection,
    const PullOtaTargetVersion &target,
    uint8_t *selectedCatalogIndex) {
  char wanted[HDS_OTA_TARGET_VERSION_BUFFER_BYTES];
  if (selectedCatalogIndex == nullptr ||
      !pullOtaFormatTargetVersion(target, wanted, sizeof(wanted))) {
    return false;
  }
  for (uint8_t i = 0; i < selection.count; i++) {
    uint8_t catalogIndex = selection.indices[i];
    char offered[HDS_OTA_TARGET_VERSION_BUFFER_BYTES];
    if (!pullOtaNormalizeVersionPrefix(
            catalog.releases[catalogIndex].version.c_str(), offered, sizeof(offered))) {
      continue;
    }
    if (strcmp(offered, wanted) == 0) {
      *selectedCatalogIndex = catalogIndex;
      return true;
    }
  }
  return false;
}

void pullOtaRunUpdate(const PullOtaTargetVersion &target) {
  if (pullOtaHasPendingLittleFs()) {
    pullOtaResumePendingLittleFs();
    return;
  }
  pullOtaDraw("Checking update");
  if (!pullOtaEnsureWifi()) {
    return;
  }
  if (!pullOtaClockReady()) {
    pullOtaFail("Clock failed", "TLS blocked");
    return;
  }
  PullOtaReleaseList catalog;
  PullOtaReleaseSelection selection;
  PullOtaManifest rollbackManifest;
  bool rollbackFound = false;
  {
    String body;
    if (!pullOtaFetchSignedManifest(body)) {
      pullOtaFail("Signature failed");
      return;
    }
    if (!pullOtaParseManifest(body, catalog)) {
      pullOtaFail("Manifest invalid");
      return;
    }
  }
  pullOtaBuildSelectableReleases(catalog, selection);
  if (selection.count == 0) {
    if (target.present) {
      pullOtaFail("Version not offered");
      return;
    }
    pullOtaDraw("Newest stable", pullOtaCurrentVersion().c_str());
    delay(2000);
    return;
  }
  const String rollbackCombinationHash = pullOtaCurrentCombinationHash();
  if (rollbackCombinationHash.length() > 0) {
    rollbackFound = customBuildFetchManifest(rollbackCombinationHash, rollbackManifest);
  } else {
    rollbackFound = pullOtaFindCurrentRelease(catalog, rollbackManifest);
    if (!rollbackFound) rollbackFound = pullOtaFetchCurrentReleaseManifest(rollbackManifest);
  }
  if (!rollbackFound) rollbackManifest = PullOtaManifest();
  uint8_t selectedCatalogIndex = 0;
  if (target.present) {
    if (!pullOtaFindTargetRelease(catalog, selection, target, &selectedCatalogIndex)) {
      pullOtaFail("Version not offered");
      return;
    }
    PullOtaManifest manifest = std::move(catalog.releases[selectedCatalogIndex]);
    pullOtaInstall(manifest, rollbackManifest, "", rollbackCombinationHash);
    return;
  }
  if (!pullOtaHasNewerRelease(catalog, selection)) {
    pullOtaDraw("No newer stable", pullOtaCurrentVersion().c_str());
    delay(1500);
  }
  if (!pullOtaPickRelease(catalog, selection, &selectedCatalogIndex)) {
    return;
  }
  PullOtaManifest manifest = std::move(catalog.releases[selectedCatalogIndex]);
  if (!pullOtaConfirmInstall(manifest)) {
    return;
  }
  pullOtaInstall(manifest, rollbackManifest, "", rollbackCombinationHash);
}

void pullOtaStoreRequestedTarget(const PullOtaTargetVersion &target) {
  portENTER_CRITICAL(&wsPendingMux);
  requestedOtaTargetMajor = target.major;
  requestedOtaTargetMinor = target.minor;
  requestedOtaTargetPatch = target.patch;
  requestedOtaTargetPresent = target.present;
  portEXIT_CRITICAL(&wsPendingMux);
}

PullOtaTargetVersion pullOtaLoadRequestedTarget() {
  PullOtaTargetVersion target;
  portENTER_CRITICAL(&wsPendingMux);
  target.major = requestedOtaTargetMajor;
  target.minor = requestedOtaTargetMinor;
  target.patch = requestedOtaTargetPatch;
  target.present = requestedOtaTargetPresent;
  portEXIT_CRITICAL(&wsPendingMux);
  return target;
}

void pullOtaUpdateTask(void *args) {
  (void)args;
  const unsigned long pauseStartedAt = millis();
  while (!otaRuntimeIsPaused() &&
         millis() - pauseStartedAt < OTA_RUNTIME_PAUSE_TIMEOUT_MS) {
    delay(1);
  }
  if (!otaRuntimeIsPaused()) {
    pullOtaFail("OTA runtime pause failed");
    b_ota = false;
    b_pullOtaRunning = false;
    wifiReleaseExternalOperation();
    vTaskDelete(NULL);
    return;
  }
  pullOtaRunUpdate(pullOtaLoadRequestedTarget());
  portENTER_CRITICAL(&wsPendingMux);
  const bool restartPending = (wsPendingMask & WSP_OTA_RESET) != 0;
  portEXIT_CRITICAL(&wsPendingMux);
  if (!restartPending) {
    if (filesystemRecoveryActive.load()) pullOtaResumeFilesystemServices();
    b_ota = false;
    b_pullOtaRunning = false;
    wifiReleaseExternalOperation();
  }
  vTaskDelete(NULL);
}

void pullOtaUpdate(const PullOtaTargetVersion &target) {
  if (b_pullOtaRunning || b_ota) {
    return;
  }
  if (!wifiReserveExternalOperation()) {
    pullOtaFail("WiFi busy", "Try again later");
    return;
  }
  setOtaRuntimePaused(false);
  b_pullOtaRunning = true;
  b_ota = true;
  pullOtaStoreRequestedTarget(target);
  BaseType_t started = xTaskCreate(
      pullOtaUpdateTask,
      "Pull OTA",
      HDS_OTA_TASK_STACK_BYTES,
      NULL,
      1,
      NULL);
  if (started != pdPASS) {
    b_pullOtaRunning = false;
    b_ota = false;
    wifiReleaseExternalOperation();
    pullOtaFail("OTA task failed");
  }
}

#endif

#endif
