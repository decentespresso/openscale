#ifndef PULL_OTA_MANIFEST_H
#define PULL_OTA_MANIFEST_H

String pullOtaCurrentVersion() {
  String version = FIRMWARE_VER;
  int colon = version.indexOf(':');
  if (colon >= 0) {
    version = version.substring(colon + 1);
  }
  version.trim();
  return version;
}

bool pullOtaCurrentReleaseVersion(String &version) {
  version = pullOtaCurrentVersion();
  version.trim();
  if (version.startsWith("v") || version.startsWith("V")) version.remove(0, 1);
  return pullOtaVersionIsRelease(version.c_str());
}

bool pullOtaParseVersionTriplet(String version, uint16_t parts[3]) {
  version.trim();
  PullOtaVersionTriplet parsed;
  if (!pullOtaParseVersionPrefix(version.c_str(), parsed) || parsed.suffixMarker != '\0') {
    return false;
  }
  for (uint8_t part = 0; part < 3; part++) parts[part] = parsed.parts[part];
  return true;
}

bool pullOtaVersionLooksStable(const String &version) {
  String trimmed = version;
  trimmed.trim();
  return pullOtaVersionIsStable(trimmed.c_str());
}

bool pullOtaTryCompareVersions(const String &left, const String &right, int &order) {
  String leftTrimmed = left;
  String rightTrimmed = right;
  leftTrimmed.trim();
  rightTrimmed.trim();
  return pullOtaTryCompareVersionPrefixes(leftTrimmed.c_str(), rightTrimmed.c_str(), order);
}

int pullOtaCompareVersions(const String &left, const String &right) {
  int order = 0;
  return pullOtaTryCompareVersions(left, right, order) ? order : 0;
}

bool pullOtaUrlAllowed(const String &url) {
  return url.startsWith(HDS_OTA_ASSET_URL_PREFIX);
}

bool pullOtaManifestUrlAllowed(const String &url) {
  return url == HDS_OTA_MANIFEST_URL ||
         (pullOtaUrlAllowed(url) && url.endsWith("/manifest.json"));
}

bool pullOtaShaLooksValid(String value) {
  value.trim();
  if (value.length() != 64) {
    return false;
  }
  for (int i = 0; i < value.length(); i++) {
    char c = value.charAt(i);
    bool digit = c >= '0' && c <= '9';
    bool lower = c >= 'a' && c <= 'f';
    bool upper = c >= 'A' && c <= 'F';
    if (!digit && !lower && !upper) {
      return false;
    }
  }
  return true;
}

bool pullOtaCustomLittleFsUrlAllowed(
    const String &url,
    const String &combinationHash) {
  return pullOtaShaLooksValid(combinationHash) &&
         url == String(HDS_CUSTOM_BUILD_SERVICE_URL) + "/v1/" +
                    combinationHash + "/littlefs.bin";
}

String pullOtaCurrentCombinationHash() {
  String combinationHash = HDS_CUSTOM_BUILD_COMBINATION_HASH;
  combinationHash.trim();
  combinationHash.toLowerCase();
  return pullOtaShaLooksValid(combinationHash) ? combinationHash : "";
}

bool pullOtaIdentityMatches(
    const String &version,
    const String &combinationHash) {
  const String currentCombinationHash = pullOtaCurrentCombinationHash();
  if (combinationHash.length() > 0 || currentCombinationHash.length() > 0) {
    return pullOtaShaLooksValid(combinationHash) &&
           combinationHash == currentCombinationHash;
  }
  return version == pullOtaCurrentVersion();
}

bool pullOtaParseAsset(
    JsonVariant variant,
    PullOtaAsset &asset,
    bool requiredDefault,
    const char *assetUrlPrefix = HDS_OTA_ASSET_URL_PREFIX) {
  JsonObject object = variant.as<JsonObject>();
  if (object.isNull()) {
    return false;
  }
  const char *url = object["url"] | "";
  const char *sha = object["sha256"] | "";
  unsigned long size = object["size"] | 0UL;
  String shaValue = sha;
  shaValue.trim();
  shaValue.toLowerCase();
  if (url[0] == '\0' || size == 0 || !pullOtaShaLooksValid(shaValue)) {
    return false;
  }
  asset.present = true;
  asset.required = object["required"] | requiredDefault;
  asset.url = url;
  asset.size = (size_t)size;
  asset.sha256 = shaValue;
  return assetUrlPrefix != nullptr && asset.url.startsWith(assetUrlPrefix);
}

