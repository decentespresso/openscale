#ifndef STORAGE_H
#define STORAGE_H

#include <Arduino.h>
#include <Preferences.h>
#include <nvs.h>
#include <math.h>
#include <memory>
#include <new>
#include <string.h>
#include "calibration_validation.h"
#include "config.h"

constexpr const char *STORAGE_NAMESPACE = "hds";
constexpr const char *KEY_STORAGE_SCHEMA = "schema";
constexpr uint16_t STORAGE_SCHEMA_VERSION = 1;
constexpr const char *KEY_CAL1 = "cal1";
constexpr const char *KEY_CONTAINER = "container";
constexpr const char *KEY_MODE = "mode";
constexpr const char *KEY_POUROVER = "pourover";
constexpr const char *KEY_ESPRESSO = "espresso";
constexpr const char *KEY_BEEP = "beep";
constexpr const char *KEY_WELCOME = "welcome";
constexpr const char *KEY_BAT_CAL = "bat_cal";
constexpr const char *KEY_HEARTBEAT = "heartbeat";
constexpr const char *KEY_SCREEN_FLIP = "screen_flip";
constexpr const char *KEY_TIME_ON_TOP = "time_on_top";
constexpr const char *KEY_APP_TEXT = "app_text";
constexpr const char *KEY_BTN_CONN = "btn_conn";
constexpr const char *KEY_WIFI_BOOT = "wifi_boot";
constexpr const char *KEY_AUTO_SLEEP = "auto_sleep";
constexpr const char *KEY_QUICK_BOOT = "quick_boot";
constexpr const char *KEY_DRIFT_MAX = "drift_max";
constexpr const char *KEY_BAT_PROTECT = "bat_protect";
constexpr const char *KEY_BAT_CAPACITY_SET = "bat_cap_set";
constexpr const char *KEY_BAT_CAPACITY = "bat_capacity";
constexpr const char *KEY_BAT_RESEAL = "bat_reseal";
constexpr const char *KEY_WOW_INTERVAL = "wow_interval";
#if HDS_ENABLE_ENERGY_MENU
constexpr const char *KEY_ENERGY_SCHEMA = "energy_schema";
constexpr uint16_t ENERGY_SCHEMA_VERSION = 10;
constexpr const char *KEY_ENERGY_SERIAL_QUIET = "e_serial_quiet";
constexpr const char *KEY_ENERGY_MOTION_POLL = "e_motion";
constexpr const char *KEY_ENERGY_ACC_RAIL_OFF = "e_acc_rail";
constexpr const char *KEY_ENERGY_POWER_CADENCE = "e_power_cad";
constexpr const char *KEY_ENERGY_OLED_STATIC = "e_oled_static";

constexpr const char *ENERGY_FEATURE_KEYS[] = {
  "e_oled_redraw", "e_oled_idle", "e_light_sleep", "e_light_plus", "e_usb_sleep"
};
static_assert(sizeof(ENERGY_FEATURE_KEYS) / sizeof(ENERGY_FEATURE_KEYS[0]) ==
              static_cast<size_t>(EnergyFeature::Count));
#endif
constexpr const char *KEY_TAP_TARE = "tap_tare";
constexpr const char *KEY_TAP_TIMER = "tap_timer";

