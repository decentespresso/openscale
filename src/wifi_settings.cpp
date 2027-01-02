#include "hds_features.h"
#if HDS_FEATURE_WIFI
#include <Preferences.h>
#include <nvs.h>
#include "wifi_setup.h"
#include "wifi_settings.h"

static bool wifiCredentialKeyMissing(const char *key) {
  nvs_handle_t handle;
  if (nvs_open(wifiPrefsKey, NVS_READONLY, &handle) != ESP_OK) return false;
  const esp_err_t result = nvs_find_key(handle, key, nullptr);
  nvs_close(handle);
  return result == ESP_ERR_NVS_NOT_FOUND;
}

static bool wifiCredentialRecordMatches(Preferences &preferences,
                                        const WifiCredentials &record) {
  WifiCredentials stored;
  return preferences.getBytesLength("credentials") == sizeof(stored) &&
         preferences.getBytes("credentials", &stored, sizeof(stored)) == sizeof(stored) &&
         memcmp(&record, &stored, sizeof(record)) == 0;
}

static bool wifiWriteCredentialRecord(Preferences &preferences,
                                      const WifiCredentials &record) {
  return preferences.putBytes("credentials", &record, sizeof(record)) == sizeof(record) &&
         wifiCredentialRecordMatches(preferences, record);
}

static bool wifiLegacyCredentialsMatch(Preferences &preferences,
                                      const WifiCredentials &record) {
  if (record.ssid[0] == 0) {
    return wifiCredentialKeyMissing(wifiSSIDKey) && wifiCredentialKeyMissing(wifiPassKey);
  }
  WifiCredentials stored;
  const size_t ssidSize = strlen(record.ssid) + 1;
  const size_t passSize = strlen(record.pass) + 1;
  return preferences.getString(wifiSSIDKey, stored.ssid, sizeof(stored.ssid)) == ssidSize &&
         memcmp(record.ssid, stored.ssid, ssidSize) == 0 &&
         preferences.getString(wifiPassKey, stored.pass, sizeof(stored.pass)) == passSize &&
         memcmp(record.pass, stored.pass, passSize) == 0;
}

static bool wifiWriteLegacyCredentials(Preferences &preferences,
                                      const WifiCredentials &record) {
  if (wifiLegacyCredentialsMatch(preferences, record)) return true;
  if (record.ssid[0] == 0) {
    const bool ssidRemoved = wifiCredentialKeyMissing(wifiSSIDKey) || preferences.remove(wifiSSIDKey);
    const bool passRemoved = wifiCredentialKeyMissing(wifiPassKey) || preferences.remove(wifiPassKey);
    return ssidRemoved && passRemoved && wifiLegacyCredentialsMatch(preferences, record);
  }
  preferences.putString(wifiSSIDKey, record.ssid);
  preferences.putString(wifiPassKey, record.pass);
  return wifiLegacyCredentialsMatch(preferences, record);
}

static bool wifiReadLegacyCredentials(Preferences &preferences, WifiCredentials &record) {
  const bool ssidRead = preferences.getString(wifiSSIDKey, record.ssid, sizeof(record.ssid)) != 0 ||
                        wifiCredentialKeyMissing(wifiSSIDKey);
  const bool passRead = preferences.getString(wifiPassKey, record.pass, sizeof(record.pass)) != 0 ||
                        wifiCredentialKeyMissing(wifiPassKey);
  return ssidRead && passRead && wifiCredentialRecordValid(record);
}

