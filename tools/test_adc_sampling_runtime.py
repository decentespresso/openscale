from firmware_host import runCpp, section


HARNESS = r"""
#include <algorithm>
#include <cassert>
#include <climits>
#include <cstdint>
#include <cmath>
#include <cstring>
#include <initializer_list>
using byte = uint8_t;
constexpr byte g_resetReasonCode = 1;
constexpr int ADC_ERROR_RECOVERY_COUNT = 2;
using std::isfinite;
using std::max;
#define HDS_ENABLE_GRINDER 0
#define HDS_FEATURE_WEBSOCKET 1
#define HDS_ENABLE_ENERGY_MENU 0
constexpr unsigned long DEFAULT_SIGNAL_TIMEOUT_MS = 300;
constexpr unsigned long ADS1232_DEFAULT_CONVERSION_MS = 100;
constexpr unsigned long ADS1232_REFRESH_TIMEOUT_MARGIN_MS = 1000;
constexpr int LOW = 0, SCALE_DOUT = 11;
unsigned long now = 1000;
unsigned long millis() { return now; }
void delay(unsigned long ms) { now += ms; }
void yield() { ++now; }
enum Fault { Good, Missing, StuckLow, Saturated, Stale, NotStored, Empty, TareFailed };
Fault fault;
int failAt, attempts, commits, responses, resets, powerCycles;
bool doutLow, b_softSleep;
unsigned long lastRead;
int digitalRead(int pin) {
  assert(pin == SCALE_DOUT);
  return doutLow ? LOW : 1;
}
struct ADS1232DebugInfo {
  int samplesInUse = 4, validSamples = 0;
  unsigned long timestamp = 0;
  long smoothedValue = 0, tareOffset = 0;
  float conversionTimeMs = 100, sps = 10;
  int readIndex = 0;
  long rawValue = 0;
  bool dataOutOfRange = false, signalTimeout = false;
  unsigned long lastConversionTimestamp = 0;
  uint32_t conversionSequence = UINT32_MAX - 1;
};
struct {
  ADS1232DebugInfo info;
  long offset, sum;
  bool completed, pending;
  int getDoutPin() { return SCALE_DOUT; }
  ADS1232DebugInfo getDebugInfo() { return info; }
  int getSamplesInUse() { return info.samplesInUse; }
  void setSamplesInUse(int n) {
    assert(n > 0);
    info.samplesInUse = n;
    info.validSamples = sum = 0;
    info.dataOutOfRange = completed = pending = false;
  }
  void powerDown() { ++powerCycles; }
  void powerUp() {
    setSamplesInUse(getSamplesInUse());
    doutLow = fault != Missing || failAt != 1;
    lastRead = now - 100;
  }
  void tareNoDelay() {
    if (!info.validSamples || fault == TareFailed) return;
    completed = true;
    offset = sum / info.validSamples;
    ++commits;
  }
  bool getTareStatus() {
    bool result = completed;
    completed = false;
    return result;
  }
  void tareFreshNoDelay() {
    setSamplesInUse(getSamplesInUse());
    pending = true;
  }
  bool update() {
    if (now - lastRead < 100 || (fault == Missing && attempts + 1 == failAt)) return false;
    lastRead = now;
    Fault current = ++attempts == failAt ? fault : Good;
    if (current == NotStored) return true;
    doutLow = current == StuckLow;
    info.rawValue = current == Saturated ? 8388607 : 0;
    info.dataOutOfRange = current == Saturated;
    info.lastConversionTimestamp = current == Stale ? now - 301 : now;
    ++info.conversionSequence;
    sum += info.rawValue;
    if (info.validSamples < info.samplesInUse) ++info.validSamples;
    if (current == Empty) info.validSamples = 0;
    if (pending && info.validSamples == info.samplesInUse) tareNoDelay();
    return true;
  }
  bool refreshDataSet() {
    unsigned long start = now;
    int received = 0;
    while (now - start < 1600) {
      if (update() && ++received == info.samplesInUse) return true;
      delay(1);
    }
    return false;
  }
} scale;
struct {
  template<class T> void println(T) {}
  template<class T> void printf(const char*, T) {}
  void print(const char*) {}
} Serial;
bool b_adc_recovery_active, b_tareByButton, b_weight_quick_zero, tapDetectionGated;
bool b_bootTare, b_bootFreshTarePending;
bool remote;
int circle_press_data, square_press_data, i_adc_recovery_count;
int status, responseMode;
unsigned long t_bootTare, t_bootFreshTare, t_tareStatus;
uint8_t i_bootFreshTareSamplesInUse;
constexpr int BOOT_FRESH_TARE_SAMPLES = 4;
constexpr unsigned long BOOT_FRESH_TARE_TIMEOUT = 1000, i_bootTareDelay = 100;
bool b_weight_in_serial = false;
bool isBootFreshTareInputSettled() { return true; }
void holdScaleOutputAtZero() {}
float f_displayedValue;
void resetTracking() { ++resets; }
void resetStableOutput() {}
void resetDriftCompensation() {}
void resetAdcRecoveryState() { b_adc_recovery_active = false; i_adc_recovery_count = 0; }
bool hasRemoteTareRequest() { return remote; }
void consumeRemoteTareRequests() { remote = false; }
void recordEnergyActivity() {}
const unsigned long WEIGHT_BASE_INTERVAL_MS = 100;
unsigned long weightTextNotifyInterval = 100, weightBleNotifyInterval = 100;
unsigned long weightUsbNotifyInterval = 100, weightWebsocketNotifyInterval = 100;
bool b_ble_enabled = true, b_usbweight_enabled = true, b_wifiEnabled = true;
unsigned sent = 0;
void sendUsbTextWeight() { ++sent; }
void sendBleWeight() { ++sent; }
void sendUsbWeight() { ++sent; }
void sendWebsocketWeightAll(float, unsigned long) { ++sent; }
void sendUsbAdsResetResponse(uint8_t mode, uint8_t result) {
  ++responses;
  status = result;
  responseMode = mode;
}
bool tareScaleWhenAdcReady(const char*, bool = false);
"""

