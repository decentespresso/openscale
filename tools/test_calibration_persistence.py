from firmware_host import runCpp, section


def menu(start, end):
    return section("include/menu.h", start, end)


def testPersistence():
    runCpp(
        """
        #include <cassert>
        #include "calibration_validation.h"
        const char *KEY_CAL1 = "cal1";
        #include <cstring>
        float stored = 980;
        int reads = 0, failRead = 0;
        bool writable = false, rollback = true;
        struct Preferences {
          int getBytes(const char *, void *data, int size) {
            if (++reads == failRead) return 0;
            memcpy(data, &stored, size);
            return size;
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
        section("include/storage.h", "inline bool storageReadCalibration", "inline int storageGetInt"),
        menu("struct CalibrationRawCapture", "static bool b_calibrationSampleWindowActive"),
        menu("void calibrationFail(", "void calibration(int"),
        "void usbSave(float newCalibrationValue) {",
        section("include/usbcomm.h", "const CalibrationRejectReason result = storageSaveCalibration",
                "} else {"),
        "}",
        """
        int main() {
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
    testPersistence()
    print("calibration persistence checks passed")