void WiFiParams::init() {
  wifiInitLocks();
  xSemaphoreTake(wifiSettingsMutex, portMAX_DELAY);
  if (!credentialsReady) {
    Preferences preferences;
    if (preferences.begin(wifiPrefsKey, false)) {
      WifiCredentials record;
      if (preferences.getBytesLength("credentials") == sizeof(record) &&
          preferences.getBytes("credentials", &record, sizeof(record)) == sizeof(record) &&
          wifiCredentialRecordValid(record)) {
        credentials = record;
        credentialsReady = true;
        if (!wifiWriteLegacyCredentials(preferences, record)) {
          Serial.println("[prefs] WiFi legacy credential repair failed");
        }
      } else if (wifiCredentialKeyMissing("credentials")) {
        WifiCredentials legacy;
        credentialsReady = wifiReadLegacyCredentials(preferences, legacy);
        if (credentialsReady) credentials = legacy;
        else Serial.println("[prefs] WiFi legacy credential read failed");
      } else {
        Serial.println("[prefs] WiFi credential record invalid or unreadable");
      }
      if (!initialized) {
        char storedName[MDNS_NAME_BUFFER_BYTES] = {};
        preferences.getString(wifiMdnsNameKey, storedName, sizeof(storedName));
        if (!mdnsNameNormalize(storedName, mdnsName, sizeof(mdnsName))) {
          mdnsNameCopyDefault(mdnsName, sizeof(mdnsName));
        }
        initialized = true;
      }
      preferences.end();
    }
  }
  xSemaphoreGive(wifiSettingsMutex);
}

WifiCredentials WiFiParams::readCredentials() const {
  xSemaphoreTake(wifiSettingsMutex, portMAX_DELAY);
  const WifiCredentials snapshot = credentials;
  xSemaphoreGive(wifiSettingsMutex);
  return snapshot;
}

bool WiFiParams::hasCredentials() const {
  xSemaphoreTake(wifiSettingsMutex, portMAX_DELAY);
  const bool saved = credentials.ssid[0] != 0;
  xSemaphoreGive(wifiSettingsMutex);
  return saved;
}

bool WiFiParams::saveCredentials(const WifiCredentials &record) {
  if (!wifiCredentialRecordValid(record)) return false;
  init();
  xSemaphoreTake(wifiSettingsMutex, portMAX_DELAY);
  if (!credentialsReady) {
    xSemaphoreGive(wifiSettingsMutex);
    return false;
  }
  Preferences preferences;
  bool saved = preferences.begin(wifiPrefsKey, false);
  if (saved) {
    const WifiCredentials &previous = credentials;
    saved = wifiCredentialRecordMatches(preferences, previous) ||
            wifiWriteCredentialRecord(preferences, previous);
    if (saved) {
      saved = wifiWriteLegacyCredentials(preferences, record) &&
              wifiWriteCredentialRecord(preferences, record);
      if (!saved) {
        const bool recordRestored = wifiCredentialRecordMatches(preferences, previous) ||
                                    wifiWriteCredentialRecord(preferences, previous);
        const bool legacyRestored = wifiWriteLegacyCredentials(preferences, previous);
        if (!recordRestored || !legacyRestored) {
          Serial.println("[prefs] WiFi credential restore failed");
        }
      }
    }
    preferences.end();
  }
  if (saved) {
    credentials = record;
  } else {
    Serial.println("[prefs] WiFi credential write failed");
  }
  xSemaphoreGive(wifiSettingsMutex);
  return saved;
}

bool WiFiParams::prepareLegacyDowngrade() {
  init();
  xSemaphoreTake(wifiSettingsMutex, portMAX_DELAY);
  if (!credentialsReady) {
    xSemaphoreGive(wifiSettingsMutex);
    return false;
  }
  const WifiCredentials &record = credentials;
  Preferences preferences;
  bool prepared = preferences.begin(wifiPrefsKey, false);
  if (prepared) {
    prepared = (wifiCredentialRecordMatches(preferences, record) ||
                wifiWriteCredentialRecord(preferences, record)) &&
               wifiWriteLegacyCredentials(preferences, record) &&
               preferences.remove("credentials") && wifiCredentialKeyMissing("credentials");
    preferences.end();
  }
  xSemaphoreGive(wifiSettingsMutex);
  return prepared;
}

bool WiFiParams::saveMdnsNameForRestart(const char *name, char *stored,
                                      size_t storedSize) {
  init();
  if (!mdnsNameNormalize(name, stored, storedSize)) return false;
  xSemaphoreTake(wifiSettingsMutex, portMAX_DELAY);
  Preferences preferences;
  bool saved = initialized && preferences.begin(wifiPrefsKey, false);
  if (saved) {
    preferences.putString(wifiMdnsNameKey, stored);
    saved = preferences.getString(wifiMdnsNameKey, "\x01") == stored;
    preferences.end();
  }
  xSemaphoreGive(wifiSettingsMutex);
  return saved;
}
#endif