constexpr size_t LEGACY_EEPROM_BYTES = 512;
constexpr size_t LEGACY_NVS_PARTITION_BYTES = 0x5000;
constexpr size_t LEGACY_CAL1_ADDRESS = 0;
constexpr size_t LEGACY_CONTAINER_ADDRESS = LEGACY_CAL1_ADDRESS + sizeof(float);
constexpr size_t LEGACY_MODE_ADDRESS = LEGACY_CONTAINER_ADDRESS + sizeof(float);
constexpr size_t LEGACY_POUROVER_ADDRESS = LEGACY_MODE_ADDRESS + sizeof(int);
constexpr size_t LEGACY_ESPRESSO_ADDRESS = LEGACY_POUROVER_ADDRESS + sizeof(float);
constexpr size_t LEGACY_BEEP_ADDRESS = LEGACY_ESPRESSO_ADDRESS + sizeof(float);
constexpr size_t LEGACY_WELCOME_ADDRESS = LEGACY_BEEP_ADDRESS + sizeof(int);
constexpr size_t LEGACY_WELCOME_BYTES = 128;
constexpr size_t LEGACY_BAT_CAL_ADDRESS = LEGACY_WELCOME_ADDRESS + LEGACY_WELCOME_BYTES;
constexpr size_t LEGACY_HEARTBEAT_ADDRESS = LEGACY_BAT_CAL_ADDRESS + sizeof(float);
constexpr size_t LEGACY_SCREEN_FLIP_ADDRESS = LEGACY_HEARTBEAT_ADDRESS + sizeof(bool);
constexpr size_t LEGACY_TIME_ON_TOP_ADDRESS = LEGACY_SCREEN_FLIP_ADDRESS + sizeof(bool);
constexpr size_t LEGACY_BTN_CONN_ADDRESS = LEGACY_TIME_ON_TOP_ADDRESS + sizeof(bool);
constexpr size_t LEGACY_WIFI_BOOT_ADDRESS = LEGACY_BTN_CONN_ADDRESS + sizeof(bool);
constexpr size_t LEGACY_AUTO_SLEEP_ADDRESS = LEGACY_WIFI_BOOT_ADDRESS + sizeof(bool);
constexpr size_t LEGACY_QUICK_BOOT_ADDRESS = LEGACY_AUTO_SLEEP_ADDRESS + sizeof(bool);
constexpr size_t LEGACY_DRIFT_MAX_ADDRESS = LEGACY_QUICK_BOOT_ADDRESS + sizeof(bool);

static_assert(sizeof(float) == 4);
static_assert(sizeof(int) == 4);
static_assert(sizeof(bool) == 1);

extern Preferences settingsPreferences;

inline float storageBatteryCalibrationDefault() {
#ifdef V7_2
  return 1.66f;
#else
  return 1.06f;
#endif
}

inline bool isValidBatteryCalibration(float factor) {
#ifdef V7_2
  return isfinite(factor) && factor >= 1.4f && factor <= 1.8f;
#else
  return isfinite(factor) && factor >= 0.9f && factor <= 1.3f;
#endif
}

inline bool storagePutFloat(const char *key, float value) {
  return settingsPreferences.putFloat(key, value) == sizeof(float);
}

inline bool storagePutInt(const char *key, int value) {
  return settingsPreferences.putInt(key, value) == sizeof(int);
}

inline bool storagePutBool(const char *key, bool value) {
  return settingsPreferences.putBool(key, value) == sizeof(bool);
}

inline bool storagePutString(const char *key, const String &value) {
  settingsPreferences.putString(key, value);
  return settingsPreferences.isKey(key) &&
         settingsPreferences.getString(key, "\x01") == value;
}

inline bool storageReadFloat(const char *key, float &value) {
  float stored;
  if (settingsPreferences.getBytes(key, &stored, sizeof(stored)) != sizeof(stored)) return false;
  value = stored;
  return true;
}

inline float storageGetFloat(const char *key, float defaultValue) {
  float value;
  return storageReadFloat(key, value) && isfinite(value) ? value : defaultValue;
}

inline CalibrationRejectReason storageLoadCalibration(float &factor) {
  factor = CALIBRATION_VALUE_DEFAULT;
  float stored;
  if (!storageReadFloat(KEY_CAL1, stored)) return CAL_REJECT_STORAGE;
  if (!isfinite(stored) || fabsf(stored) < CALIBRATION_VALUE_MIN_ABS) return CAL_REJECT_FACTOR_NEAR_ZERO;
  if (fabsf(stored) > CALIBRATION_VALUE_MAX_ABS) return CAL_REJECT_FACTOR_TOO_LARGE;
  if (!calibrationFactorSignAllowed(stored)) return CAL_REJECT_FACTOR_SIGN;
  factor = stored;
  return CAL_REJECT_NONE;
}

inline CalibrationRejectReason storageSaveVerifiedFloat(const char *key, float value) {
  float previous;
  if (!isfinite(value) || !storageReadFloat(key, previous)) {
    return CAL_REJECT_STORAGE;
  }
  if (previous == value) return CAL_REJECT_NONE;
  const bool written = storagePutFloat(key, value);
  float current;
  if (storageReadFloat(key, current)) {
    if (written && current == value) return CAL_REJECT_NONE;
    if (memcmp(&current, &previous, sizeof(previous)) == 0) return CAL_REJECT_STORAGE;
  }
  storagePutFloat(key, previous);
  return storageReadFloat(key, current) && memcmp(&current, &previous, sizeof(previous)) == 0
      ? CAL_REJECT_STORAGE : CAL_REJECT_STORAGE_UNCERTAIN;
}

