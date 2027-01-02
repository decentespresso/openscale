#ifndef PULL_OTA_INTEGRITY_H
#define PULL_OTA_INTEGRITY_H

struct PullOtaHash {
  mbedtls_md_context_t context;
  const mbedtls_md_info_t *info = nullptr;
  bool active = false;
};

bool pullOtaHashBegin(PullOtaHash &hash) {
  mbedtls_md_init(&hash.context);
  hash.info = mbedtls_md_info_from_type(MBEDTLS_MD_SHA256);
  if (hash.info == nullptr) {
    return false;
  }
  if (mbedtls_md_setup(&hash.context, hash.info, 0) != 0) {
    mbedtls_md_free(&hash.context);
    return false;
  }
  if (mbedtls_md_starts(&hash.context) != 0) {
    mbedtls_md_free(&hash.context);
    return false;
  }
  hash.active = true;
  return true;
}

bool pullOtaHashUpdate(PullOtaHash &hash, const uint8_t *data, size_t len) {
  return hash.active && mbedtls_md_update(&hash.context, data, len) == 0;
}

bool pullOtaHashFinish(PullOtaHash &hash, uint8_t digest[32]) {
  if (!hash.active) {
    return false;
  }
  bool ok = mbedtls_md_finish(&hash.context, digest) == 0;
  mbedtls_md_free(&hash.context);
  hash.active = false;
  return ok;
}

String pullOtaHexDigest(const uint8_t digest[32]) {
  char text[65];
  for (uint8_t i = 0; i < 32; i++) {
    snprintf(text + i * 2, 3, "%02x", digest[i]);
  }
  text[64] = '\0';
  return String(text);
}

bool sha256Matches(const uint8_t digest[32], const String &expected) {
  return pullOtaHexDigest(digest) == expected;
}

bool pullOtaPublicKeysConfigured() {
  return strlen(HDS_OTA_MANIFEST_PUBLIC_KEY_1_PEM) > 0 &&
         strlen(HDS_OTA_MANIFEST_PUBLIC_KEY_2_PEM) > 0 &&
         strlen(HDS_OTA_MANIFEST_PUBLIC_KEY_3_PEM) > 0;
}

bool pullOtaSha256String(const String &body, uint8_t digest[32]) {
  PullOtaHash hash;
  if (!pullOtaHashBegin(hash)) {
    return false;
  }
  bool ok = pullOtaHashUpdate(hash, (const uint8_t *)body.c_str(), body.length());
  return pullOtaHashFinish(hash, digest) && ok;
}

bool pullOtaVerifyManifestSignatureWithKeys(
    const String &body,
    const uint8_t *signature,
    size_t signatureLen,
    const char *const *publicKeys,
    size_t publicKeyCount) {
  if (signature == nullptr || signatureLen == 0 || publicKeys == nullptr || publicKeyCount == 0) {
    return false;
  }
  uint8_t digest[32];
  if (!pullOtaSha256String(body, digest)) {
    return false;
  }
  for (size_t keyIndex = 0; keyIndex < publicKeyCount; keyIndex++) {
    const char *key = publicKeys[keyIndex];
    if (key == nullptr || key[0] == '\0') continue;
    mbedtls_pk_context publicKey;
    mbedtls_pk_init(&publicKey);
    int parsed = mbedtls_pk_parse_public_key(
        &publicKey, (const unsigned char *)key, strlen(key) + 1);
    int verified = parsed == 0
                       ? mbedtls_pk_verify(
                             &publicKey, MBEDTLS_MD_SHA256, digest, sizeof(digest),
                             signature, signatureLen)
                       : -1;
    mbedtls_pk_free(&publicKey);
    if (verified == 0) {
      return true;
    }
  }
  return false;
}

bool pullOtaVerifyManifestSignature(
    const String &body,
    const uint8_t *signature,
    size_t signatureLen) {
  if (!pullOtaPublicKeysConfigured()) return false;
  const char *const publicKeys[] = {
      HDS_OTA_MANIFEST_PUBLIC_KEY_1_PEM,
      HDS_OTA_MANIFEST_PUBLIC_KEY_2_PEM,
      HDS_OTA_MANIFEST_PUBLIC_KEY_3_PEM,
  };
  return pullOtaVerifyManifestSignatureWithKeys(
      body, signature, signatureLen, publicKeys, sizeof(publicKeys) / sizeof(publicKeys[0]));
}

bool pullOtaPartitionShaMatches(const PullOtaAsset &asset, const esp_partition_t *partition) {
  if (partition == nullptr || asset.size > partition->size) {
    return false;
  }
  PullOtaHash hash;
  if (!pullOtaHashBegin(hash)) {
    return false;
  }
  uint8_t buffer[HDS_OTA_BUFFER_BYTES];
  size_t checked = 0;
  bool ok = true;
  while (checked < asset.size) {
    size_t count = asset.size - checked;
    if (count > sizeof(buffer)) {
      count = sizeof(buffer);
    }
    if (esp_partition_read(partition, checked, buffer, count) != ESP_OK ||
        !pullOtaHashUpdate(hash, buffer, count)) {
      ok = false;
      break;
    }
    checked += count;
  }
  uint8_t digest[32];
  bool hashFinished = pullOtaHashFinish(hash, digest);
  return ok && hashFinished && checked == asset.size &&
         sha256Matches(digest, asset.sha256);
}

bool pullOtaPartitionShaMatches(const PullOtaAsset &asset) {
  return pullOtaPartitionShaMatches(asset, esp_partition_find_first(
      ESP_PARTITION_TYPE_DATA, ESP_PARTITION_SUBTYPE_DATA_SPIFFS,
      HDS_OTA_FS_PARTITION_LABEL));
}

bool pullOtaLittleFsPartitionSizeMatches(uint32_t expectedSize) {
  const esp_partition_t *partition = esp_partition_find_first(
      ESP_PARTITION_TYPE_DATA, ESP_PARTITION_SUBTYPE_DATA_SPIFFS,
      HDS_OTA_FS_PARTITION_LABEL);
  return partition != nullptr && partition->size == expectedSize;
}


#endif