CHECKS = r"""
void prepare(Fault failure, int at, int window = 4) {
  attempts = commits = responses = resets = powerCycles = 0;
  b_bootFreshTarePending = b_bootTare = b_softSleep = false;
  fault = failure;
  failAt = at;
  scaleSignal = {};
  resetAdcRecoveryState();
  scale.info = {};
  scale.setSamplesInUse(window);
  scale.offset = 123;
  remote = b_tareByButton = true;
}
void checkRangeFault() {
  for (const long raw : {8388607L, -8388608L}) {
    prepare(Good, 0);
    now = ULONG_MAX - 500;
    const int sentBefore = sent;
    b_bootTare = true;
    for (int n = 0; n < 60; ++n) {
      delay(100);
      assert(scale.update());
      scale.info.rawValue = raw;
      scale.info.dataOutOfRange = true;
      assert(!acceptScaleReading(raw));
      assert(!scale.info.dataOutOfRange && !scale.info.validSamples);
      assert(!processBootFreshTare());
      sendWeights();
      assert(sent == sentBefore && !commits && !powerCycles && scale.offset == 123);
      assert(!std::strcmp(getAdcRecoveryDisplayText(), "ADC RANGE"));
      byte frame[41]{};
      buildAdsDebugPacket(frame);
      assert(frame[0] == 3 && frame[1] == 0x25 && frame[38] == 1);
      byte checksum = 0;
      for (byte value : frame) checksum ^= value;
      assert(checksum == 0);
    }
    delay(301);
    assert(!std::strcmp(getAdcRecoveryDisplayText(), "ADC RECOVER"));
    scale.info.signalTimeout = true;
    i_adc_recovery_count = ADC_ERROR_RECOVERY_COUNT;
    assert(!std::strcmp(getAdcRecoveryDisplayText(), "ADC ERROR"));
    byte frame[41]{};
    buildAdsDebugPacket(frame);
    assert(frame[38] == 3);
    scale.info.signalTimeout = false;
    assert(scale.update());
    scale.info.rawValue = raw > 0 ? raw - 1 : raw + 1;
    assert(acceptScaleReading(scale.info.rawValue));
    buildAdsDebugPacket(frame);
    assert(frame[38] == 0 && !b_adc_recovery_active && !scaleSignal.invalid);
    assert(b_bootTare && !commits && scale.offset == 123);
  }
}
void checkTemporaryLoss() {
  for (int badReadings : {1, 2, 3, 4, 60}) {
    prepare(Good, 0, 1);
    now = ULONG_MAX - 150;
    scale.powerUp();
    assert(scale.update() && acceptScaleReading(0));
    const auto lastGood = scaleSignal.lastSampleAt;
    const unsigned before = sent;
    for (int n = 1; n <= badReadings; ++n) {
      delay(100);
      checkScaleSignalBeforeTare();
      assert(scale.update());
      scale.info.rawValue = 8388607;
      scale.info.dataOutOfRange = true;
      assert(!acceptScaleReading(scale.info.rawValue));
      sendWeights();
      assert(scaleSignal.invalid && b_adc_recovery_active && sent == before);
      assert(scaleSignal.lastSampleAt == lastGood);
      assert(!remote && !b_tareByButton && !powerCycles && !commits);
      if (n >= 3) assert(!std::strcmp(getAdcRecoveryDisplayText(), "ADC RANGE"));
    }
    delay(100);
    checkScaleSignalBeforeTare();
    assert(scale.update() && acceptScaleReading(12.5f));
    sendWeights();
    assert(sent == before + 4 && !scaleSignal.invalid && !b_adc_recovery_active);
    assert(!commits && !powerCycles && scale.offset == 123 && !i_adc_recovery_count);
  }
}
void checkBootRecovery() {
  prepare(Saturated, 4, 1);
  b_bootTare = true;
  assert(startBootFreshTare());
  for (int n = 1; n <= 4; ++n) {
    delay(100);
    assert(scale.update());
    assert(acceptScaleReading(0) == (n < 4));
    processBootFreshTare();
  }
  assert(!b_bootFreshTarePending && b_bootTare && !commits && b_adc_recovery_active);
  for (int n = 0; n < 20 && b_bootTare; ++n) {
    delay(100);
    checkScaleSignalBeforeTare();
    processBootFreshTare();
    if (scale.update()) assert(acceptScaleReading(0));
    assert(!b_adc_recovery_active);
  }
  assert(!b_bootTare && !b_bootFreshTarePending && commits == 1 && !powerCycles);
  assert(scale.getSamplesInUse() == 1 && scale.offset == 0);
}
int main() {
  checkRangeFault();
  prepare(Good, 0);
  b_softSleep = true;
  handleAdsReset(2);
  assert(status == 2 && !powerCycles && !attempts && !commits);
  assert(setScaleSamplesInUseWhenReady(2, "sleep"));
  assert(!attempts && !commits && scale.getSamplesInUse() == 2);
  b_softSleep = false;
  assert(refreshScaleDatasetAfterDiscontinuity("wake"));
  assert(attempts == 2 && !commits);

  prepare(Good, 0);
  handleAdsReset(0);
  sendWeights();
  assert(!sent);
  delay(301);
  sendWeights();
  assert(!sent && !scale.info.validSamples);
  delay(100);
  assert(scale.update() && acceptScaleReading(0));
  sendWeights();
  assert(sent == 4);
  delay(300);
  sendWeights();
  assert(sent == 8);
  delay(101);
  sendWeights();
  assert(sent == 8 && scaleSignal.invalid);

  for (int mode : {0, 1, 2}) {
    for (auto failure : {StuckLow, Saturated, Stale, NotStored, Empty, Missing}) {
      for (int at : {1, 2, 4}) {
        prepare(failure, at);
        const unsigned long start = now;
        handleAdsReset(mode);
        assert(responses == 1 && responseMode == mode);
        assert(status == (failure == Missing && at == 1 ? 1 : 2));
        assert(scale.offset == 123 && !commits && !resets && !scale.info.validSamples);
        assert(scaleSignal.invalid && b_adc_recovery_active && !remote && !b_tareByButton);
        assert(now - start <= 2200);
        fault = Good;
        handleAdsReset(mode);
        assert(responses == 2 && status == 0 && scale.info.validSamples == 4);
        assert(commits == (mode == 2) && scale.offset == (mode == 2 ? 0 : 123));
        assert(completeScaleTare() == (mode == 2) && !completeScaleTare());
      }
    }
    for (int n : {1, 2, 4, 16}) {
      prepare(Good, 0, n);
      now = ULONG_MAX - 550;
      handleAdsReset(mode);
      assert(status == 0 && attempts == n && commits == (mode == 2));
    }
  }
  prepare(TareFailed, 0);
  handleAdsReset(2);
  assert(status == 2 && !commits && scale.offset == 123 && scaleSignal.invalid);

  for (auto failure : {Empty, NotStored, Stale, StuckLow, Saturated}) {
    prepare(failure, 2);
    scale.powerUp();
    assert(scale.update() && acceptScaleReading(0));
    delay(100);
    assert(scale.update() && !acceptScaleReading(0));
    assert(scaleSignal.invalid && !scale.info.validSamples);
    delay(100);
    assert(scale.update() && acceptScaleReading(0));
    assert(!scaleSignal.invalid && !b_adc_recovery_active && scale.info.validSamples == 1);
    delay(301);
    checkScaleSignalBeforeTare();
    assert(scaleSignal.invalid && !scale.info.validSamples);
  }

  for (auto failure : {Good, StuckLow, Saturated}) {
    prepare(failure, 4, 1);
    b_bootTare = true;
    assert(startBootFreshTare());
    for (int n = 1; n <= 4; ++n) {
      delay(100);
      assert(scale.update());
      acceptScaleReading(0);
      assert(!commits);
      processBootFreshTare();
    }
    assert(scale.getSamplesInUse() == 1);
    assert(commits == (failure == Good) && b_bootTare == (failure != Good));
    assert(scale.offset == (failure == Good ? 0 : 123));
  }
  checkTemporaryLoss();
  checkBootRecovery();
}
"""