inline CalibrationRejectReason storageSaveCalibration(float factor) {
  return isValidCalibrationValue(factor) ? storageSaveVerifiedFloat(KEY_CAL1, factor)
                                         : CAL_REJECT_STORAGE;
}

inline CalibrationRejectReason storageSaveBatteryCalibration(float reference, float measured,
                                                              float &activeFactor) {
  if (!isfinite(reference) || !isfinite(measured) || measured <= 0.0f) return CAL_REJECT_ADC_RANGE;
  const float factor = reference / measured;
  if (!isValidBatteryCalibration(factor)) return CAL_REJECT_ADC_RANGE;
  const CalibrationRejectReason result = storageSaveVerifiedFloat(KEY_BAT_CAL, factor);
  if (result == CAL_REJECT_NONE) activeFactor = factor;
  return result;
}

inline int storageGetInt(const char *key, int defaultValue) {
  return settingsPreferences.getInt(key, defaultValue);
}

inline bool storageGetBool(const char *key, bool defaultValue) {
  const uint8_t stored = settingsPreferences.getUChar(key, 2);
  return stored <= 1 ? stored == 1 : defaultValue;
}

inline uint8_t storageGetResealState() {
  nvs_handle_t handle;
  if (nvs_open(STORAGE_NAMESPACE, NVS_READONLY, &handle) != ESP_OK) return 2;
  uint8_t state = 2;
  const esp_err_t result = nvs_get_u8(handle, KEY_BAT_RESEAL, &state);
  nvs_close(handle);
  return result == ESP_ERR_NVS_NOT_FOUND ? 0 : (result == ESP_OK && state <= 1 ? state : 2);
}

inline bool storageLoadValidatedBool(const char *key, bool defaultValue, bool &value) {
  const uint8_t stored = settingsPreferences.getType(key) == PT_U8
                           ? settingsPreferences.getUChar(key, 2)
                           : 2;
  if (stored <= 1) {
    value = stored == 1;
    return true;
  }
  value = defaultValue;
  return storagePutBool(key, defaultValue);
}

#if HDS_ENABLE_ENERGY_MENU
inline bool storageRemoveIfPresent(const char *key) {
  return !settingsPreferences.isKey(key) || settingsPreferences.remove(key);
}

inline bool energyLoadSettings(EnergySettings &settings) {
  const bool schemaTyped = settingsPreferences.getType(KEY_ENERGY_SCHEMA) == PT_U16;
  const uint16_t storedSchema = schemaTyped
                                  ? settingsPreferences.getUShort(KEY_ENERGY_SCHEMA, 0)
                                  : 0;
  const bool schemaCurrent = storedSchema == ENERGY_SCHEMA_VERSION;
  const uint8_t lightSleepIndex = static_cast<uint8_t>(EnergyFeature::LightSleep);
  const uint8_t lightSleepPlusIndex = static_cast<uint8_t>(EnergyFeature::LightSleepPlus);
  const bool migrateAggressiveLightSleep =
    storedSchema >= 5 && storedSchema <= 9 &&
    !settingsPreferences.isKey(ENERGY_FEATURE_KEYS[lightSleepPlusIndex]) &&
    settingsPreferences.getType(ENERGY_FEATURE_KEYS[lightSleepIndex]) == PT_U8 &&
    settingsPreferences.getUChar(ENERGY_FEATURE_KEYS[lightSleepIndex], 0) == 1;
  bool loaded = true;
  settings.features = 0;
  for (uint8_t index = 0; index < static_cast<uint8_t>(EnergyFeature::Count); ++index) {
    const EnergyFeature feature = static_cast<EnergyFeature>(index);
    const bool defaultEnabled =
      feature == EnergyFeature::LightSleepPlus && migrateAggressiveLightSleep;
    bool enabled = false;
    loaded = storageLoadValidatedBool(
      ENERGY_FEATURE_KEYS[index], defaultEnabled, enabled) && loaded;
    settings.select(feature, enabled);
  }
  if (!settings.enabled(EnergyFeature::LightSleep) &&
      settings.enabled(EnergyFeature::LightSleepPlus)) {
    settings.select(EnergyFeature::LightSleepPlus, false);
    loaded = storagePutBool(ENERGY_FEATURE_KEYS[lightSleepPlusIndex], false) && loaded;
  }
  if (schemaCurrent) return loaded;
  loaded = storageRemoveIfPresent(KEY_ENERGY_SERIAL_QUIET) && loaded;
  loaded = storageRemoveIfPresent(KEY_ENERGY_MOTION_POLL) && loaded;
  loaded = storageRemoveIfPresent(KEY_ENERGY_ACC_RAIL_OFF) && loaded;
  loaded = storageRemoveIfPresent(KEY_ENERGY_POWER_CADENCE) && loaded;
  loaded = storageRemoveIfPresent(KEY_ENERGY_OLED_STATIC) && loaded;
  return loaded &&
         settingsPreferences.putUShort(KEY_ENERGY_SCHEMA, ENERGY_SCHEMA_VERSION) == sizeof(uint16_t);
}

