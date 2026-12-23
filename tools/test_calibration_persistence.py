from firmware_host import runCpp, section


def menu(start, end):
    return section("include/menu.h", start, end)


def testCalibrationInputs():
    runCpp(
        r"""
        #include <cassert>
        #include <cstdlib>
        #include <cstdio>
        #include <cstring>
        #include <string>
        #include "calibration_validation.h"
        struct String : std::string {
          using std::string::string;
          bool startsWith(const char *text) const { return find(text) == 0; }
          String substring(size_t pos) const { return String(c_str() + pos); }
        };
        const char *KEY_CAL1 = "cal1", *KEY_BAT_CAL = "bat_cal", *KEY_POUROVER = "pourover";
        float factor = 914.68f, battery = 1.06f, coffee = 16.0f;
        bool writable = true;
        int writes = 0, reads = 0, failRead = 0;
        struct {
          float &value(const char *key) {
            return key == KEY_CAL1 ? factor : key == KEY_BAT_CAL ? battery : coffee;
          }
          size_t putFloat(const char *key, float v) {
            ++writes;
            if (!writable) return 0;
            value(key) = v;
            return sizeof(v);
          }
          size_t getBytes(const char *key, void *data, size_t size) {
            if (++reads == failRead) return 0;
            memcpy(data, &value(key), size);
            return size;
          }
        } settingsPreferences;
        struct {
          template<class T> void print(T) {}
          template<class T> void println(T) {}
          void printf(const char *, ...) {}
        } Serial;
        struct {
          float factor = 914.68f;
          void setCalFactor(float v) { factor = v; }
        } scale;
        float f_calibration_value = factor, f_batteryCalibrationFactor = battery;
        float INPUTCOFFEEPOUROVER = coffee;
        bool b_calibrationInvalid = false;
        char c_calibrationStatus[48];
        #define F(value) value
        bool fuelGaugeLegacyHardware() { return true; }
        bool b_hasFuelGauge = true;
        const char *KEY_BAT_CAPACITY = "bat_capacity", *KEY_BAT_CAPACITY_SET = "bat_cap_set";
        int capacity = 700, storedCapacity = 700;
        struct { bool capacityPersistPending = true; } fuelGaugeRuntime;
        int fuelGaugeDesignCapacityMah() { return capacity; }
        bool fuelGaugeSetCapacity(uint16_t value) { capacity = value; return true; }
        bool storagePutInt(const char *, int value) { storedCapacity = value; return true; }
        bool storagePutBool(const char *, bool) { return true; }
        int adc = 2000, BATTERY_PIN = 6;
        int analogRead(int) { return adc; }
        const float adcResolution = 4000, referenceVoltage = 4, dividerRatio = 2;
        String actionMessage, actionMessage2;
        void menuActionMessageChanged() {}
        int t_actionMessageDelay = 0;
        void delay(int) {}
        """,
        section("include/storage.h", "inline float storageBatteryCalibrationDefault", "inline bool storagePutInt"),
        section("include/storage.h", "inline bool storageReadFloat", "inline int storageGetInt"),
        section("include/fuel_gauge.h", "inline bool fuelGaugeParseCapacity", "uint8_t fuelGaugeSoHPercent"),
        section("include/usbcomm.h", "static inline bool parseUsbSettingFloat", "static inline uint16_t encodeScaledUInt16"),
        menu("void calibrationSetStatus(", "void calibrationResetLastDiagnostics()"),
        menu("void calibrateVoltage() {", "void refreshMenuRows()"),
        "void bootCalibration() {",
        section("src/hds.ino", "const CalibrationRejectReason bootCalibrationReason", "#ifdef DEBUG"),
        "}",
        "void command(String inputString) {",
        section("include/usbcomm.h", 'if (inputString.startsWith("cp "))', 'if (inputString.startsWith("v"))'),
        section("include/usbcomm.h", 'if (fuelGaugeLegacyHardware() && inputString.startsWith("vf "))', "#endif"),
        section("include/usbcomm.h", 'if (inputString == "bc" ||', 'if (inputString.startsWith("sot "))'),
        "}",
        r"""
        int main() {
          failRead = 1;
          bootCalibration();
          assert(b_calibrationInvalid && !strcmp(c_calibrationStatus, "storage_failed"));
          assert(scale.factor == CALIBRATION_VALUE_DEFAULT && factor == 914.68f && !writes);
          bootCalibration();
          assert(!b_calibrationInvalid && scale.factor == factor && !writes);
          command(String("bc 900\0x", 8));
          assert(capacity == 700 && storedCapacity == 700 && fuelGaugeRuntime.capacityPersistPending);
          command("bc 900");
          assert(capacity == 900 && storedCapacity == 900 && !fuelGaugeRuntime.capacityPersistPending);
          for (auto text : {"cv 915junk", "cv 914.68.1", "cv 1e", "cv nan", "cv inf",
                            "cv 1e1000", "cv 0", "cv 0.1", "cv 1000001"}) {
            command(text);
            assert(factor == 914.68f && scale.factor == factor && f_calibration_value == factor);
          }
          command(String("cv 999\0x", 8));
          assert(factor == 914.68f);
          for (auto text : {"vf 4.2volts", "vf nan", "vf -4", "vf 0", "vf 8",
                            "cp 22g", "cp inf"}) command(text);
          adc = 0;
          command("vf 4.2");
          calibrateVoltage();
          assert(writes == 0 && battery == 1.06f && f_batteryCalibrationFactor == battery);
          assert(coffee == 16 && INPUTCOFFEEPOUROVER == coffee);
          adc = 2000;
          writable = false;
          command("vf 4.2");
          calibrateVoltage();
          command("cp 22");
          assert(f_batteryCalibrationFactor == battery && INPUTCOFFEEPOUROVER == coffee);
          writable = true;
          failRead = reads + 2;
          command("vf 4.2");
          assert(battery == 1.06f && f_batteryCalibrationFactor == battery);
          command("vf 4.0");
          assert(battery == 1 && f_batteryCalibrationFactor == battery);
          calibrateVoltage();
          assert(battery == 1.05f && f_batteryCalibrationFactor == battery);
          command("cp 22.25");
          assert(coffee == 22.25f && INPUTCOFFEEPOUROVER == coffee);
          command("cv  -9.15e2");
          assert(factor == -915 && scale.factor == factor && !b_calibrationInvalid);
          scale.factor = 0;
          bootCalibration();
          assert(scale.factor == -915 && !b_calibrationInvalid);
        }
        """,
    )


