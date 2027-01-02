#ifndef PULL_OTA_DOWNLOAD_H
#define PULL_OTA_DOWNLOAD_H

static const char HDS_OTA_CA_CERTS[] PROGMEM = R"PEM(
-----BEGIN CERTIFICATE-----
MIICOjCCAcGgAwIBAgIQQvLM2htpN0RfFf51KBC49DAKBggqhkjOPQQDAzBfMQswCQYDVQQGEwJH
QjEYMBYGA1UEChMPU2VjdGlnbyBMaW1pdGVkMTYwNAYDVQQDEy1TZWN0aWdvIFB1YmxpYyBTZXJ2
ZXIgQXV0aGVudGljYXRpb24gUm9vdCBFNDYwHhcNMjEwMzIyMDAwMDAwWhcNNDYwMzIxMjM1OTU5
WjBfMQswCQYDVQQGEwJHQjEYMBYGA1UEChMPU2VjdGlnbyBMaW1pdGVkMTYwNAYDVQQDEy1TZWN0
aWdvIFB1YmxpYyBTZXJ2ZXIgQXV0aGVudGljYXRpb24gUm9vdCBFNDYwdjAQBgcqhkjOPQIBBgUr
gQQAIgNiAAR2+pmpbiDt+dd34wc7qNs9Xzjoq1WmVk/WSOrsfy2qw7LFeeyZYX8QeccCWvkEN/U0
NSt3zn8gj1KjAIns1aeibVvjS5KToID1AZTc8GgHHs3u/iVStSBDHBv+6xnOQ6OjQjBAMB0GA1Ud
DgQWBBTRItpMWfFLXyY4qp3W7usNw/upYTAOBgNVHQ8BAf8EBAMCAYYwDwYDVR0TAQH/BAUwAwEB
/zAKBggqhkjOPQQDAwNnADBkAjAn7qRaqCG76UeXlImldCBteU/IvZNeWBj7LRoAasm4PdCkT0RH
lAFWovgzJQxC36oCMB3q4S6ILuH5px0CMk7yn2xVdOOurvulGu7t0vzCAxHrRVxgED1cf5kDW21U
SAGKcw==
-----END CERTIFICATE-----
-----BEGIN CERTIFICATE-----
MIIFazCCA1OgAwIBAgIRAIIQz7DSQONZRGPgu2OCiwAwDQYJKoZIhvcNAQELBQAwTzELMAkGA1UE
BhMCVVMxKTAnBgNVBAoTIEludGVybmV0IFNlY3VyaXR5IFJlc2VhcmNoIEdyb3VwMRUwEwYDVQQD
EwxJU1JHIFJvb3QgWDEwHhcNMTUwNjA0MTEwNDM4WhcNMzUwNjA0MTEwNDM4WjBPMQswCQYDVQQG
EwJVUzEpMCcGA1UEChMgSW50ZXJuZXQgU2VjdXJpdHkgUmVzZWFyY2ggR3JvdXAxFTATBgNVBAMT
DElTUkcgUm9vdCBYMTCCAiIwDQYJKoZIhvcNAQEBBQADggIPADCCAgoCggIBAK3oJHP0FDfzm54r
Vygch77ct984kIxuPOZXoHj3dcKi/vVqbvYATyjb3miGbESTtrFj/RQSa78f0uoxmyF+0TM8ukj1
3Xnfs7j/EvEhmkvBioZxaUpmZmyPfjxwv60pIgbz5MDmgK7iS4+3mX6UA5/TR5d8mUgjU+g4rk8K
b4Mu0UlXjIB0ttov0DiNewNwIRt18jA8+o+u3dpjq+sWT8KOEUt+zwvo/7V3LvSye0rgTBIlDHCN
Aymg4VMk7BPZ7hm/ELNKjD+Jo2FR3qyHB5T0Y3HsLuJvW5iB4YlcNHlsdu87kGJ55tukmi8mxdAQ
4Q7e2RCOFvu396j3x+UCB5iPNgiV5+I3lg02dZ77DnKxHZu8A/lJBdiB3QW0KtZB6awBdpUKD9jf
1b0SHzUvKBds0pjBqAlkd25HN7rOrFleaJ1/ctaJxQZBKT5ZPt0m9STJEadao0xAH0ahmbWnOlFu
hjuefXKnEgV4We0+UXgVCwOPjdAvBbI+e0ocS3MFEvzG6uBQE3xDk3SzynTnjh8BCNAw1FtxNrQH
usEwMFxIt4I7mKZ9YIqioymCzLq9gwQbooMDQaHWBfEbwrbwqHyGO0aoSCqI3Haadr8faqU9GY/r
OPNk3sgrDQoo//fb4hVC1CLQJ13hef4Y53CIrU7m2Ys6xt0nUW7/vGT1M0NPAgMBAAGjQjBAMA4G
A1UdDwEB/wQEAwIBBjAPBgNVHRMBAf8EBTADAQH/MB0GA1UdDgQWBBR5tFnme7bl5AFzgAiIyBpY
9umbbjANBgkqhkiG9w0BAQsFAAOCAgEAVR9YqbyyqFDQDLHYGmkgJykIrGF1XIpu+ILlaS/V9lZL
ubhzEFnTIZd+50xx+7LSYK05qAvqFyFWhfFQDlnrzuBZ6brJFe+GnY+EgPbk6ZGQ3BebYhtF8GaV
0nxvwuo77x/Py9auJ/GpsMiu/X1+mvoiBOv/2X/qkSsisRcOj/KKNFtY2PwByVS5uCbMiogziUwt
hDyC3+6WVwW6LLv3xLfHTjuCvjHIInNzktHCgKQ5ORAzI4JMPJ+GslWYHb4phowim57iaztXOoJw
TdwJx4nLCgdNbOhdjsnvzqvHu7UrTkXWStAmzOVyyghqpZXjFaH3pO3JLF+l+/+sKAIuvtd7u+Nx
e5AW0wdeRlN8NwdCjNPElpzVmbUq4JUagEiuTDkHzsxHpFKVK7q4+63SM1N95R1NbdWhscdCb+ZA
JzVcoyi3B43njTOQ5yOf+1CceWxG1bQVs5ZufpsMljq4Ui0/1lvh+wjChP4kqKOJ2qxq4RgqsahD
YVvTH9w7jXbyLeiNdd8XM2w9U/t7y0Ff/9yi0GE44Za4rF2LN9d11TPAmRGunUHBcnWEvgJBQl9n
JEiU0Zsnvgc/ubhPgXRR4Xq37Z0j4r7g1SgEEzwxA57demyPxgcYxn/eR44/KJ4EBs+lVDR3veyJ
m+kXQ99b21/+jh5Xos1AnX5iItreGCc=
-----END CERTIFICATE-----
-----BEGIN CERTIFICATE-----
MIICCTCCAY6gAwIBAgINAgPlwGjvYxqccpBQUjAKBggqhkjOPQQDAzBHMQswCQYD
VQQGEwJVUzEiMCAGA1UEChMZR29vZ2xlIFRydXN0IFNlcnZpY2VzIExMQzEUMBIG
A1UEAxMLR1RTIFJvb3QgUjQwHhcNMTYwNjIyMDAwMDAwWhcNMzYwNjIyMDAwMDAw
WjBHMQswCQYDVQQGEwJVUzEiMCAGA1UEChMZR29vZ2xlIFRydXN0IFNlcnZpY2Vz
IExMQzEUMBIGA1UEAxMLR1RTIFJvb3QgUjQwdjAQBgcqhkjOPQIBBgUrgQQAIgNi
AATzdHOnaItgrkO4NcWBMHtLSZ37wWHO5t5GvWvVYRg1rkDdc/eJkTBa6zzuhXyi
QHY7qca4R9gq55KRanPpsXI5nymfopjTX15YhmUPoYRlBtHci8nHc8iMai/lxKvR
HYqjQjBAMA4GA1UdDwEB/wQEAwIBhjAPBgNVHRMBAf8EBTADAQH/MB0GA1UdDgQW
BBSATNbrdP9JNqPV2Py1PsVq8JQdjDAKBggqhkjOPQQDAwNpADBmAjEA6ED/g94D
9J+uHXqnLrmvT/aDHQ4thQEd0dlq7A/Cr8deVl5c1RxYIigL9zC2L7F8AjEA8GE8
p/SgguMh1YQdc4acLa/KNJvxn7kjNuK8YAOdgLOaVsjh4rsUecrNIdSUtUlD
-----END CERTIFICATE-----
)PEM";