inline bool energyStoreFeature(EnergyFeature feature, bool enabled) {
  const uint8_t index = static_cast<uint8_t>(feature);
  return index < static_cast<uint8_t>(EnergyFeature::Count) &&
         storagePutBool(ENERGY_FEATURE_KEYS[index], enabled);
}
#endif

inline String storageGetString(const char *key, const String &defaultValue) {
  return settingsPreferences.getString(key, defaultValue);
}

inline bool storageConfirmMissing(const char *key) {
  nvs_handle_t handle;
  if (nvs_open(STORAGE_NAMESPACE, NVS_READONLY, &handle) != ESP_OK) return false;
  const esp_err_t result = nvs_find_key(handle, key, nullptr);
  nvs_close(handle);
  return result == ESP_ERR_NVS_NOT_FOUND;
}

inline bool storageEnsureFloat(const char *key, float value) {
  return settingsPreferences.isKey(key) || (storageConfirmMissing(key) && storagePutFloat(key, value));
}

inline bool storageEnsureInt(const char *key, int value) {
  return settingsPreferences.isKey(key) || (storageConfirmMissing(key) && storagePutInt(key, value));
}

inline bool storageEnsureBool(const char *key, bool value) {
  return settingsPreferences.isKey(key) || (storageConfirmMissing(key) && storagePutBool(key, value));
}

inline bool storageEnsureString(const char *key, const String &value) {
  return settingsPreferences.isKey(key) || (storageConfirmMissing(key) && storagePutString(key, value));
}

inline bool storageHasAllSettings() {
  const char *keys[] = {
    KEY_CAL1, KEY_CONTAINER, KEY_MODE, KEY_POUROVER, KEY_ESPRESSO,
    KEY_BEEP, KEY_WELCOME, KEY_BAT_CAL, KEY_HEARTBEAT, KEY_SCREEN_FLIP,
    KEY_TIME_ON_TOP, KEY_BTN_CONN, KEY_WIFI_BOOT, KEY_AUTO_SLEEP,
    KEY_QUICK_BOOT, KEY_DRIFT_MAX, KEY_TAP_TARE, KEY_TAP_TIMER,
    KEY_WOW_INTERVAL, KEY_BAT_PROTECT, KEY_BAT_CAPACITY_SET, KEY_BAT_CAPACITY, KEY_APP_TEXT
  };
  for (const char *key : keys) {
    if (!settingsPreferences.isKey(key)) {
      return false;
    }
  }
  return true;
}

inline bool storageEnsureDefaults() {
  return storageEnsureFloat(KEY_CAL1, CALIBRATION_VALUE_DEFAULT) &&
         storageEnsureFloat(KEY_CONTAINER, 0.0f) &&
         storageEnsureInt(KEY_MODE, 0) &&
         storageEnsureFloat(KEY_POUROVER, 16.0f) &&
         storageEnsureFloat(KEY_ESPRESSO, 18.0f) &&
         storageEnsureInt(KEY_BEEP, 1) &&
         storageEnsureString(KEY_WELCOME, String(WELCOME1)) &&
         storageEnsureFloat(KEY_BAT_CAL, storageBatteryCalibrationDefault()) &&
         storageEnsureBool(KEY_HEARTBEAT, true) &&
         storageEnsureBool(KEY_SCREEN_FLIP, false) &&
         storageEnsureBool(KEY_TIME_ON_TOP, false) &&
         storageEnsureBool(KEY_APP_TEXT, false) &&
         storageEnsureBool(KEY_BTN_CONN, false) &&
         storageEnsureBool(KEY_WIFI_BOOT, false) &&
         storageEnsureBool(KEY_AUTO_SLEEP, true) &&
         storageEnsureBool(KEY_QUICK_BOOT, false) &&
         storageEnsureFloat(KEY_DRIFT_MAX, 0.05f) &&
         storageEnsureBool(KEY_BAT_PROTECT, false) &&
         storageEnsureBool(KEY_BAT_CAPACITY_SET, false) &&
         storageEnsureInt(KEY_BAT_CAPACITY, 0) &&
         storageEnsureBool(KEY_TAP_TARE, false) &&
         storageEnsureBool(KEY_TAP_TIMER, false) &&
         storageEnsureInt(KEY_WOW_INTERVAL, 0);
}