def testLegacyBatteryLimits():
    runCpp(
        """
        #include <cassert>
        #include <cmath>
        #define V7_2
        using std::isfinite;
        """,
        section("include/storage.h", "inline float storageBatteryCalibrationDefault", "inline bool storagePutFloat"),
        """
        int main() {
          assert(isValidBatteryCalibration(storageBatteryCalibrationDefault()));
          assert(isValidBatteryCalibration(1.4f) && isValidBatteryCalibration(1.8f));
          assert(!isValidBatteryCalibration(1.06f) && !isValidBatteryCalibration(1.81f));
          assert(!isValidBatteryCalibration(NAN) && !isValidBatteryCalibration(INFINITY));
        }
        """,
    )


def testPersistence():
    runCpp(
        """
        #include <cassert>
        #include "calibration_validation.h"
        const char *KEY_CAL1 = "cal1";
        #include <cstring>
        float stored = 980;
        int reads = 0, failRead = 0, bytes = sizeof(float);
        bool writable = false, rollback = true;
        struct Preferences {
          int getBytes(const char *, void *data, int size) {
            if (++reads == failRead) return 0;
            if (bytes > size) return 0;
            memcpy(data, &stored, bytes);
            return bytes;
          }
        } settingsPreferences;
        bool storagePutFloat(const char *, float value) {
          if (!writable || (!rollback && value == 980)) return false;
          stored = value;
          return true;
        }
        float f_calibration_value = 1000;
        struct Sensor {
          float factor = 1000;
          void setCalFactor(float f) { factor = f; }
        } scale;
        int accepted = 0;
        CalibrationRejectReason status;
        void calibrationSetStatus(CalibrationRejectReason reason) { status = reason; }
        void calibrationShowFailure(CalibrationRejectReason reason) { status = reason; }
        void calibrationFinish(bool) {}
        struct Log { void println(const char *) {} } Serial;
        void calibrationRecordDiagnostics(CalibrationRejectReason reason, ...) {
          if (reason == CAL_REJECT_NONE) ++accepted;
        }
        void calibrationPrintDiagnostics(CalibrationRejectReason, ...) {}
        """,
        section("include/storage.h", "inline bool storageReadFloat", "inline CalibrationRejectReason storageSaveBatteryCalibration"),
        menu("struct CalibrationRawCapture", "static bool b_calibrationSampleWindowActive"),
        menu("void calibrationFail(", "void calibration(int"),
        "void usbSave(float newCalibrationValue) {",
        section("include/usbcomm.h", "const CalibrationRejectReason result = storageSaveCalibration",
                "} else {"),
        "}",
        """
        int main() {
          float loaded = 0;
          for (bytes = 0; bytes <= 5; ++bytes) {
            if (bytes == 4) continue;
            assert(storageLoadCalibration(loaded) == CAL_REJECT_STORAGE);
            assert(loaded == CALIBRATION_VALUE_DEFAULT && stored == 980);
            assert(storageGetFloat(KEY_CAL1, 42) == 42);
          }
          bytes = sizeof(float);
          stored = -914.68f;
          assert(storageLoadCalibration(loaded) == CAL_REJECT_NONE && loaded == stored);
          stored = INFINITY;
          assert(storageLoadCalibration(loaded) == CAL_REJECT_FACTOR_NEAR_ZERO);
          assert(loaded == CALIBRATION_VALUE_DEFAULT && storageGetFloat(KEY_CAL1, 42) == 42);
          stored = 980;
          CalibrationRawCapture zero{}, load{};
          scale.setCalFactor(1100);
          assert(!calibrationSave(1000, 1100, zero, load, 50));
          assert(stored == 980 && scale.factor == 1000 && accepted == 0);
          writable = true;
          failRead = reads + 2;
          scale.setCalFactor(1100);
          assert(!calibrationSave(1000, 1100, zero, load, 50));
          assert(status == CAL_REJECT_STORAGE && scale.factor == 1000);
          assert(f_calibration_value == 1000 && stored == 980 && accepted == 0);
          failRead = reads + 1;
          usbSave(1200);
          assert(status == CAL_REJECT_STORAGE && stored == 980);
          failRead = reads + 2;
          rollback = false;
          usbSave(1200);
          assert(status == CAL_REJECT_STORAGE_UNCERTAIN && stored == 1200 && scale.factor == 1000);
          rollback = true;
          usbSave(1050);
          assert(status == CAL_REJECT_NONE && stored == 1050);
          assert(f_calibration_value == stored && scale.factor == stored);
          assert(calibrationSave(1050, -1100, zero, load, 50));
          assert(stored == -1100 && scale.factor == stored && accepted == 1);
        }
        """,
    )


if __name__ == "__main__":
    testCalibrationInputs()
    testLegacyBatteryLimits()
    testPersistence()
    print("calibration persistence checks passed")