bool pullOtaManifestCompatible(const PullOtaManifest &manifest) {
  if (manifest.chip != HDS_OTA_CHIP) {
    return false;
  }
  if (manifest.environment != HDS_OTA_ENVIRONMENT) {
    return false;
  }
  if (manifest.partitionSchema != HDS_OTA_PARTITION_SCHEMA) {
    return false;
  }
  if (ESP.getFlashChipSize() < manifest.flashSize) {
    return false;
  }
  if (ESP.getFreeSketchSpace() < manifest.appPartitionMinSize) {
    return false;
  }
  if (manifest.firmware.size > ESP.getFreeSketchSpace()) {
    return false;
  }
  if (manifest.fsPartitionLabel != HDS_OTA_FS_PARTITION_LABEL) {
    return false;
  }
  const esp_partition_t *fsPartition = esp_partition_find_first(
      ESP_PARTITION_TYPE_DATA, ESP_PARTITION_SUBTYPE_DATA_SPIFFS,
      HDS_OTA_FS_PARTITION_LABEL);
  if (fsPartition == nullptr || fsPartition->size != manifest.fsPartitionSize) {
    return false;
  }
  if (manifest.littlefs.present && manifest.littlefs.size != manifest.fsPartitionSize) {
    return false;
  }
  return manifest.fsSchema == HDS_OTA_FS_SCHEMA;
}

bool pullOtaReleaseCanRunFromCurrent(const PullOtaManifest &manifest) {
  int order = 0;
  if (!pullOtaTryCompareVersions(manifest.version, HDS_OTA_MIN_INSTALL_VERSION, order) || order < 0) {
    return false;
  }
  return manifest.minFrom.length() == 0 ||
         (pullOtaTryCompareVersions(pullOtaCurrentVersion(), manifest.minFrom, order) && order >= 0);
}

bool pullOtaParseManifestObject(
    JsonObject root,
    PullOtaManifest &manifest,
    const char *assetUrlPrefix = HDS_OTA_ASSET_URL_PREFIX,
    bool requireStableVersion = true) {
  const char *model = root["model"] | "";
  const char *version = root["version"] | "";
  const char *minFrom = root["min_from"] | "";
  const char *releaseNotesUrl = root["release_notes_url"] | "";
  const char *pcb = root["pcb"] | "";
  const char *chip = root["chip"] | "";
  const char *environment = root["environment"] | "";
  const char *partitionSchema = root["partition_schema"] | "";
  const char *fsPartitionLabel = root["fs_partition_label"] | "";
  unsigned long flashSize = root["flash_size"] | 0UL;
  unsigned long appPartitionMinSize = root["app_partition_min_size"] | 0UL;
  unsigned long fsPartitionSize = root["fs_partition_size"] | 0UL;
  unsigned long fsSchema = root["fs_schema"] | 0UL;
  PullOtaVersionTriplet parsedVersion;
  if (String(model) != "hds" ||
      (requireStableVersion ? !pullOtaVersionLooksStable(version)
                            : !pullOtaVersionHasComparablePrefix(version, parsedVersion))) {
    return false;
  }
  if (minFrom[0] != '\0' && !pullOtaVersionLooksStable(minFrom)) {
    return false;
  }
  if (pcb[0] != '\0' && String(pcb) != String(PCB_VER)) {
    return false;
  }
  if (chip[0] == '\0' || environment[0] == '\0' || partitionSchema[0] == '\0' ||
      fsPartitionLabel[0] == '\0' || flashSize == 0 ||
      appPartitionMinSize == 0 || fsPartitionSize == 0 || fsSchema == 0) {
    return false;
  }
  manifest.model = model;
  manifest.version = version;
  manifest.minFrom = minFrom;
  manifest.releaseNotesUrl = releaseNotesUrl;
  manifest.pcb = pcb;
  manifest.chip = chip;
  manifest.environment = environment;
  manifest.partitionSchema = partitionSchema;
  manifest.fsPartitionLabel = fsPartitionLabel;
  manifest.flashSize = (uint32_t)flashSize;
  manifest.appPartitionMinSize = (uint32_t)appPartitionMinSize;
  manifest.fsPartitionSize = (uint32_t)fsPartitionSize;
  manifest.fsSchema = (uint32_t)fsSchema;
  manifest.forwardRecoveryVersion = root["forward_recovery"] == HDS_OTA_FORWARD_RECOVERY_VERSION
      ? HDS_OTA_FORWARD_RECOVERY_VERSION : 0;
  if (!pullOtaParseAsset(root["firmware"], manifest.firmware, true, assetUrlPrefix)) {
    return false;
  }
  if (!root["littlefs"].isNull() &&
      !pullOtaParseAsset(root["littlefs"], manifest.littlefs, false, assetUrlPrefix)) {
    return false;
  }
  return pullOtaManifestCompatible(manifest);
}

bool pullOtaSameRelease(const PullOtaManifest &left, const PullOtaManifest &right) {
  return left.model == right.model &&
         left.pcb == right.pcb &&
         left.version == right.version &&
         left.chip == right.chip &&
         left.environment == right.environment;
}

void pullOtaAddRelease(PullOtaReleaseList &list, const PullOtaManifest &candidate) {
  pullOtaCatalogAdd(
      list.releases,
      list.count,
      candidate,
      pullOtaSameRelease,
      [](const PullOtaManifest &left, const PullOtaManifest &right) {
        return pullOtaCompareVersions(left.version, right.version);
      });
}