struct LegacySettings {
  std::unique_ptr<uint8_t[]> bytes;
  size_t size = 0;

  bool readBlob(nvs_handle_t handle) {
    size_t length = 0;
    const esp_err_t result = nvs_get_blob(handle, "eeprom", nullptr, &length);
    if (result == ESP_ERR_NVS_NOT_FOUND) return true;
    if (result != ESP_OK || length > LEGACY_NVS_PARTITION_BYTES) return false;
    if (length == 0) return true;
    bytes.reset(new (std::nothrow) uint8_t[length]);
    size_t received = length;
    if (!bytes || nvs_get_blob(handle, "eeprom", bytes.get(), &received) != ESP_OK ||
        received != length) return false;
    size = length < LEGACY_EEPROM_BYTES ? length : LEGACY_EEPROM_BYTES;
    return true;
  }

  bool load() {
    nvs_handle_t handle;
    const esp_err_t opened = nvs_open("eeprom", NVS_READONLY, &handle);
    if (opened == ESP_ERR_NVS_NOT_FOUND) return true;
    if (opened != ESP_OK) return false;
    const bool loaded = readBlob(handle);
    nvs_close(handle);
    return loaded;
  }

  template<typename T>
  T read(size_t address, T fallback) const {
    if (address > size || sizeof(T) > size - address) return fallback;
    T value;
    memcpy(&value, bytes.get() + address, sizeof(value));
    return value;
  }

  bool readBool(size_t address, bool fallback) const {
    const uint8_t value = read<uint8_t>(address, 0xff);
    return value <= 1 ? value == 1 : fallback;
  }
};

inline String storageLegacyWelcome(const LegacySettings &legacy) {
  constexpr char magic[] = {'H', 'D', 'S', 'W'};
  constexpr size_t magicBytes = sizeof(magic);
  constexpr size_t textBytes = LEGACY_WELCOME_BYTES - magicBytes;
  for (size_t index = 0; index < magicBytes; ++index) {
    if (legacy.read<uint8_t>(LEGACY_WELCOME_ADDRESS + index, 0xff) != (uint8_t)magic[index]) {
      return String(WELCOME1);
    }
  }
  char text[textBytes];
  size_t length = 0;
  for (; length < textBytes - 1; ++length) {
    uint8_t value = legacy.read<uint8_t>(LEGACY_WELCOME_ADDRESS + magicBytes + length, 0xff);
    if (value == 0) {
      break;
    }
    if (value < 0x20 || value > 0x7e) {
      return String(WELCOME1);
    }
    text[length] = (char)value;
  }
  text[length] = 0;
  String welcome(text);
  welcome.trim();
  return welcome.length() > 0 ? welcome : String(WELCOME1);
}

