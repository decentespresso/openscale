#ifndef FILESYSTEM_RECOVERY_H
#define FILESYSTEM_RECOVERY_H

#include "parameter.h"
#include <Preferences.h>
#include <nvs.h>

bool filesystemReadFlag(const char *name, const char *key, bool &value) {
  value = false;
  nvs_handle_t handle;
  const esp_err_t opened = nvs_open(name, NVS_READONLY, &handle);
  if (opened == ESP_ERR_NVS_NOT_FOUND) return true;
  if (opened != ESP_OK) return false;
  uint8_t raw = 0;
  const esp_err_t result = nvs_get_u8(handle, key, &raw);
  nvs_close(handle);
  if (result == ESP_ERR_NVS_NOT_FOUND) return true;
  if (result != ESP_OK || raw > 1) return false;
  value = raw != 0;
  return true;
}

bool filesystemRecoveryStore(bool active) {
  Preferences preferences;
  if (!preferences.begin("ota_recovery", false)) return false;
  const bool stored = preferences.putBool("active", active) > 0;
  preferences.end();
  if (stored) filesystemRecoveryActive.store(active);
  return stored;
}

void filesystemRecoveryLoad() {
  bool active;
  filesystemRecoveryActive.store(!filesystemReadFlag("ota_recovery", "active", active) || active);
}

#endif
