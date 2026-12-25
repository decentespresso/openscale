from firmware_host import runCpp, section


def main():
    runCpp(
        r"""
        #include <cassert>
        #include <cstring>
        #include <map>
        #include <memory>
        #include <string>
        #include <variant>
        #include <vector>
        #include "calibration_validation.h"
        #define HDS_ENABLE_ENERGY_MENU 0
        const char *WELCOME1 = "Half Decent";
        struct String : std::string {
          using std::string::string;
          void trim() {
            erase(0, find_first_not_of(' '));
            erase(find_last_not_of(' ') + 1);
          }
        };
        using nvs_handle_t = int;
        using esp_err_t = int;
        constexpr int ESP_OK = 0, ESP_FAIL = -1, ESP_ERR_NVS_NOT_FOUND = 1;
        constexpr int NVS_READONLY = 0, HDS = 7, LEGACY = 8;
        """,
        section("include/storage.h", "constexpr const char *STORAGE_NAMESPACE", "extern Preferences"),
        r"""
        using Value = std::variant<float, int, uint8_t, uint16_t, String>;
        std::map<std::string, Value> saved;
        std::vector<uint8_t> legacy;
        int writes = 0, failWrite = 0, legacyOpens = 0, handles = 0;
        bool legacyError = false, schemaError = false, lookupError = false;
        struct {
          bool begin(const char *, bool) { return true; }
          bool isKey(const char *key) {
            return !(lookupError && key == KEY_CAL1) && saved.count(key);
          }
          template<class T> size_t put(const char *key, T value) {
            if (++writes == failWrite) return 0;
            assert(!saved.count(key));
            saved[key] = value;
            return sizeof(T);
          }
          size_t putFloat(const char *key, float v) { return put(key, v); }
          size_t putBool(const char *key, bool v) { return put(key, uint8_t(v)); }
          size_t putInt(const char *key, int v) { return put(key, v); }
          size_t putString(const char *key, const String &v) { return put(key, v); }
          size_t putUShort(const char *key, uint16_t v) {
            assert(key == KEY_STORAGE_SCHEMA && handles == 0);
            return put(key, v);
          }
          String getString(const char *key, const String &fallback) {
            return isKey(key) ? std::get<String>(saved.at(key)) : fallback;
          }
          uint8_t getUChar(const char *key, uint8_t fallback) {
            return isKey(key) ? std::get<uint8_t>(saved.at(key)) : fallback;
          }
        } settingsPreferences;
        int nvs_open(const char *name, int mode, int *out) {
          assert(mode == NVS_READONLY);
          if (!strcmp(name, "eeprom")) {
            ++legacyOpens;
            if (legacy.empty()) return ESP_ERR_NVS_NOT_FOUND;
            *out = LEGACY;
          } else {
            assert(!strcmp(name, STORAGE_NAMESPACE));
            *out = HDS;
          }
          ++handles;
          return ESP_OK;
        }
        void nvs_close(int) { assert(handles > 0); --handles; }
        int nvs_get_blob(int handle, const char *key, void *dest, size_t *size) {
          assert(handle == LEGACY && !strcmp(key, "eeprom"));
          if (!dest) {
            *size = legacy.size();
            return ESP_OK;
          }
          if (legacyError || *size < legacy.size()) return ESP_FAIL;
          *size = legacy.size();
          memcpy(dest, legacy.data(), *size);
          return ESP_OK;
        }
        int nvs_get_u16(int handle, const char *key, uint16_t *value) {
          assert(handle == HDS && key == KEY_STORAGE_SCHEMA);
          if (schemaError) return ESP_FAIL;
          if (!saved.count(key)) return ESP_ERR_NVS_NOT_FOUND;
          *value = std::get<uint16_t>(saved.at(key));
          return ESP_OK;
        }
        int nvs_find_key(int handle, const char *key, void *) {
          assert(handle == HDS);
          if (lookupError && key == KEY_CAL1) return ESP_FAIL;
          return saved.count(key) ? ESP_OK : ESP_ERR_NVS_NOT_FOUND;
        }
        """,
        section("include/storage.h", "inline float storageBatteryCalibrationDefault", "inline bool storageReadFloat"),
        section("include/storage.h", "inline bool storageGetBool", "inline uint8_t storageGetResealState"),
        section("include/storage.h", "inline bool storageConfirmMissing", "inline bool storagePutWelcome"),
        r"""
        int main() {
          assert(storageInit() && handles == 0 && legacyOpens == 1);
          assert(std::get<float>(saved.at(KEY_CAL1)) == CALIBRATION_VALUE_DEFAULT);
          const int requiredWrites = writes;
          assert(requiredWrites == 24);
          assert(storageInit() && writes == requiredWrites && legacyOpens == 1);
          saved[KEY_HEARTBEAT] = uint8_t(255);
          assert(storageGetBool(KEY_HEARTBEAT, true));
          saved[KEY_AUTO_SLEEP] = uint8_t(0);
          assert(!storageGetBool(KEY_AUTO_SLEEP, true));

          legacy.resize(512, 0xff);
          const float factor = -914.68f;
          memcpy(legacy.data(), &factor, sizeof(factor));
          memcpy(legacy.data() + 24, "HDSW Hello \0", 12);
          legacy[156] = 0;
          const auto original = legacy;
          for (int failure = 1; failure <= requiredWrites; ++failure) {
            saved.clear();
            writes = 0;
            failWrite = failure;
            assert(!storageInit() && !saved.count(KEY_STORAGE_SCHEMA) && handles == 0);
            failWrite = 0;
            assert(storageInit() && handles == 0 && legacy == original);
            assert(std::get<float>(saved.at(KEY_CAL1)) == factor);
            assert(std::get<String>(saved.at(KEY_WELCOME)) == "Hello");
            assert(!storageGetBool(KEY_HEARTBEAT, true));
            assert(std::get<uint16_t>(saved.at(KEY_STORAGE_SCHEMA)) == 1);
            assert(writes == requiredWrites + 1);
          }

          saved.clear();
          saved[KEY_CAL1] = 1024.5f;
          writes = 0;
          schemaError = true;
          assert(!storageInit() && writes == 0 && handles == 0);
          schemaError = false;
          legacyError = true;
          assert(!storageInit() && writes == 0 && handles == 0);
          legacyError = false;
          assert(storageInit() && std::get<float>(saved.at(KEY_CAL1)) == 1024.5f);
          lookupError = true;
          writes = 0;
          assert(!storageInit() && writes == 0 && handles == 0);
          lookupError = false;
          assert(storageInit() && writes == 0 && legacy == original);

          saved.clear();
          legacy.resize(6);
          assert(storageInit() && std::get<float>(saved.at(KEY_CAL1)) == factor);
          assert(std::get<float>(saved.at(KEY_CONTAINER)) == 0);
          assert(storageGetBool(KEY_HEARTBEAT, true));
          assert(legacy.size() == 6 && handles == 0);
          saved.clear();
          legacy.resize(1024, 0xab);
          assert(storageInit() && std::get<float>(saved.at(KEY_CAL1)) == factor);
          assert(legacy.size() == 1024 && legacy.back() == 0xab && handles == 0);
          saved.clear();
          legacy.resize(LEGACY_NVS_PARTITION_BYTES + 1);
          assert(!storageInit() && saved.empty() && handles == 0);
        }
        """,
    )
    print("Read-only legacy migration, interrupted writes and NVS recovery checks passed")


if __name__ == "__main__":
    main()
