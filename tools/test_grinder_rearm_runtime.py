from pathlib import Path
import subprocess
import tempfile

from test_usb_text_actions_contract import block_after


def main():
    root = Path(__file__).resolve().parents[1]
    runtime = (root / "include/grinder_runtime.h").read_text(encoding="utf-8")
    rearm = (root / "include/grinder_runtime_rearm.h").read_text(encoding="utf-8")
    firmware = (root / "src/hds.ino").read_text(encoding="utf-8")
    harness = r'''
#include <cassert>
#include <cstdint>
#include <cstring>
#include <initializer_list>
#include <math.h>
#include "grinder_protocol.h"

constexpr unsigned long DEFAULT_SIGNAL_TIMEOUT_MS = 300;
enum GrinderDosingState { GRINDER_STATE_AWAIT_ZERO, GRINDER_STATE_ARMED, GRINDER_STATE_ERROR };
enum GrinderPendingCommand { GRINDER_COMMAND_NONE, GRINDER_COMMAND_PING, GRINDER_COMMAND_ON };
struct {
  float zeroMinGrams = -1.0f, zeroMaxGrams = 1.0f;
  float targetGrams = 15.0f, safetyMarginGrams = 2.0f;
  uint32_t zeroHoldMs = 600;
} grinderSettings;
struct {
  GrinderDosingState state = GRINDER_STATE_AWAIT_ZERO;
  GrinderPendingCommand pendingCommand = GRINDER_COMMAND_NONE;
  bool removalSeen = true, userTareComplete = true;
  bool zeroTracking = false, relayOn = false, shutdownUnconfirmed = false;
  bool tarePending = false;
  float zeroTrackWeight = 0;
  unsigned long zeroStableSince = 0, zeroTrackUpdatedAt = 0;
  uint32_t lastCommandAt = 0;
} grinderRuntime;
struct ADS1232DebugInfo {
  bool signalTimeout = false, dataOutOfRange = false;
  int samplesInUse = 2, validSamples = 2;
  unsigned long lastConversionTimestamp = 0;
};
struct {
  ADS1232DebugInfo info;
  ADS1232DebugInfo getDebugInfo() { return info; }
} scale;
struct { void println(const char*) {} } Serial;
unsigned long now = 0;
bool b_bootTare = false, b_bootFreshTarePending = false, b_weight_quick_zero = false;
bool b_tareByButton = false, remoteTare = false;
bool tareSucceeds = true, sendSucceeds = true;
float f_current_raw_value = 0;
int tareAttempts = 0, completedTares = 0, onAttempts = 0;
unsigned long millis() { return now; }
bool hasRemoteTareRequest() { return remoteTare; }
void grinderSetStatus(const char*) {}
void grinderSetState(GrinderDosingState state) { grinderRuntime.state = state; }
void grinderEnterError(const char*) { grinderSetState(GRINDER_STATE_ERROR); }
void tareScaleFromDataset(bool userRequested) {
  assert(!userRequested);
  assert(grinderRuntime.state == GRINDER_STATE_AWAIT_ZERO);
  assert(grinderRuntime.pendingCommand == GRINDER_COMMAND_NONE);
  assert(!grinderRuntime.relayOn && grinderRuntime.userTareComplete && grinderRuntime.removalSeen);
  ++tareAttempts;
}
bool completeScaleTare() {
  assert(tareAttempts == 1);
  if (tareSucceeds) ++completedTares;
  return tareSucceeds;
}
bool grinderSendSimpleCommand(const char* line, GrinderPendingCommand command) {
  assert(std::strcmp(line, "ON") == 0 && command == GRINDER_COMMAND_ON);
  assert(grinderRuntime.state == GRINDER_STATE_ARMED && completedTares == 1);
  ++onAttempts;
  if (sendSucceeds) grinderRuntime.pendingCommand = command;
  return sendSucceeds;
}
bool grinderWeightInZeroRange(float weight) { @IN_RANGE@ }
bool grinderZeroStable(float weight) { @STABLE@ }
void grinderTickArmed() { @ARMED@ }
float grinderRearmWeight() { @REARM_WEIGHT@ }
bool grinderAutoTareScale() { @AUTO_TARE@ }
void grinderTickAwaitZero(float weight) { @AWAIT_ZERO@ }

void reset() {
  grinderSettings = {};
  grinderRuntime = {};
  scale.info = {};
  now = 0;
  remoteTare = false;
  tareSucceeds = sendSucceeds = true;
  tareAttempts = completedTares = onAttempts = 0;
}
void sample(uint32_t at, float weight = 0.6f) {
  now = at;
  scale.info.lastConversionTimestamp = at;
  f_current_raw_value = weight;
  grinderTickAwaitZero(grinderRearmWeight());
}
void settledSamples(uint32_t first, uint32_t last, float weight = 0.6f) {
  for (uint32_t at = first; at <= last && grinderRuntime.state == GRINDER_STATE_AWAIT_ZERO; at += 100) {
    sample(at, weight);
  }
}
void assertStarted() {
  assert(tareAttempts == 1 && completedTares == 1 && onAttempts == 1);
  assert(grinderRuntime.state == GRINDER_STATE_ARMED && grinderRuntime.pendingCommand == GRINDER_COMMAND_ON);
}

int main() {
  reset();
  settledSamples(0, 500);
  assert(tareAttempts == 0 && onAttempts == 0);
  sample(600);
  assertStarted();
  grinderTickArmed();
  assertStarted();

  for (const float interruption : {0.9f, 1.2f, -1.2f, NAN}) {
    reset();
    settledSamples(0, 500);
    sample(600, interruption);
    const float settled = interruption == 0.9f ? 0.9f : 0.6f;
    const uint32_t stableSince = interruption == 0.9f ? 600 : 700;
    settledSamples(700, stableSince + 500, settled);
    assert(tareAttempts == 0 && onAttempts == 0);
    sample(stableSince + 600, settled);
    assertStarted();
  }

  reset();
  settledSamples(0, 500);
  settledSamples(900, 1400);
  assert(tareAttempts == 0 && onAttempts == 0);
  sample(1500);
  assertStarted();

  reset();
  grinderRuntime.pendingCommand = GRINDER_COMMAND_PING;
  settledSamples(0, 700);
  assert(tareAttempts == 0 && onAttempts == 0);
  grinderRuntime.pendingCommand = GRINDER_COMMAND_NONE;
  settledSamples(800, 1400);
  assertStarted();

  for (int fault = 0; fault < 5; ++fault) {
    reset();
    grinderRuntime.userTareComplete = fault != 0;
    grinderRuntime.removalSeen = fault != 1;
    grinderRuntime.relayOn = fault == 2;
    grinderRuntime.shutdownUnconfirmed = fault == 3;
    grinderRuntime.tarePending = fault == 4;
    settledSamples(0, 600);
    assert(tareAttempts == 0 && onAttempts == 0);
  }

  for (int fault = 0; fault < 5; ++fault) {
    reset();
    settledSamples(0, 500);
    scale.info.signalTimeout = fault == 0;
    scale.info.dataOutOfRange = fault == 1;
    scale.info.validSamples = fault == 2 ? 1 : 2;
    scale.info.lastConversionTimestamp = fault == 3 ? 299 : 600;
    remoteTare = fault == 4;
    now = 600;
    grinderTickAwaitZero(grinderRearmWeight());
    assert(tareAttempts == 0 && onAttempts == 0);
  }

  reset();
  tareSucceeds = false;
  settledSamples(0, 600);
  assert(tareAttempts == 1 && completedTares == 0 && onAttempts == 0);
  assert(grinderRuntime.state == GRINDER_STATE_ERROR);

  reset();
  sendSucceeds = false;
  settledSamples(0, 600);
  assert(tareAttempts == 1 && completedTares == 1 && onAttempts == 1);
  assert(grinderRuntime.state == GRINDER_STATE_ERROR);
}
'''
    for token, source_text, marker in (
        ("IN_RANGE", runtime, "bool grinderWeightInZeroRange("),
        ("STABLE", runtime, "bool grinderZeroStable("),
        ("ARMED", runtime, "void grinderTickArmed("),
        ("REARM_WEIGHT", firmware, "static float grinderRearmWeight() {"),
        ("AUTO_TARE", firmware, "static bool grinderAutoTareScale() {"),
        ("AWAIT_ZERO", rearm, "void grinderTickAwaitZero("),
    ):
        harness = harness.replace(f"@{token}@", block_after(source_text, marker))
    with tempfile.TemporaryDirectory() as directory:
        source = Path(directory) / "rearm.cpp"
        binary = Path(directory) / "rearm.exe"
        source.write_text(harness, encoding="utf-8")
        subprocess.run(["g++", "-std=c++17", "-I", str(root / "include"),
                        str(source), "-o", str(binary)], check=True)
        subprocess.run([str(binary)], check=True)
    print("Grinder rearm waits for fresh, settled weight and successful tare before ON")


if __name__ == "__main__":
    main()
