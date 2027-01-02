from pathlib import Path
import subprocess
import tempfile

from firmware_host import runCpp, section
from test_usb_text_actions_contract import block_after


def main():
    runCpp(
        """
        #include <cassert>
        bool b_bootTare = true, b_bootFreshTarePending = true;
        unsigned long t_bootTare, t_bootFreshTare, now = 1000;
        const int i_bootTareDelay = 100, BOOT_FRESH_TARE_TIMEOUT = 1000;
        struct { bool invalid = true; } scaleSignal;
        struct { void println(const char*) {} } Serial;
        const int BOOT_FRESH_TARE_SAMPLES = 4;
        struct ADS1232DebugInfo { int samplesInUse = BOOT_FRESH_TARE_SAMPLES; };
        bool scaleDatasetReady(const ADS1232DebugInfo&) { return true; }
        struct {
          ADS1232DebugInfo getDebugInfo() { return {}; }
          void tareNoDelay() {}
          bool getTareStatus() { return true; }
        } scale;
        void discardScaleSamples() { assert(false); }
        int restored;
        void restoreBootFreshTareSamples() { ++restored; }
        bool refreshScaleDatasetAfterDiscontinuity(const char*) { return true; }
        bool isBootFreshTareInputSettled() { return true; }
        bool startBootFreshTare() { return b_bootFreshTarePending = true; }
        unsigned long millis() { return now; }
        void holdScaleOutputAtZero() {}
        void resetScaleOutputAfterAdcDiscontinuity() {}
        """,
        section("src/hds.ino", "bool processBootFreshTare() {", "static void tareScaleFromDataset"),
        """
        int main() {
          assert(!processBootFreshTare() && b_bootTare && !b_bootFreshTarePending);
          assert(restored == 1 && t_bootTare == now);
          now += 500;
          assert(!processBootFreshTare() && !b_bootFreshTarePending);
          scaleSignal.invalid = false;
          now += 101;
          assert(processBootFreshTare() && b_bootFreshTarePending);
          assert(processBootFreshTare() && !b_bootTare && restored == 2);
        }
        """,
    )
    root = Path(__file__).resolve().parents[1]
    firmware = (root / "src/hds.ino").read_text(encoding="utf-8")
    harness = r'''
#include <cassert>
#include <climits>
#include <cstdint>
#include <initializer_list>
constexpr unsigned long DEFAULT_SIGNAL_TIMEOUT_MS = 300;
struct ADS1232DebugInfo {
  int samplesInUse = 1;
  int validSamples = 1;
  bool signalTimeout = false;
  unsigned long lastConversionTimestamp = 0;
  long rawValue = 1;
  bool dataOutOfRange = false;
};
unsigned long now = 10000;
int refreshCount = 0, tareCount = 0, grinderNotifications = 0;
struct { bool tareConfirmed; } scaleSignal;
bool refreshSucceeds = true;
struct {
  ADS1232DebugInfo info;
  long bufferedRaw = 100, currentRaw = 500, tareOffset = 20;
  ADS1232DebugInfo getDebugInfo() { return info; }
  void tareNoDelay() { ++tareCount; tareOffset = bufferedRaw; }
  bool getTareStatus() { return true; }
} scale;
unsigned long millis() { return now; }
constexpr int LOW = 0, SCALE_DOUT = 11;
int digitalRead(int) { return 1; }
#include "scale_sample.h"
void discardScaleSamples() { assert(false); }
void recordEnergyActivity() {}
void grinderRuntimeNotifyTareRequested(bool) { ++grinderNotifications; }
bool refreshScaleDatasetAfterDiscontinuity(const char*) {
  ++refreshCount;
  if (!refreshSucceeds) return false;
  scale.info.validSamples = scale.info.samplesInUse;
  scale.info.lastConversionTimestamp = now;
  scale.info.signalTimeout = false;
  scale.info.dataOutOfRange = false;
  scale.bufferedRaw = scale.currentRaw;
  return true;
}
void tareScaleFromDataset(bool userRequested) { @DATASET_TARE@ }
bool tareScaleWhenAdcReady(const char *context, bool userRequested) { @TARE@ }
void resetScale(int samples, unsigned long sampleAt) {
  scale.info = {samples, samples, false, sampleAt};
  scale.bufferedRaw = 100;
  scale.currentRaw = 500;
  scale.tareOffset = 20;
  refreshCount = tareCount = grinderNotifications = 0;
  refreshSucceeds = true;
}
void expectTare(int refreshes, long offset) {
  assert(tareScaleWhenAdcReady("test", true));
  assert(refreshCount == refreshes && tareCount == 1);
  assert(scale.tareOffset == offset);
  assert(grinderNotifications == HDS_ENABLE_GRINDER);
}
int main() {
  for (int samples : {1, 2, 4}) {
    resetScale(samples, now - 1000);
    expectTare(1, 500);
    assert(tareScaleWhenAdcReady("repeat", true));
    assert(refreshCount == 1 && tareCount == 2 && scale.tareOffset == 500);

    resetScale(samples, now - 100);
    expectTare(0, 100);

    resetScale(samples, now - DEFAULT_SIGNAL_TIMEOUT_MS);
    expectTare(0, 100);

    resetScale(samples, now - DEFAULT_SIGNAL_TIMEOUT_MS - 1);
    expectTare(1, 500);

    resetScale(samples, now);
    scale.info.validSamples = samples - 1;
    expectTare(1, 500);

    resetScale(samples, now);
    scale.info.signalTimeout = true;
    expectTare(1, 500);

    resetScale(samples, now);
    scale.info.dataOutOfRange = true;
    expectTare(1, 500);

    resetScale(samples, now - 1000);
    refreshSucceeds = false;
    assert(!tareScaleWhenAdcReady("failed refresh", true));
    assert(refreshCount == 1 && tareCount == 0 && scale.tareOffset == 20);
    assert(grinderNotifications == 0);
  }
  now = 100;
  resetScale(1, ULONG_MAX - 50);
  expectTare(0, 100);
  resetScale(1, ULONG_MAX - 300);
  expectTare(1, 500);
}
'''.replace("@DATASET_TARE@", block_after(firmware, "void tareScaleFromDataset("))
    harness = harness.replace("@TARE@", block_after(firmware, "bool tareScaleWhenAdcReady("))
    with tempfile.TemporaryDirectory() as directory:
        source = Path(directory) / "tare.cpp"
        binary = Path(directory) / "tare.exe"
        source.write_text(harness, encoding="utf-8")
        for enabled in (0, 1):
            subprocess.run(["g++", "-std=c++17", "-I", str(root / "include"), f"-DHDS_ENABLE_GRINDER={enabled}",
                            str(source), "-o", str(binary)], check=True)
            subprocess.run([str(binary)], check=True)
    print("Tare freshness, fast path, refresh failure, and timer wrap checks passed")


if __name__ == "__main__":
    main()