inline bool storageMigrateLegacyEeprom() {
  LegacySettings legacy;
  if (!legacy.load()) return false;
  if (legacy.size == 0) return storageEnsureDefaults();

  float calibration = legacy.read(LEGACY_CAL1_ADDRESS, CALIBRATION_VALUE_DEFAULT);
  float container = legacy.read(LEGACY_CONTAINER_ADDRESS, 0.0f);
  int mode = legacy.read(LEGACY_MODE_ADDRESS, 0);
  float pourover = legacy.read(LEGACY_POUROVER_ADDRESS, 16.0f);
  float espresso = legacy.read(LEGACY_ESPRESSO_ADDRESS, 18.0f);
  int beep = legacy.read(LEGACY_BEEP_ADDRESS, 1);
  float batteryCalibration = legacy.read(LEGACY_BAT_CAL_ADDRESS, storageBatteryCalibrationDefault());
  float driftMax = legacy.read(LEGACY_DRIFT_MAX_ADDRESS, 0.05f);

  if (!isValidCalibrationValue(calibration)) calibration = CALIBRATION_VALUE_DEFAULT;
  if (!isfinite(container)) container = 0.0f;
  if (mode < 0 || mode > 1) mode = 0;
  if (!isfinite(pourover)) pourover = 16.0f;
  if (!isfinite(espresso)) espresso = 18.0f;
  if (beep < 0 || beep > 1) beep = 1;
  if (!isValidBatteryCalibration(batteryCalibration)) batteryCalibration = storageBatteryCalibrationDefault();
  if (!isfinite(driftMax)) driftMax = 0.05f;

  return storageEnsureFloat(KEY_CAL1, calibration) &&
         storageEnsureFloat(KEY_CONTAINER, container) &&
         storageEnsureInt(KEY_MODE, mode) &&
         storageEnsureFloat(KEY_POUROVER, pourover) &&
         storageEnsureFloat(KEY_ESPRESSO, espresso) &&
         storageEnsureInt(KEY_BEEP, beep) &&
         storageEnsureString(KEY_WELCOME, storageLegacyWelcome(legacy)) &&
         storageEnsureFloat(KEY_BAT_CAL, batteryCalibration) &&
         storageEnsureBool(KEY_HEARTBEAT, legacy.readBool(LEGACY_HEARTBEAT_ADDRESS, true)) &&
         storageEnsureBool(KEY_SCREEN_FLIP, legacy.readBool(LEGACY_SCREEN_FLIP_ADDRESS, false)) &&
         storageEnsureBool(KEY_TIME_ON_TOP, legacy.readBool(LEGACY_TIME_ON_TOP_ADDRESS, false)) &&
         storageEnsureBool(KEY_APP_TEXT, false) &&
         storageEnsureBool(KEY_BTN_CONN, legacy.readBool(LEGACY_BTN_CONN_ADDRESS, false)) &&
         storageEnsureBool(KEY_WIFI_BOOT, legacy.readBool(LEGACY_WIFI_BOOT_ADDRESS, false)) &&
         storageEnsureBool(KEY_AUTO_SLEEP, legacy.readBool(LEGACY_AUTO_SLEEP_ADDRESS, true)) &&
         storageEnsureBool(KEY_QUICK_BOOT, legacy.readBool(LEGACY_QUICK_BOOT_ADDRESS, false)) &&
         storageEnsureFloat(KEY_DRIFT_MAX, driftMax) &&
         storageEnsureBool(KEY_BAT_PROTECT, false) &&
         storageEnsureBool(KEY_BAT_CAPACITY_SET, false) &&
         storageEnsureInt(KEY_BAT_CAPACITY, 0) &&
         storageEnsureBool(KEY_TAP_TARE, false) &&
         storageEnsureBool(KEY_TAP_TIMER, false) &&
         storageEnsureInt(KEY_WOW_INTERVAL, 0);
}

inline bool storageReadSchema(uint16_t &schema) {
  nvs_handle_t handle;
  if (nvs_open(STORAGE_NAMESPACE, NVS_READONLY, &handle) != ESP_OK) return false;
  const esp_err_t result = nvs_get_u16(handle, KEY_STORAGE_SCHEMA, &schema);
  nvs_close(handle);
  if (result == ESP_ERR_NVS_NOT_FOUND) schema = 0;
  return result == ESP_OK || result == ESP_ERR_NVS_NOT_FOUND;
}

inline bool storageInit(bool *opened = nullptr) {
  const bool namespaceOpened = settingsPreferences.begin(STORAGE_NAMESPACE, false);
  if (opened) *opened = namespaceOpened;
  if (!namespaceOpened) {
    return false;
  }
  uint16_t schema;
  if (!storageReadSchema(schema)) return false;
  if (schema >= STORAGE_SCHEMA_VERSION) {
    return storageEnsureDefaults();
  }
  if (!storageHasAllSettings() && !storageMigrateLegacyEeprom()) {
    return false;
  }
  if (!storageHasAllSettings()) {
    return false;
  }
  return settingsPreferences.putUShort(KEY_STORAGE_SCHEMA, STORAGE_SCHEMA_VERSION) == sizeof(uint16_t);
}

inline bool storagePutWelcome(const String &value) {
  String welcome = value;
  welcome.trim();
  if (welcome.length() > LEGACY_WELCOME_BYTES - 5) {
    welcome.remove(LEGACY_WELCOME_BYTES - 5);
  }
  if (welcome.length() == 0) {
    welcome = String(WELCOME1);
  }
  return storagePutString(KEY_WELCOME, welcome);
}

#endif
