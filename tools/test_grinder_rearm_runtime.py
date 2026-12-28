from pathlib import Path
import subprocess
import tempfile

from test_usb_text_actions_contract import block_after


def main():
    root = Path(__file__).resolve().parents[1]
    runtime = (root / "include/grinder_runtime.h").read_text(encoding="utf-8")
    rearm = (root / "include/grinder_runtime_rearm.h").read_text(encoding="utf-8")
    low_latency = (root / "include/grinder_runtime_low_latency.h").read_text(encoding="utf-8")
    firmware = (root / "src/hds.ino").read_text(encoding="utf-8")
    harness = r'''
#include <cassert>
#include <cstdint>
#include <cstring>
#include <initializer_list>
#include <math.h>
#include "grinder_protocol.h"
#define HDS_ENABLE_GRINDER 1
#define SCALE_DOUT 11
#define LOW 0

constexpr unsigned long DEFAULT_SIGNAL_TIMEOUT_MS = 300;
constexpr unsigned long ADS1232_DEFAULT_CONVERSION_MS = 100, ADS1232_REFRESH_TIMEOUT_MARGIN_MS = 1000;
enum GrinderDosingState {
  GRINDER_STATE_DISABLED, GRINDER_STATE_FINDING_PLUG, GRINDER_STATE_CONNECTED,
  GRINDER_STATE_ARMED, GRINDER_STATE_GRINDING, GRINDER_STATE_STOPPING,
  GRINDER_STATE_AWAIT_REMOVAL, GRINDER_STATE_AWAIT_ZERO, GRINDER_STATE_ERROR
};
enum GrinderPendingCommand { GRINDER_COMMAND_NONE, GRINDER_COMMAND_PING, GRINDER_COMMAND_ON };
struct {
  bool enabled = true;
  float zeroMinGrams = -1.0f, zeroMaxGrams = 1.0f;
  float targetGrams = 15.0f, safetyMarginGrams = 2.0f;
  float maxRateGps = GRINDER_DEFAULT_MAX_RATE_GPS;
  uint32_t zeroHoldMs = 600;
} grinderSettings;
struct {
  GrinderDosingState state = GRINDER_STATE_AWAIT_ZERO;
  GrinderPendingCommand pendingCommand = GRINDER_COMMAND_NONE;
  bool removalSeen = true, userTareComplete = true;
  bool zeroTracking = false, relayOn = false, shutdownUnconfirmed = false;
  bool tarePending = false, tareRequestArmsGrinder = false, menuPaused = false;
  bool tareRearmRequested = false, resumeAfterRecovery = false;
  float zeroTrackWeight = 0;
  unsigned long zeroStableSince = 0, zeroTrackUpdatedAt = 0;
  uint32_t lastCommandAt = 0, lastRuntimeLogAt = 0;
  GrinderCutoffGuard cutoffGuard;
  uint32_t lastFastWeightSequence = 0, lastWeightAt = 0;
  float lastWeight = 0, stopWeight = 0, grindRateGps = 0;
  int rateSamples = 0, adaptiveShot = 0;
  uint32_t stateEnteredAt = 0;
  const char *status = "";
} grinderRuntime;
struct ADS1232DebugInfo {
  bool signalTimeout = false, dataOutOfRange = false;
  int samplesInUse = 2, validSamples = 2;
  unsigned long lastConversionTimestamp = 0;
  long rawValue = 1;
  uint32_t conversionSequence = 0;
};
struct {
  ADS1232DebugInfo info;
  ADS1232DebugInfo getDebugInfo() { return info; }
  int getSamplesInUse() { return info.samplesInUse; }
  bool update() { assert(false); return false; }
  void setSamplesInUse(int count) { assert(count == info.samplesInUse); info.validSamples = 0; }
} scale;
struct {
  void println(const char*) {}
  template<class... Args> void printf(const char*, Args...) {}
} Serial;
unsigned long now = 0;
bool b_bootTare = false, b_bootFreshTarePending = false, b_weight_quick_zero = false;
bool b_tareByButton = false, remoteTare = false;
bool tareSucceeds = true, sendSucceeds = true, pingReply = false, autoTareExpected = true;
float f_current_raw_value = 0, f_driftCompensation = 0;
int tareAttempts = 0, completedTares = 0, onAttempts = 0;
unsigned long millis() { return now; }
bool hasRemoteTareRequest() { return remoteTare; }
void consumeRemoteTareRequests() { remoteTare = false; }
struct { unsigned long lastSampleAt; uint32_t lastConversionSequence; bool invalid, tareConfirmed; } scaleSignal;
struct Press { bool active; } circle_press_data, square_press_data;
bool tapDetectionGated = false, stuckLow = false;
bool b_adc_recovery_active = false;
bool b_softSleep = false;
void delay(unsigned long) { assert(false); }
void resetAdcRecoveryState() { b_adc_recovery_active = false; }
int digitalRead(int) { return stuckLow ? LOW : 1; }
void grinderSetStatus(const char*) {}
const char *grinderStateText(GrinderDosingState) { return ""; }
void grinderSetState(GrinderDosingState state) { @SET_STATE@ }
void grinderEnterError(const char*) { grinderSetState(GRINDER_STATE_ERROR); }
void grinderWeightSignalLost() { @SIGNAL_LOST@ }
void grinderResumeAfterMenu() { @RESUME_MENU@ }
#include "scale_signal.h"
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
  assert(grinderRuntime.state == GRINDER_STATE_ARMED && completedTares == int(autoTareExpected));
  ++onAttempts;
  if (sendSucceeds) {
    grinderRuntime.pendingCommand = command;
    grinderRuntime.lastCommandAt = now;
  }
  return sendSucceeds;
}
bool grinderWeightInZeroRange(float weight) { @IN_RANGE@ }
bool grinderZeroStable(float weight) { @STABLE@ }
void grinderTickArmed() { @ARMED@ }
float grinderStartWeight() { @START_WEIGHT@ }
bool grinderAutoTareScale() { @AUTO_TARE@ }
bool grinderReadyToStart(float weight) { @READY_TO_START@ }
void grinderResetCutoffGuard() { @RESET_GUARD@ }
void grinderStartFromZero() { @START_FROM_ZERO@ }
void grinderTickConnected(float weight, bool freshSample) { @CONNECTED@ }
void grinderTickAwaitZero(float weight) { @AWAIT_ZERO@ }
void grinderRuntimeNotifyTareRequested(bool userRequested) { @TARE_REQUEST@ }
void grinderBleTick() {}
void grinderRuntimeReset() {}
void grinderTickWhileMenuOpen(float) {}
bool grinderSelectedMacSet() { return true; }
void grinderCloseClient() {}
void grinderReadClient(float) {
  if (!pingReply) return;
  assert(grinderRuntime.pendingCommand == GRINDER_COMMAND_PING);
  grinderRuntime.pendingCommand = GRINDER_COMMAND_NONE;
  pingReply = false;
}
void grinderCheckConnectionLoss() {}
bool grinderPlugConnectionStale(uint32_t) { return false; }
void grinderResetGrindConfirmation() {}
void grinderAdaptiveShotReset(int*) {}
void grinderClearDosingMetrics(float weight) { @CLEAR_DOSING@ }
void grinderUpdateRate(float weight, uint32_t sampleAt) { @UPDATE_RATE@ }
bool grinderWeightInPositiveDoseRange(float weight) { @POSITIVE@ }
void grinderTrackGrindConfirmation(float, uint32_t) {}
int offAttempts = 0;
bool grinderSendOff() {
  assert(grinderRuntime.state == GRINDER_STATE_GRINDING && grinderRuntime.relayOn);
  ++offAttempts;
  return true;
}
bool grinderObserveCutoff(float weight, uint32_t sampleAt, float cutoff) { @OBSERVE@ }
void grinderTickGrindingCutoff(float weight, uint32_t sampleAt) { @CUTOFF@ }
void grinderRuntimeFreshWeightTick(float weight, uint32_t sampleSequence, uint32_t sampleAt) { @FRESH@ }
void grinderResolveAndConnect() {}
void grinderSendPingIfDue() {}
void grinderTrackAdaptiveShot(float) {}
void grinderTickStopping(float) {}
int removalChecks = 0;
void grinderTickAwaitRemoval(float weight) {
  assert(isfinite(weight) && weight == f_current_raw_value - f_driftCompensation);
  ++removalChecks;
}
void grinderRuntimeTick(float weight, bool freshSample = false) { @RUNTIME_TICK@ }

void reset(GrinderDosingState state = GRINDER_STATE_AWAIT_ZERO) {
  grinderSettings = {};
  grinderRuntime = {};
  grinderSetState(state);
  scale.info = {};
  scaleSignal = {};
  stuckLow = b_weight_quick_zero = b_tareByButton = false;
  now = 0;
  remoteTare = pingReply = false;
  autoTareExpected = state == GRINDER_STATE_AWAIT_ZERO;
  f_driftCompensation = 0;
  tareSucceeds = sendSucceeds = true;
  tareAttempts = completedTares = onAttempts = 0;
}
void sample(uint32_t at, float weight = 0.6f) {
  now = at;
  checkScaleSignalBeforeTare();
  scale.info.lastConversionTimestamp = at;
  ++scale.info.conversionSequence;
  if (scale.info.validSamples < scale.info.samplesInUse) ++scale.info.validSamples;
  if (!acceptScaleReading(weight)) return;
  f_current_raw_value = weight;
  grinderRuntimeTick(0.0f, true);
}
void tickWithoutSample(uint32_t at) {
  now = at;
  checkScaleSignalBeforeTare();
  grinderRuntimeTick(0.0f);
}
void settledSamples(uint32_t first, uint32_t last, float weight = 0.6f) {
  for (uint32_t at = first; at <= last; at += 100) {
    sample(at, weight);
  }
}
void assertStarted() {
  assert(tareAttempts == int(autoTareExpected) && completedTares == int(autoTareExpected) && onAttempts == 1);
  assert(grinderRuntime.state == GRINDER_STATE_ARMED && grinderRuntime.pendingCommand == GRINDER_COMMAND_ON);
}

void testManualArm() {
  reset(GRINDER_STATE_CONNECTED);
  grinderRuntime.userTareComplete = false;
  settledSamples(0, 900);
  assert(onAttempts == 0);
  grinderRuntime.userTareComplete = true;
  sample(1000, 0.0f);
  for (uint32_t at = 1050; at <= 2000; at += 50) tickWithoutSample(at);
  assert(onAttempts == 0 && grinderRuntime.state == GRINDER_STATE_CONNECTED);
  assert(!grinderRuntime.userTareComplete);
  sample(2000);
  grinderRuntime.userTareComplete = true;
  settledSamples(2100, 2600);
  assert(onAttempts == 0);
  sample(2700);
  assertStarted();
  settledSamples(2800, 5200);
  assertStarted();
  tickWithoutSample(5201);
  assert(onAttempts == 1 && grinderRuntime.state == GRINDER_STATE_ERROR);

  reset(GRINDER_STATE_CONNECTED);
  settledSamples(0, 500);
  grinderRuntime.pendingCommand = GRINDER_COMMAND_PING;
  sample(600);
  assert(onAttempts == 0 && grinderRuntime.state == GRINDER_STATE_CONNECTED);
  pingReply = true;
  tickWithoutSample(610);
  assert(!pingReply && onAttempts == 0);
  sample(700, 1.2f);
  assert(onAttempts == 0);
  settledSamples(800, 1300);
  assert(onAttempts == 0);
  sample(1400);
  assertStarted();

  reset(GRINDER_STATE_CONNECTED);
  settledSamples(0, 500);
  scale.info.signalTimeout = true;
  sample(600);
  assert(onAttempts == 0);
  scale.info.signalTimeout = false;
  assert(!grinderRuntime.userTareComplete);
  sample(650);
  grinderRuntime.userTareComplete = true;
  settledSamples(700, 1200);
  assert(onAttempts == 0);
  sample(1300);
  assertStarted();

  reset(GRINDER_STATE_CONNECTED);
  settledSamples(0, 500, 0.0f);
  grinderRuntimeNotifyTareRequested(true);
  assert(grinderRuntime.tarePending && grinderRuntime.tareRequestArmsGrinder);
  grinderRuntime.tarePending = grinderRuntime.tareRequestArmsGrinder = false;
  settledSamples(600, 1100, 0.0f);
  assert(onAttempts == 0);
  sample(1200, 0.0f);
  assertStarted();
}

void testAutoRearm() {
  reset();
  settledSamples(0, 500);
  assert(tareAttempts == 0 && onAttempts == 0);
  sample(600);
  assertStarted();
  grinderTickArmed();
  assertStarted();

  for (const float interruption : {0.9f, 1.2f, -1.2f}) {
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
  assert(!grinderRuntime.userTareComplete && !tareAttempts && !onAttempts);

  reset();
  f_driftCompensation = 1.2f;
  settledSamples(0, 600, 1.2f);
  assertStarted();

  reset();
  f_driftCompensation = -1.2f;
  settledSamples(0, 600, 0.0f);
  assert(tareAttempts == 0 && onAttempts == 0);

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
    grinderRuntimeTick(0.0f, true);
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

void testSignalLoss() {
  for (auto state : {GRINDER_STATE_ARMED, GRINDER_STATE_GRINDING, GRINDER_STATE_STOPPING}) {
    for (int fault = 0; fault < 5; ++fault) {
      reset(state);
      sample(100);
      tickWithoutSample(400);
      assert(grinderRuntime.state == state);
      if (fault == 0) tickWithoutSample(401);
      if (fault == 1) sample(401);
      if (fault == 2) { scale.info.dataOutOfRange = true; sample(400); }
      if (fault == 3) { stuckLow = true; scale.info.rawValue = 0; sample(400); }
      if (fault == 4) sample(400, NAN);
      assert(grinderRuntime.state == GRINDER_STATE_ERROR && !grinderRuntime.userTareComplete);
      assert(b_adc_recovery_active == (fault != 1));
      if (fault >= 2) assert(!scale.info.validSamples);
      stuckLow = scale.info.dataOutOfRange = false;
      sample(500);
      assert(!b_adc_recovery_active && grinderRuntime.state == GRINDER_STATE_ERROR);
    }
  }
  reset(GRINDER_STATE_CONNECTED);
  sample(100);
  circle_press_data.active = square_press_data.active = b_tareByButton = true;
  tapDetectionGated = false;
  b_weight_quick_zero = remoteTare = grinderRuntime.resumeAfterRecovery = true;
  grinderRuntime.tareRequestArmsGrinder = grinderRuntime.tareRearmRequested = true;
  sample(401, 0);
  assert(!circle_press_data.active && !square_press_data.active && tapDetectionGated);
  assert(!b_weight_quick_zero && !b_tareByButton && !remoteTare);
  assert(!grinderRuntime.tareRequestArmsGrinder && !grinderRuntime.tareRearmRequested);
  assert(!grinderRuntime.resumeAfterRecovery && !grinderRuntime.userTareComplete);
  settledSamples(500, 1400);
  assert(!onAttempts);

  reset(GRINDER_STATE_ARMED);
  grinderRuntimeNotifyTareRequested(true);
  assert(grinderRuntime.state == GRINDER_STATE_ERROR && !grinderRuntime.tarePending);
  reset(GRINDER_STATE_GRINDING);
  grinderRuntimeNotifyTareRequested(true);
  assert(grinderRuntime.state == GRINDER_STATE_GRINDING && grinderRuntime.tarePending);

  reset(GRINDER_STATE_AWAIT_REMOVAL);
  tickWithoutSample(100);
  b_weight_quick_zero = true;
  sample(200);
  assert(!removalChecks);
  b_weight_quick_zero = false;
  sample(300, 12.5f);
  assert(removalChecks == 1);
  reset(GRINDER_STATE_CONNECTED);
  grinderRuntime.menuPaused = true;
  remoteTare = b_tareByButton = true;
  now = 4000;
  grinderResumeAfterMenu();
  settledSamples(4100, 4700);
  assert(!remoteTare && !b_tareByButton);
  assertStarted();
}

void testDelayedOnReply() {
  for (const int replyAt : {800, 1300, 1700}) {
    for (const int scenario : {0, 1, 2, 3}) {
      reset(GRINDER_STATE_CONNECTED);
      grinderSettings.targetGrams = 10.0f;
      grinderSettings.zeroHoldMs = 1000;
      const bool setupMass = scenario == 1;
      const int doseStart = scenario == 2 ? 1300 : 0;
      const float rate = scenario == 3 ? 5.5f : 4.0f;
      const int cutoffAt = scenario == 3 ? (replyAt == 1700 ? 1800 : 1700) : doseStart + 2000;
      offAttempts = 0;
      grinderRuntime.cutoffGuard.setupMassBlocked = true;
      grinderStartFromZero();
      assert(!grinderRuntime.cutoffGuard.setupMassBlocked);
      for (int time = 100; time <= 10000; time += 100) {
        now = time;
        const float weight = setupMass || (scenario == 2 && time == 100) ? 12.0f :
                             time <= doseStart ? 0.0f : (time - doseStart) * rate / 1000.0f;
        grinderRuntimeFreshWeightTick(weight, time / 100, time);
        if (time <= replyAt) assert(!offAttempts);
        if (time == replyAt) {
          grinderRuntime.pendingCommand = GRINDER_COMMAND_NONE;
          grinderRuntime.relayOn = true;
          grinderClearDosingMetrics(weight);
          grinderSetState(GRINDER_STATE_GRINDING);
        }
        if (offAttempts) {
          assert(!setupMass && time == cutoffAt);
          break;
        }
      }
      assert(offAttempts == (setupMass ? 0 : 1));
      assert(grinderRuntime.cutoffGuard.setupMassBlocked == setupMass);
    }
  }
}

int main() {
  testDelayedOnReply();
  testSignalLoss();
  testManualArm();
  testAutoRearm();
}
'''
    for token, source_text, marker in (
        ("SET_STATE", runtime, "void grinderSetState("),
        ("RESET_GUARD", low_latency, "void grinderResetCutoffGuard() {"),
        ("CLEAR_DOSING", runtime, "void grinderClearDosingMetrics("),
        ("UPDATE_RATE", runtime, "void grinderUpdateRate("),
        ("POSITIVE", runtime, "bool grinderWeightInPositiveDoseRange("),
        ("OBSERVE", low_latency, "bool grinderObserveCutoff("),
        ("CUTOFF", low_latency, "void grinderTickGrindingCutoff("),
        ("FRESH", low_latency, "void grinderRuntimeFreshWeightTick("),
        ("IN_RANGE", runtime, "bool grinderWeightInZeroRange("),
        ("STABLE", runtime, "bool grinderZeroStable("),
        ("ARMED", runtime, "void grinderTickArmed("),
        ("START_WEIGHT", firmware, "static float grinderStartWeight() {"),
        ("AUTO_TARE", firmware, "static bool grinderAutoTareScale() {"),
        ("READY_TO_START", rearm, "bool grinderReadyToStart("),
        ("START_FROM_ZERO", rearm, "void grinderStartFromZero("),
        ("CONNECTED", rearm, "void grinderTickConnected("),
        ("AWAIT_ZERO", rearm, "void grinderTickAwaitZero("),
        ("TARE_REQUEST", low_latency, "void grinderRuntimeNotifyTareRequested("),
        ("SIGNAL_LOST", low_latency, "void grinderWeightSignalLost("),
        ("RESUME_MENU", runtime, "void grinderResumeAfterMenu("),
        ("RUNTIME_TICK", runtime, "void grinderRuntimeTick("),
    ):
        harness = harness.replace(f"@{token}@", block_after(source_text, marker))
    with tempfile.TemporaryDirectory() as directory:
        source = Path(directory) / "rearm.cpp"
        binary = Path(directory) / "rearm.exe"
        source.write_text(harness, encoding="utf-8")
        subprocess.run(["g++", "-std=c++17", "-I", str(root / "include"),
                        str(source), "-o", str(binary)], check=True)
        subprocess.run([str(binary)], check=True)
    print("Grinder starts only on fresh, settled weight and auto-rearms after a successful tare")


if __name__ == "__main__":
    main()
