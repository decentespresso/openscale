#ifndef HDS_DRS_STORAGE_H
#define HDS_DRS_STORAGE_H

#include "config.h"

#if HDS_ENABLE_HDS_DRS
#include <Preferences.h>
#include "parameter.h"

constexpr const char *drsStorageNamespace = "hds-drs";
constexpr const char *drsPourDoseKey = "pour_dose";
constexpr const char *drsEspressoDoseKey = "esp_dose";
constexpr const char *drsEspressoTargetRatioKey = "esp_ratio";
constexpr const char *drsModeKey = "mode";
constexpr const char *drsBleKey = "ble_api";
constexpr uint8_t drsTargetRatioMin = 10;
constexpr uint8_t drsTargetRatioMax = 40;
constexpr uint8_t drsTargetOffFlag = 0x80;

inline bool hdsDrsDoseValid(float dose) {
  return dose >= 1.0f && dose <= 100.0f;
}

inline bool hdsDrsTargetRatioValid(uint8_t ratio) {
  return ratio >= drsTargetRatioMin && ratio <= drsTargetRatioMax;
}

inline void hdsDrsLoadSettings() {
  Preferences preferences;
  if (!preferences.begin(drsStorageNamespace, true)) return;
  const auto mode = preferences.getUChar(drsModeKey, 0);
  drsApiBle = preferences.getBool(drsBleKey, false);
  const float pour = preferences.getFloat(drsPourDoseKey, drsPourDose);
  const float espresso = preferences.getFloat(drsEspressoDoseKey, drsEspressoDose);
  const auto target = preferences.getUChar(drsEspressoTargetRatioKey, 0);
  const uint8_t targetRatio = target & ~drsTargetOffFlag;
  const bool targetValid = hdsDrsTargetRatioValid(targetRatio);
  drsBrewMode = mode == 1 ? 1 : 0;
  if (hdsDrsDoseValid(pour)) drsPourDose = pour;
  if (hdsDrsDoseValid(espresso)) drsEspressoDose = espresso;
  drsEspressoTargetRatio = targetValid ? targetRatio : drsTargetRatioDefault;
  drsEspressoTargetEnabled = targetValid && (target & drsTargetOffFlag) == 0;
}

inline bool hdsDrsStoreApi(bool ble) {
  Preferences preferences;
  return preferences.begin(drsStorageNamespace, false) &&
    preferences.putBool(drsBleKey, ble) == sizeof(bool);
}

inline bool hdsDrsStoreMode(int mode) {
  Preferences preferences;
  return preferences.begin(drsStorageNamespace, false) &&
    preferences.putUChar(drsModeKey, mode == 1 ? 1 : 0) == sizeof(uint8_t);
}

inline bool hdsDrsStoreDose(int mode, float dose) {
  if (!hdsDrsDoseValid(dose)) return false;
  Preferences preferences;
  return preferences.begin(drsStorageNamespace, false) &&
    preferences.putFloat(mode ? drsEspressoDoseKey : drsPourDoseKey, dose) == sizeof(float);
}

inline bool hdsDrsStoreEspressoTarget(uint8_t ratio, bool enabled) {
  if (!hdsDrsTargetRatioValid(ratio)) return false;
  const uint8_t setting = enabled ? ratio : ratio | drsTargetOffFlag;
  Preferences preferences;
  return preferences.begin(drsStorageNamespace, false) &&
    preferences.putUChar(drsEspressoTargetRatioKey, setting) == sizeof(uint8_t);
}

#endif
#endif