def main():
    runCpp(
        HARNESS,
        section("include/parameter.h", "struct ScaleSignalState", "AutoOffWeightActivityTracker autoOff"),
        '#include "scale_signal.h"',
        section("include/usbcomm.h", "static inline uint16_t encodeScaledUInt16(", "struct UsbDecentCommandSink"),
        section("include/usbcomm.h", "void buildAdsDebugPacket(", "void buildAdsResetResponsePacket("),
        section("src/hds.ino", "const char* getAdcRecoveryDisplayText() {", "void drawButton()"),
        section("src/hds.ino", "static bool completeScaleTare() {", "bool pureScale("),
        section("src/hds.ino", "bool refreshScaleDatasetAfterDiscontinuity(", "void holdScaleOutputAtZero()"),
        section("src/hds.ino", "void restoreBootFreshTareSamples() {", "void consumeScaleTareStatus()"),
        section("src/hds.ino", "bool setScaleSamplesInUseWhenReady(", "void setStableOutputEnabled("),
        section("include/usbcomm.h", "void handleAdsReset(uint8_t mode) {", "void sendUsbAdsDebug()"),
        "void sendWeights() {",
        section("src/hds.ino", "checkScaleSignalBeforeTare();", "if (b_bootTare) {"),
        section("src/hds.ino", "if (!scaleSignal.invalid && !b_adc_recovery_active) {",
                "if (b_ble_enabled && bleHasLiveClient()"),
        "}",
        CHECKS,
    )
    print("ADC acquisition, recovery, boot tare and USB reset checks passed")


if __name__ == "__main__":
    main()
