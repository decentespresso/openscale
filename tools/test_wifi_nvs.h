#pragma once

using nvs_handle_t = unsigned;
using esp_err_t = int;
constexpr int NVS_READONLY = 0, ESP_OK = 0, ESP_ERR_NVS_NOT_FOUND = 1;
String failedLookupKey;

esp_err_t nvs_open(const char *name, int mode, nvs_handle_t *handle) {
  assert(strcmp(name, "wifi") == 0 && mode == NVS_READONLY);
  *handle = 1;
  return ESP_OK;
}

esp_err_t nvs_find_key(nvs_handle_t handle, const char *key, void *) {
  assert(handle == 1);
  if (failedLookupKey == key) return -1;
  return strings.count(key) || blobs.count(key) ? ESP_OK : ESP_ERR_NVS_NOT_FOUND;
}

void nvs_close(nvs_handle_t handle) { assert(handle == 1); }