bool pullOtaClockIsReady() {
  return time(nullptr) > 1700000000;
}

void pullOtaStartClockSync() {
  configTime(0, 0, "pool.ntp.org", "time.nist.gov");
}

bool pullOtaClockReady() {
  if (pullOtaClockIsReady()) {
    return true;
  }
  pullOtaStartClockSync();
  unsigned long startedAt = millis();
  while (millis() - startedAt < HDS_OTA_CLOCK_TIMEOUT_MS) {
    if (pullOtaClockIsReady()) {
      return true;
    }
    delay(200);
  }
  return false;
}

bool pullOtaBeginHttp(HTTPClient &http, WiFiClientSecure &client, const String &url) {
  if (!url.startsWith("https://")) {
    return false;
  }
  client.setCACert(HDS_OTA_CA_CERTS);
  client.setTimeout(HDS_OTA_HTTP_TIMEOUT_MS / 1000);
  http.setTimeout(HDS_OTA_HTTP_TIMEOUT_MS);
  http.setFollowRedirects(HTTPC_STRICT_FOLLOW_REDIRECTS);
  return http.begin(client, url);
}

bool pullOtaReadHttpBody(HTTPClient &http, String &body, size_t maxBytes) {
  body = "";
  const int contentLength = http.getSize();
  if (contentLength == 0 || (contentLength > 0 && (size_t)contentLength > maxBytes)) return false;
  WiFiClient *stream = http.getStreamPtr();
  if (stream == nullptr || (contentLength > 0 && !body.reserve(contentLength))) return false;
  uint8_t buffer[256];
  size_t total = 0;
  unsigned long lastRead = millis();
  while (http.connected() || stream->available()) {
    int available = stream->available();
    if (available > 0) {
      size_t request = (size_t)available;
      if (request > sizeof(buffer)) request = sizeof(buffer);
      size_t count = stream->readBytes(buffer, request);
      if (count == 0 || count > request || count > maxBytes - total ||
          !body.concat((const char *)buffer, count)) {
        return false;
      }
      total += count;
      lastRead = millis();
      if (contentLength > 0 && total >= (size_t)contentLength) {
        break;
      }
    } else {
      if (millis() - lastRead > HDS_OTA_HTTP_TIMEOUT_MS) {
        return false;
      }
      delay(10);
    }
  }
  return total > 0 && (contentLength <= 0 || total == (size_t)contentLength);
}