bool pullOtaAddParsedRelease(JsonObject releaseObject, PullOtaReleaseList &list) {
  PullOtaManifest candidate;
  if (!pullOtaParseManifestObject(releaseObject, candidate)) {
    return false;
  }
  if (!pullOtaReleaseCanRunFromCurrent(candidate)) {
    return true;
  }
  pullOtaAddRelease(list, candidate);
  return true;
}

void pullOtaBuildSelectableReleases(
    const PullOtaReleaseList &catalog,
    PullOtaReleaseSelection &selection) {
  String currentVersion = pullOtaCurrentVersion();
  const bool currentIsPrerelease = pullOtaVersionIsRelease(currentVersion.c_str()) &&
                                   !pullOtaVersionIsStable(currentVersion.c_str());
  const bool currentIsCustom = pullOtaCurrentCombinationHash().length() > 0;
  for (uint8_t i = 0; i < catalog.count; i++) {
    if ((currentIsCustom || currentIsPrerelease) &&
        pullOtaCompareVersions(catalog.releases[i].version, "3.1.13") == 0) {
      continue;
    }
    int currentCompare = pullOtaCompareVersions(catalog.releases[i].version, currentVersion);
    if ((currentCompare != 0 || currentIsPrerelease || currentIsCustom || filesystemRecoveryActive.load()) &&
        selection.count < HDS_OTA_MAX_RELEASE_CHOICES) {
      selection.indices[selection.count++] = i;
    }
  }
}

bool pullOtaHasNewerRelease(
    const PullOtaReleaseList &catalog,
    const PullOtaReleaseSelection &selection) {
  String currentVersion = pullOtaCurrentVersion();
  for (uint8_t i = 0; i < selection.count; i++) {
    if (pullOtaCompareVersions(
            catalog.releases[selection.indices[i]].version,
            currentVersion) > 0) {
      return true;
    }
  }
  return false;
}

bool pullOtaFindCurrentRelease(
    const PullOtaReleaseList &catalog,
    PullOtaManifest &current) {
  String currentVersion;
  if (!pullOtaCurrentReleaseVersion(currentVersion)) {
    return false;
  }
  for (uint8_t i = 0; i < catalog.count; i++) {
    if (catalog.releases[i].version == currentVersion &&
        catalog.releases[i].littlefs.present &&
        catalog.releases[i].littlefs.required) {
      current = catalog.releases[i];
      return true;
    }
  }
  return false;
}

bool pullOtaSelectReleases(JsonArray releases, PullOtaReleaseList &list) {
  for (JsonVariant releaseVariant : releases) {
    JsonObject releaseObject = releaseVariant.as<JsonObject>();
    if (releaseObject.isNull()) {
      continue;
    }
    pullOtaAddParsedRelease(releaseObject, list);
  }
  return true;
}

bool pullOtaSelectReleases(JsonObject root, PullOtaReleaseList &list) {
  if (!root["releases"].isNull()) {
    JsonArray releases = root["releases"].as<JsonArray>();
    if (releases.isNull()) {
      return false;
    }
    return pullOtaSelectReleases(releases, list);
  }
  return pullOtaAddParsedRelease(root, list);
}

bool pullOtaSelectRelease(JsonArray releases, PullOtaManifest &manifest) {
  PullOtaReleaseList list;
  if (!pullOtaSelectReleases(releases, list) || list.count == 0) {
    return false;
  }
  manifest = list.releases[0];
  return true;
}

bool pullOtaSelectRelease(JsonObject root, PullOtaManifest &manifest) {
  PullOtaReleaseList list;
  if (!pullOtaSelectReleases(root, list) || list.count == 0) {
    return false;
  }
  manifest = list.releases[0];
  return true;
}

bool pullOtaParseManifest(const String &body, PullOtaReleaseList &list) {
  JsonDocument doc;
  DeserializationError error = deserializeJson(doc, body);
  if (error) {
    return false;
  }
  JsonObject root = doc.as<JsonObject>();
  if (root.isNull()) {
    return false;
  }
  return pullOtaSelectReleases(root, list);
}

bool pullOtaParseManifest(const String &body, PullOtaManifest &manifest) {
  PullOtaReleaseList list;
  if (!pullOtaParseManifest(body, list) || list.count == 0) {
    return false;
  }
  manifest = list.releases[0];
  return true;
}

bool pullOtaParseRollbackManifest(
    const String &body,
    const String &currentVersion,
    PullOtaManifest &manifest) {
  JsonDocument doc;
  if (deserializeJson(doc, body)) {
    return false;
  }
  JsonObject root = doc.as<JsonObject>();
  PullOtaManifest candidate;
  if (root.isNull() || !pullOtaParseManifestObject(root, candidate, HDS_OTA_ASSET_URL_PREFIX, false) ||
      candidate.version != currentVersion ||
      !candidate.littlefs.present || !candidate.littlefs.required) {
    return false;
  }
  manifest = candidate;
  return true;
}

#endif
