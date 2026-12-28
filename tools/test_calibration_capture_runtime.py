from pathlib import Path
import subprocess
import tempfile

from firmware_host import section
from test_usb_text_actions_contract import block_after


def main():
    root = Path(__file__).resolve().parents[1]
    menu = (root / "include/menu.h").read_text(encoding="utf-8")
    harness = r'''
#include <cassert>
#include <cstddef>
#include <initializer_list>
#include <utility>
#include <vector>
#include "calibration_validation.h"
struct ADS1232DebugInfo {
  long smoothedValue = 0;
  long rawValue = 0;
  int samplesInUse = 16;
  unsigned long lastConversionTimestamp = 0;
  int readIndex = 0;
  uint8_t validSamples = 16;
  bool signalTimeout = false, dataOutOfRange = false;
};
struct CalibrationRawCapture { @STRUCT@ };
unsigned long now = 0;
bool b_ota = false;
float f_calibration_value = 1000.0f;
struct {
  std::vector<long> readings;
  std::size_t next = 0;
  unsigned long nextSampleAt = 0;
  ADS1232DebugInfo info;
  bool update() {
    if (now < nextSampleAt || next >= readings.size()) return false;
    info.smoothedValue = readings[next++];
    info.rawValue = info.smoothedValue;
    info.lastConversionTimestamp = now;
    info.readIndex = next % 16;
    nextSampleAt = now + 100;
    return true;
  }
  ADS1232DebugInfo getDebugInfo() { return info; }
  bool failTare = false;
  void tare() { info.signalTimeout = failTare; }
  bool getSignalTimeoutFlag() { return info.signalTimeout; }
} scale;
unsigned long millis() { return now; }
constexpr unsigned long DEFAULT_SIGNAL_TIMEOUT_MS = 300;
constexpr int LOW = 0, SCALE_DOUT = 11;
bool stuckLow = false;
int digitalRead(int) { return stuckLow ? LOW : 1; }
#include "scale_sample.h"
void delay(unsigned long duration) { now += duration; }
void yield() {}
void serviceFuelGauge() {}
void calibrationEnsureSampleWindow() {}
long calibrationRawSpread(long firstRaw, long secondRaw) { @SPREAD@ }
void calibrationStoreRawCapture(CalibrationRawCapture &capture,
                               const ADS1232DebugInfo &firstInfo,
                               const ADS1232DebugInfo &secondInfo,
                               long spread) { @STORE@ }
bool calibrationCaptureRaw(CalibrationRawCapture &capture,
                           CalibrationRejectReason unstableReason,
                           CalibrationRejectReason &failureReason) { @CAPTURE@ }
CalibrationRawCapture calibrationZeroCapture;
bool b_calibrationZeroCaptured = false;
CalibrationRejectReason rejected = CAL_REJECT_NONE;
void consumeScaleTareStatus() {}
void calibrationFail(CalibrationRejectReason reason, float previous, ...) {
  assert(previous == f_calibration_value);
  rejected = reason;
}
void acceptZero() {
  float previousCalibrationValue = f_calibration_value;
  @TARE@
}
template<typename T> int getMenuSize(T &menu) { @SIZE@ }
void selectMass(int i_cal_weight) {
  @WEIGHTS@
  @MASS@
  assert(known_mass > 0);
}
void resetScale(std::vector<long> readings) {
  now = 0;
  scale.readings = std::move(readings);
  scale.next = scale.nextSampleAt = 0;
  scale.info = {};
}
int main() {
  for (long direction : {-1, 1}) {
    const long baseline = 1000000;
    const long plateau = baseline + direction * 800;
    std::vector<long> readings = {baseline, baseline + direction * 400, plateau};
    readings.insert(readings.end(), 30, plateau);
    resetScale(std::move(readings));
    CalibrationRawCapture capture;
    CalibrationRejectReason reason = CAL_REJECT_UNSTABLE_LOAD;
    assert(calibrationCaptureRaw(capture, CAL_REJECT_UNSTABLE_LOAD, reason));
    assert(reason == CAL_REJECT_NONE && capture.raw == plateau);
    assert(now >= 300 + CALIBRATION_STABLE_HOLD_MS);
    assert(now < CALIBRATION_CAPTURE_TIMEOUT_MS);
  }
  std::vector<long> ramp;
  for (long index = 0; index < 100; ++index) ramp.push_back(1000000 + index * 400);
  resetScale(std::move(ramp));
  CalibrationRawCapture capture;
  CalibrationRejectReason reason = CAL_REJECT_NONE;
  assert(!calibrationCaptureRaw(capture, CAL_REJECT_UNSTABLE_LOAD, reason));
  assert(reason == CAL_REJECT_UNSTABLE_LOAD && now == CALIBRATION_CAPTURE_TIMEOUT_MS);

  for (auto unstable : {CAL_REJECT_UNSTABLE_ZERO, CAL_REJECT_UNSTABLE_LOAD}) {
    resetScale(std::vector<long>(30, 0));
    stuckLow = true;
    assert(!calibrationCaptureRaw(capture, unstable, reason));
    assert(reason == CAL_REJECT_ADC_RANGE && capture.dataOutOfRange);
    stuckLow = false;
    resetScale(std::vector<long>(30, 0));
    assert(calibrationCaptureRaw(capture, unstable, reason) && capture.raw == 0);
  }

  resetScale(std::vector<long>(30, 1000000));
  assert(calibrationCaptureRaw(capture, CAL_REJECT_UNSTABLE_ZERO, reason));
  assert(capture.raw == 1000000 && now >= 100 + CALIBRATION_STABLE_HOLD_MS);
  scale.failTare = true;
  acceptZero();
  assert(rejected == CAL_REJECT_ADC_TIMEOUT && !b_calibrationZeroCaptured);
  scale.failTare = false;
  rejected = CAL_REJECT_NONE;
  acceptZero();
  assert(b_calibrationZeroCaptured && rejected == CAL_REJECT_NONE);
  for (int index : {-1, 0, 1, 5, 6}) {
    rejected = CAL_REJECT_NONE;
    selectMass(index);
    assert(rejected == (index >= 1 && index <= 5 ? CAL_REJECT_NONE : CAL_REJECT_UNKNOWN_MASS));
  }
}
'''
    replacements = {
        "STRUCT": block_after(menu, "struct CalibrationRawCapture {"),
        "SPREAD": block_after(menu, "long calibrationRawSpread("),
        "STORE": block_after(menu, "void calibrationStoreRawCapture("),
        "CAPTURE": block_after(menu, "bool calibrationCaptureRaw("),
        "TARE": section("include/menu.h", "scale.tare();", "i_lastCalibrationZeroRaw ="),
        "WEIGHTS": section("include/menu.h", "const float weight_values[]", ";") + ";",
        "MASS": section("include/menu.h", "if (i_cal_weight <= 0", "char buffer[50]"),
        "SIZE": block_after(menu, "template<typename T> int getMenuSize("),
    }
    for marker, body in replacements.items():
        harness = harness.replace(f"@{marker}@", body)
    with tempfile.TemporaryDirectory() as directory:
        source = Path(directory) / "capture.cpp"
        binary = Path(directory) / "capture.exe"
        source.write_text(harness, encoding="utf-8")
        subprocess.run(["g++", "-std=c++17", "-I", str(root / "include"),
                        str(source), "-o", str(binary)], check=True)
        subprocess.run([str(binary)], check=True)
    print("Calibration settling recovery, stable hold, and continuous-ramp rejection passed")


if __name__ == "__main__":
    main()