bool pullOtaReadHttpBytes(
    HTTPClient &http,
    uint8_t *buffer,
    size_t maxBytes,
    size_t &length) {
  length = 0;
  const int contentLength = http.getSize();
  if (buffer == nullptr || contentLength == 0 || (contentLength > 0 && (size_t)contentLength > maxBytes)) {
    return false;
  }
  WiFiClient *stream = http.getStreamPtr();
  if (stream == nullptr) return false;
  unsigned long lastRead = millis();
  while (http.connected() || stream->available()) {
    int available = stream->available();
    if (available > 0) {
      size_t request = (size_t)available;
      if (request > maxBytes - length) {
        return false;
      }
      size_t count = stream->readBytes(buffer + length, request);
      if (count == 0 || count > request) {
        return false;
      }
      length += count;
      lastRead = millis();
      if (contentLength > 0 && length >= (size_t)contentLength) {
        break;
      }
    } else {
      if (millis() - lastRead > HDS_OTA_HTTP_TIMEOUT_MS) {
        return false;
      }
      delay(10);
    }
  }
  return length > 0 && (contentLength <= 0 || length == (size_t)contentLength);
}

bool pullOtaFetchManifest(const String &manifestUrl, String &body) {
  body = "";
  if (!pullOtaManifestUrlAllowed(manifestUrl)) {
    return false;
  }
  WiFiClientSecure client;
  HTTPClient http;
  if (!pullOtaBeginHttp(http, client, manifestUrl)) {
    return false;
  }
  int code = http.GET();
  if (code != HTTP_CODE_OK) {
    http.end();
    return false;
  }
  bool ok = pullOtaReadHttpBody(http, body, HDS_OTA_MANIFEST_MAX_BYTES);
  http.end();
  return ok;
}

String pullOtaManifestSignatureUrl(const String &manifestUrl) {
  String manifestName = "manifest.json";
  if (!pullOtaManifestUrlAllowed(manifestUrl) || !manifestUrl.endsWith(manifestName)) {
    return "";
  }
  return manifestUrl.substring(0, manifestUrl.length() - manifestName.length()) +
         "manifest.sig";
}

bool pullOtaFetchManifestSignature(
    const String &manifestUrl,
    uint8_t *signature,
    size_t &signatureLen) {
  String signatureUrl = pullOtaManifestSignatureUrl(manifestUrl);
  if (signatureUrl.length() == 0) {
    return false;
  }
  WiFiClientSecure client;
  HTTPClient http;
  if (!pullOtaBeginHttp(http, client, signatureUrl)) {
    return false;
  }
  int code = http.GET();
  if (code != HTTP_CODE_OK) {
    http.end();
    return false;
  }
  bool ok = pullOtaReadHttpBytes(
      http, signature, HDS_OTA_MANIFEST_SIGNATURE_MAX_BYTES, signatureLen);
  http.end();
  return ok;
}

bool pullOtaFetchSignedManifest(const String &manifestUrl, String &body) {
  if (!pullOtaFetchManifest(manifestUrl, body)) {
    return false;
  }
  uint8_t signature[HDS_OTA_MANIFEST_SIGNATURE_MAX_BYTES];
  size_t signatureLen = 0;
  if (!pullOtaFetchManifestSignature(manifestUrl, signature, signatureLen)) {
    return false;
  }
  return pullOtaVerifyManifestSignature(body, signature, signatureLen);
}

bool pullOtaFetchSignedManifest(String &body) {
  return pullOtaFetchSignedManifest(HDS_OTA_MANIFEST_URL, body);
}

const char *pullOtaFetchCatalog(PullOtaReleaseList &catalog) {
  JsonDocument doc;
  {
    String body;
    if (!pullOtaFetchSignedManifest(body)) return "Signature failed";
    if (deserializeJson(doc, body)) return "Manifest invalid";
  }
  JsonObject root = doc.as<JsonObject>();
  if (root.isNull() || !pullOtaSelectReleases(root, catalog)) {
    return "Manifest invalid";
  }
  return nullptr;
}

String pullOtaReleaseManifestUrl(const String &version, bool prefixedTag) {
  return String(HDS_OTA_ASSET_URL_PREFIX) + (prefixedTag ? "v" : "") +
         version + "/manifest.json";
}

bool pullOtaFetchCurrentReleaseManifest(PullOtaManifest &manifest) {
  String currentVersion;
  if (!pullOtaCurrentReleaseVersion(currentVersion)) {
    return false;
  }
  const bool prefixedTags[] = {true, false};
  for (bool prefixedTag : prefixedTags) {
    String body;
    if (pullOtaFetchSignedManifest(
            pullOtaReleaseManifestUrl(currentVersion, prefixedTag), body) &&
        pullOtaParseRollbackManifest(body, currentVersion, manifest)) {
      return true;
    }
  }
  return false;
}

bool pullOtaStreamAsset(
    const PullOtaAsset &asset,
    int command,
    const char *label,
    bool *filesystemWriteStarted = nullptr) {
  if (!otaRuntimeIsPaused()) {
    return pullOtaFail("OTA runtime pause failed", label);
  }
  WiFiClientSecure client;
  HTTPClient http;
  if (!pullOtaBeginHttp(http, client, asset.url)) {
    return pullOtaFail("Bad OTA URL", label);
  }
  int code = http.GET();
  if (code != HTTP_CODE_OK) {
    http.end();
    return pullOtaFail("Download failed", label);
  }
  const int contentLength = http.getSize();
  if (asset.size == 0 || (contentLength >= 0 && (size_t)contentLength != asset.size)) {
    http.end();
    return pullOtaFail("Size mismatch", label);
  }
  WiFiClient *stream = http.getStreamPtr();
  if (stream == nullptr) {
    http.end();
    return pullOtaFail("Download failed", label);
  }
  if (command == U_SPIFFS) {
    if (filesystemWriteStarted == nullptr || !pullOtaLittleFsPartitionSizeMatches(asset.size) ||
        !pullOtaMarkPendingLittleFsDirty()) {
      http.end();
      return pullOtaFail("FS state failed", label);
    }
    *filesystemWriteStarted = true;
    pullOtaPauseFilesystemServices();
  }
  if (!Update.begin(asset.size, command)) {
    http.end();
    return pullOtaFail("Update begin failed", label);
  }
  PullOtaHash hash;
  if (!pullOtaHashBegin(hash)) {
    Update.abort();
    http.end();
    return pullOtaFail("Hash init failed", label);
  }
  uint8_t buffer[HDS_OTA_BUFFER_BYTES];
  size_t written = 0;
  int lastPercent = -1;
  unsigned long lastRead = millis();
  bool ok = true;
  while ((http.connected() || stream->available()) && written < asset.size) {
    int available = stream->available();
    if (available > 0) {
      size_t request = (size_t)available;
      if (request > sizeof(buffer)) request = sizeof(buffer);
      size_t remaining = asset.size - written;
      if (request > remaining) request = remaining;
      size_t count = stream->readBytes(buffer, request);
      if (count == 0 || count > request || !pullOtaHashUpdate(hash, buffer, count) ||
          Update.write(buffer, count) != count) {
        ok = false;
        break;
      }
      written += count;
      uint8_t percent = asset.size == 0 ? 0 : (uint8_t)((written * 100U) / asset.size);
      if ((int)percent != lastPercent && (percent % 5 == 0 || percent == 100)) {
        lastPercent = percent;
        pullOtaDrawProgress(label, percent);
      }
      lastRead = millis();
    } else {
      if (millis() - lastRead > HDS_OTA_HTTP_TIMEOUT_MS) {
        ok = false;
        break;
      }
      delay(1);
    }
  }
  uint8_t digest[32];
  bool hashFinished = pullOtaHashFinish(hash, digest);
  ok = ok && written == asset.size && hashFinished &&
       sha256Matches(digest, asset.sha256);
  if (!ok) {
    Update.abort();
    http.end();
    return pullOtaFail("Hash mismatch", label);
  }
  if (!Update.end()) {
    http.end();
    return pullOtaFail("Update end failed", label);
  }
  http.end();
  return true;
}

#endif
