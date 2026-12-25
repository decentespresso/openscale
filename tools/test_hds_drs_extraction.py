import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FUNCTIONS = (
    "ResetPourDetection", "ResetExtractionStamps",
    "BrewRatio", "DefaultDose", "SetModeDose", "TargetState", "SelectedRecipe", "RecipeStartPending", "RecipeArming",
    "BrewStartBusy", "BrewStartStatus",
    "RecipeTareReady", "GuideStatus",
    "CopyGuideSnapshot", "ShotPhase", "RefreshSnapshots", "ReadSnapshot",
    "ResetFlow", "ClearProfile", "StopTimer", "TimerStop", "TimerReset", "ResetForNextShot",
    "PrepareBrew", "StartClock", "ArmRecipe",
    "PrepareManualTare", "ApplyEspressoPrimeTare", "EnterExtraction", "ExitExtraction",
    "FailRecipeStart", "RequestStart", "RequestBrewStart", "RequestRecipeStart", "TimerStart", "CheckRecipeStart", "ServiceRecipeStart",
    "SetMode", "OnTareComplete", "UpdateFlow", "RecordBrewSample", "BrewWeightSettled", "ConfirmPour", "UpdatePour", "TrackEspressoFlow",
    "UpdateEspresso", "CheckEspressoRearm", "Sample",
)

GLOBALS = r"""
#include <atomic>
#include <cassert>
#include <cmath>
#include <cstdio>
#include <cstdint>
#include <string>
#include "hds_drs_guide.h"
#include "hds_drs_controls.h"
DrsControls drsUi{};
#include "hds_drs_wire.h"

#define HDS_ENABLE_HDS_DRS 1
#define HDS_FEATURE_WEBSOCKET 1
#define portENTER_CRITICAL(mux) ((void)0)
#define portEXIT_CRITICAL(mux) ((void)0)

using std::isfinite;

unsigned long clockMs = 100;
unsigned long millisStep = 0;
unsigned long millis() {
  const auto now = clockMs;
  clockMs += millisStep;
  return now;
}

struct Timer {
  bool running = false;
  unsigned long started = 0;
  unsigned long stopped = 0;
  void stop() { if (running) stopped = clockMs - started; running = false; }
  void reset() { running = false; stopped = 0; }
  void start() { started = clockMs; running = true; }
  bool isRunning() const { return running; }
  unsigned long elapsed() const { return (running ? clockMs - started : stopped) / 1000; }
} stopWatch;

constexpr int OVER_WEIGHT = 1500;
constexpr int scaleStableInterval = 500;
constexpr int i_extraction_minimium_timer = 7;
float drsPourLastWeight, drsPourStableWeight, drsExtractionWeight;
unsigned long drsPourStableSince;
bool drsPourStable, drsUseDefaultDose, drsEspressoPrimeTarePending;
bool drsEspressoAwaitingDrop;
unsigned long drsEspressoCupTaredAt;
unsigned long t_extraction_begin, t_extraction_first_drop, t_extraction_last_drop, t_scale_stable;
float aWeight, f_displayedValue, f_weight_dose, f_flow_rate;
unsigned long t_ready_to_brew;
bool b_extraction, b_ready_to_brew, b_weight_quick_zero, b_tareByButton;
struct { bool active; } square_press_data, circle_press_data;
bool anyScaleButtonPressed() { return false; }
bool b_menu, b_calibration, b_ota, b_softSleep, b_bootTare, b_adc_recovery_active;
int drsBrewMode, i_decimal_precision = 1;
const DrsGuideRecipe *drsGuideActiveRecipe = nullptr;
uint32_t drsGuideRevision = 0;
DrsGuideRun drsGuideRun{};
float drsEspressoDose = 19.5f, drsPourDose = 16.0f;
uint8_t drsEspressoTargetRatio = 20;
bool drsEspressoTargetEnabled;
bool tareAccepted;
int tareRequests;
int emptyTareRequests;
int staleTareDiscards;
int modeWrites;
struct {
  struct {
    bool signalTimeout = false;
    unsigned long lastConversionTimestamp = 0;
    unsigned int validSamples = 1;
    unsigned int samplesInUse = 1;
  } info;
  auto getDebugInfo() const { return info; }
  void tareNoDelay() { ++emptyTareRequests; }
} scale;

bool drsActive = true;
bool hdsDrsIsActive() { return drsActive; }
struct { bool invalid; } scaleSignal;
bool chargingUiActive() { return false; }
void recordEnergyActivity() {}
struct { void println(const char*) {} } Serial;
bool tareScaleWhenAdcReady(const char*) { ++tareRequests; return tareAccepted; }
void consumeScaleTareStatus() { ++staleTareDiscards; }
bool hdsDrsStoreMode(int) { ++modeWrites; return false; }
bool hdsDrsStoreDose(int, float) { return true; }
bool b_wifiEnabled = true;
bool websocketHasClients() { return true; }
bool wsBroadcastHeapAvailable = true;
bool wsBroadcastHeapOk() { return wsBroadcastHeapAvailable; }
bool wsClientHeapOk() { return true; }
constexpr char FIRMWARE_VER[] = "host";
constexpr int WL_CONNECTED = 1;
struct { int status() const { return WL_CONNECTED; } } WiFi;
bool websocketIsCharging() { return false; }
unsigned long websocketRateForInterval(unsigned long interval) { return 1000 / interval; }
const char *websocketWifiModeName() { return "sta"; }
bool wifiCredentialsSaved() { return true; }
const char *wifiDeviceName() { return "host"; }
unsigned long weightWebsocketNotifyInterval = 100;
bool b_u8g2Sleep, b_websocketLowPowerEnabled, b_websocketEventsEnabled,
  b_wifiOnBoot, b_ble_enabled, deviceConnected, b_btnFuncWhileConnected, b_requireHeartBeat,
  b_autoSleep, b_quickBoot, b_timeOnTop;
WS_READINGS
WebsocketReadings readWebsocketReadings() { return {f_displayedValue, 4.1f, 0.05f, 100, false, 0}; }
volatile std::atomic<bool> drsApiBle{false};

class AsyncWebSocketClient {
public:
  std::string frame;
  template <typename... Args>
  void printf(const char *format, Args... args) {
    char body[2048];
    const int size = snprintf(body, sizeof(body), format, args...);
    assert(size > 0 && static_cast<size_t>(size) < sizeof(body));
    frame.assign(body, size);
  }
} statusBroadcast;
void sendWebsocketStatus(AsyncWebSocketClient *client, const char *status);

struct Websocket {
  std::string frame;
  void textAll(const char *data, size_t size) { frame.assign(data, size); }
  template <typename... Args>
  void printfAll(Args... args) { statusBroadcast.printf(args...); }
} websocket;
"""

SCENARIOS = r"""
bool sample(unsigned long now, float weight, bool squarePressSampling = false) {
  clockMs = now;
  scale.info.lastConversionTimestamp = now;
  square_press_data.active = squarePressSampling;
  return sampleFromScale(weight);
}

DrsStatusSnapshot snapshot() {
  hdsDrsRefreshSnapshots();
  return hdsDrsReadSnapshot();
}

void testEspressoRearm(bool liftBeforeReset) {
  hdsDrsExitExtraction();
  drsBrewMode = 1;
  clockMs += 1000;
  const auto start = clockMs;
  hdsDrsEnterExtraction();
  hdsDrsApplyEspressoPrimeTare();
  hdsDrsOnTareComplete(false);
  hdsDrsResetForNextShot();
  assert(b_ready_to_brew);
  sample(start + 500, 60.0f);
  assert(sample(start + 1000, 60.0f));
  hdsDrsOnTareComplete(true);
  sample(start + 1500, 1.0f);
  sample(start + 2000, 38.0f);
  hdsDrsTimerStop();
  assert(drsBrewResult.valid && drsBrewResult.weight == 38.0f);
  const int emptyTares = emptyTareRequests;
  if (liftBeforeReset) {
    sample(start + 2200, -60.0f);
    sample(start + 2500, -60.0f);
    sample(start + 2800, -60.0f);
    assert(drsBrewResult.valid && emptyTareRequests == emptyTares);
  }
  hdsDrsResetForNextShot();
  assert(!drsBrewResult.valid && !b_ready_to_brew && drsEspressoRearm.waiting);
  const int cupTares = tareRequests;
  if (liftBeforeReset) {
    sample(start + 2900, -60.0f);
    sample(start + 3150, -60.0f);
    assert(emptyTareRequests == emptyTares);
    sample(start + 3400, -60.0f);
  } else {
    sample(start + 2900, 38.0f);
    sample(start + 3150, 38.0f);
    sample(start + 3400, 38.0f);
    sample(start + 3500, -57.0f);
    sample(start + 3750, -57.0f);
    sample(start + 4000, -57.0f);
    assert(emptyTareRequests == emptyTares && tareRequests == cupTares);
    sample(start + 4100, -60.0f);
    sample(start + 4650, -60.0f);
    sample(start + 4900, -60.0f);
    assert(emptyTareRequests == emptyTares);
    scale.info.validSamples = 0;
    sample(start + 5150, -60.0f);
    assert(emptyTareRequests == emptyTares && !b_ready_to_brew);
    scale.info.validSamples = 1;
    sample(start + 5250, -59.0f);
  }
  assert(emptyTareRequests == emptyTares + 1 && !b_ready_to_brew);
  hdsDrsOnTareComplete(false);
  assert(b_ready_to_brew && !drsEspressoRearm.waiting && !stopWatch.isRunning());
  sample(clockMs + 500, 70.0f);
  assert(sample(clockMs + 500, 70.0f) && tareRequests == cupTares + 1);
  hdsDrsOnTareComplete(true);
  assert(!stopWatch.isRunning() && drsEspressoAwaitingDrop && snapshot().start == DrsBrewStartPhase::AwaitingDrop);
}

void testBrewStart(int mode) {
  hdsDrsExitExtraction();
  assert(hdsDrsSetMode(mode, false));
  const float dose = mode ? drsEspressoDose : drsPourDose;
  const float minimum = mode ? HDS_DRS_MIN_BREW_GAIN_G : HDS_DRS_POUR_START_MIN_G;
  const auto waiting = mode ? DrsBrewStartPhase::AwaitingDrop : DrsBrewStartPhase::AwaitingWater;
  const auto begin = clockMs + 1000;
  f_displayedValue = 400.0f;
  const int requests = tareRequests;

  scaleTimer();
  assert(b_extraction && drsUseDefaultDose && f_weight_dose == dose && !drsEspressoPrimeTarePending);
  assert(hdsDrsBrewStartBusy() && snapshot().start == DrsBrewStartPhase::Taring && !stopWatch.isRunning());
  hdsDrsTimerStart();
  assert(!stopWatch.isRunning() && hdsDrsBrewStartBusy());
  hdsDrsTimerStop();
  hdsDrsServiceRecipeStart();
  assert(tareRequests == requests && !hdsDrsBrewStartBusy());

  hdsDrsRequestBrewStart();
  hdsDrsApplyEspressoPrimeTare();
  hdsDrsServiceRecipeStart();
  hdsDrsServiceRecipeStart();
  assert(tareRequests == requests + 1 && !stopWatch.isRunning() && !hdsDrsSetMode(!mode, false));
  hdsDrsTimerStop();
  assert(hdsDrsSetMode(!mode, false) && !drsEspressoPrimeTarePending);
  hdsDrsOnTareComplete(false);
  sample(begin + 5000, minimum + 1.0f);
  sample(begin + 5100, minimum + 1.0f);
  assert(snapshot().start == DrsBrewStartPhase::Idle && !b_ready_to_brew && !stopWatch.isRunning());
  assert(hdsDrsSetMode(mode, false) && !drsEspressoPrimeTarePending);

  hdsDrsRequestBrewStart();
  hdsDrsServiceRecipeStart();
  hdsDrsOnTareComplete(false);
  assert(tareRequests == requests + 2 && snapshot().start == waiting && !stopWatch.isRunning() && !stopWatch.elapsed());
  hdsDrsTimerStart();
  assert(!stopWatch.isRunning() && snapshot().start == waiting);
  hdsDrsTimerStop();
  sample(begin + 5200, minimum);
  sample(begin + 5300, minimum);
  assert(snapshot().start == DrsBrewStartPhase::Idle && !stopWatch.isRunning());

  hdsDrsRequestBrewStart();
  hdsDrsServiceRecipeStart();
  sample(begin + 5500, 60.0f);
  const auto taredAt = clockMs;
  hdsDrsOnTareComplete(false);
  assert(tareRequests == requests + 3 && snapshot().start == waiting && !hdsDrsSetMode(!mode, false));
  sample(taredAt + 25, -5.0f);
  sample(taredAt + 75, -100.0f);
  assert(snapshot().start == waiting && !stopWatch.isRunning());
  sample(taredAt + 100, minimum, true);
  sample(taredAt + 200, minimum);
  sample(taredAt + 200, minimum);
  assert(snapshot().start == waiting && !stopWatch.isRunning());
  sample(taredAt + 300, minimum);
  if (!mode) {
    assert(!stopWatch.isRunning());
    sample(taredAt + 450, minimum);
    sample(taredAt + 600, minimum);
  }
  assert(snapshot().start == DrsBrewStartPhase::Idle && stopWatch.isRunning() && !stopWatch.elapsed());
  assert(!hdsDrsSetMode(!mode, false) && drsBrewCapture.hasDrink && drsBrewCapture.dose == dose);
  if (mode) {
    assert(snapshot().firstDropMs == 300 && snapshot().shotTiming.timerStartMs == 300);
    assert(drsEspressoRearm.cupWeight == 60.0f);
  }
  sample(clockMs + 250, 10.0f);
  const float peak = drsBrewCapture.peakFlow;
  assert(peak > 0.0f);
  sample(clockMs + 100, 40.0f, true);
  const auto held = snapshot();
  assert(!held.shotTiming.sampleValid && held.flow == 0.0f && held.weight == 10.0f);
  sendWebsocketWeightAll(40.0f, clockMs);
  assert(websocket.frame.find("\"sample_ms\":null") != std::string::npos);
  scaleTimer();
  assert(drsBrewResult.valid && drsBrewResult.weight == 10.0f && drsBrewResult.peakFlow == peak);
  hdsDrsRequestBrewStart();
  assert(!drsBrewResult.valid && snapshot().start == DrsBrewStartPhase::Taring);
  hdsDrsExitExtraction();
  if (!mode) {
    f_displayedValue = 18.0f;
    hdsDrsEnterExtraction();
    assert(!drsUseDefaultDose && f_weight_dose == 18.0f);
    hdsDrsRequestBrewStart();
    assert(f_weight_dose == 18.0f && snapshot().start == DrsBrewStartPhase::Taring);
    hdsDrsExitExtraction();
  }
}

#include "test_hds_drs_guide_scenarios.h"

void testAdcStartFailure(int mode, bool guided, bool heapAvailable = true) {
  hdsDrsExitExtraction();
  assert(hdsDrsSetMode(mode, false));
  const DrsGuideRecipe recipe{"Failure", 150, 1, DrsGuideTiming::Time, {{500, 10, 10, ""}}};
  drsGuideActiveRecipe = guided ? &recipe : nullptr;
  f_displayedValue = 400.0f;
  tareAccepted = true;
  scaleTimer();
  hdsDrsServiceRecipeStart();
  hdsDrsOnTareComplete(false);
  const auto armed = snapshot();
  const auto expected = mode ? DrsBrewStartPhase::AwaitingDrop : DrsBrewStartPhase::AwaitingWater;
  assert(armed.start == expected && !armed.timerRunning);
  if (mode) assert(armed.shotPhase == DrsShotPhase::Waiting && armed.shotTiming.id);

  statusBroadcast.frame.clear();
  websocket.frame.clear();
  wsBroadcastHeapAvailable = heapAvailable;
  b_adc_recovery_active = true;
  hdsDrsCheckRecipeStart(clockMs);
  const auto failed = hdsDrsReadSnapshot();
  assert(failed.start == DrsBrewStartPhase::TareFailed && !failed.timerRunning);
  assert(failed.shotPhase == DrsShotPhase::Idle && !failed.shotTiming.id && !failed.shotTiming.sampleValid);
  assert(websocket.frame.empty());
  if (heapAvailable) {
    const auto &frame = statusBroadcast.frame;
    assert(frame.find("\"type\":\"status\"") != std::string::npos);
    assert(frame.find("\"drs_start\":\"tare_failed\"") != std::string::npos);
    assert(frame.find("\"drs_shot\":{\"id\":0,\"phase\":0") != std::string::npos);
    if (guided) assert(frame.find("\"phase\":\"tare_failed\"") != std::string::npos);
  } else {
    assert(statusBroadcast.frame.empty());
    AsyncWebSocketClient client;
    sendWebsocketStatus(&client, "ok");
    assert(client.frame.find("\"drs_start\":\"tare_failed\"") != std::string::npos);
  }
  statusBroadcast.frame.clear();
  hdsDrsCheckRecipeStart(clockMs);
  assert(statusBroadcast.frame.empty());
  wsBroadcastHeapAvailable = true;
  b_adc_recovery_active = false;
  hdsDrsExitExtraction();
  drsGuideActiveRecipe = nullptr;
}

int main() {
  testFlowTiming();
  testGuidePaceJson();
  f_displayedValue = 118.0f;
  hdsDrsRefreshSnapshots();
  assert(snapshot().weight == 118.0f);
  f_displayedValue = 18.0f;
  hdsDrsEnterExtraction();
  assert(b_extraction && f_weight_dose == 18.0f);
  hdsDrsOnTareComplete(false);
  confirmTestPour(3200);
  sample(4700, 2.0f);
  sample(5000, 100.0f);
  sample(6100, 100.0f);
  drsUi.confirming = true;
  sample(6150, -35.0f);
  assert(stopWatch.isRunning() && !drsBrewResult.valid);
  drsUi.confirming = false;
  sample(6200, -35.0f);
  assert(!stopWatch.isRunning());
  assert(drsBrewResult.valid && drsBrewResult.weight == 100.0f);
  assert(snapshot().shotPhase == DrsShotPhase::Finished && !snapshot().firstDropSeen);
  char target[72];
  assert(std::string(websocketDrsTarget(target, snapshot())) == ",\"target_g\":null,\"target_min_g\":null");
  assert(f_displayedValue == 18.0f);

  hdsDrsOnTareComplete(false);
  hdsDrsTimerStart();
  hdsDrsTimerStop();
  assert(!drsBrewResult.valid);
  sample(10000, 5.0f);
  assert(!stopWatch.isRunning());

  hdsDrsExitExtraction();
  f_displayedValue = 0.0f;
  hdsDrsEnterExtraction();
  assert(f_weight_dose == 16.0f);
  assert(!hdsDrsSetMode(1) && drsBrewMode == 0);
  assert(hdsDrsSetMode(1, false) && f_weight_dose == 19.5f);
  assert(!drsEspressoPrimeTarePending && hdsDrsSetMode(0, false));
  hdsDrsApplyEspressoPrimeTare();
  assert(tareRequests == 0 && !drsEspressoPrimeTarePending);
  assert(hdsDrsSetMode(1, false));
  hdsDrsExitExtraction();
  hdsDrsApplyEspressoPrimeTare();
  assert(tareRequests == 0 && !drsEspressoPrimeTarePending);
  hdsDrsEnterExtraction();
  hdsDrsPrepareManualTare();
  hdsDrsApplyEspressoPrimeTare();
  assert(tareRequests == 0 && !drsEspressoPrimeTarePending);
  hdsDrsExitExtraction();
  hdsDrsEnterExtraction();
  tareAccepted = true;
  hdsDrsApplyEspressoPrimeTare();
  assert(tareRequests == 1 && !stopWatch.isRunning());
  hdsDrsOnTareComplete(false);
  tareAccepted = false;
  sample(10500, 40.0f);
  assert(!sample(11000, 40.0f) && tareRequests == 2);
  assert(!stopWatch.isRunning());
  tareAccepted = true;
  assert(sample(11500, 40.0f) && tareRequests == 3);
  assert(!stopWatch.isRunning());
  hdsDrsOnTareComplete(true);
  assert(!stopWatch.isRunning() && drsExtractionWeight == 0.0f);
  assert(drsEspressoAwaitingDrop && drsEspressoCupTaredAt == 11500 && t_extraction_begin == 0);
  const auto afterCupTare = snapshot();
  assert(afterCupTare.shotPhase == DrsShotPhase::Waiting && afterCupTare.shotTiming.id);
  assert(!afterCupTare.shotTiming.timerStarted && afterCupTare.shotTiming.timerStartMs == 0);
  assert(!afterCupTare.firstDropSeen && !afterCupTare.shotTiming.sampleValid);
  sample(12000, 0.3f);
  assert(snapshot().shotTiming.sampleMs == 12000 && snapshot().shotTiming.sampleValid);
  sample(12500, 0.6f);
  assert(t_extraction_first_drop == 12500 && stopWatch.isRunning());
  const auto afterDrop = snapshot();
  assert(afterDrop.shotPhase == DrsShotPhase::Brewing && afterDrop.firstDropSeen);
  assert(afterDrop.firstDropMs == 1000 && afterDrop.shotTiming.id == afterCupTare.shotTiming.id);
  sample(13000, 0.6f);
  sample(19499, 0.6f);
  assert(stopWatch.isRunning());
  sample(19999, 0.6f);
  assert(!stopWatch.isRunning());

  clockMs = 22000;
  hdsDrsOnTareComplete(true);
  assert(!drsBrewResult.valid);
  for (unsigned long dt = 100; dt <= 4500; dt += 100) {
    sample(22000 + dt, dt * 0.002f);
    if (dt >= 900) assert(std::fabs(f_flow_rate - 2.0f) < 0.001f);
  }
  sample(26600, 8.8f);
  drsUi.confirming = true;
  sample(26650, -50.0f);
  assert(stopWatch.isRunning() && !drsBrewResult.valid);
  drsUi.confirming = false;
  sample(26700, -50.0f);
  assert(!stopWatch.isRunning() && drsBrewResult.valid && drsBrewResult.seconds == 4);
  assert(std::fabs(drsBrewResult.weight - 8.8f) < 0.001f);
  assert(std::fabs(drsBrewResult.ratio - 8.8f / 19.5f) < 0.001f);
  assert(std::fabs(drsBrewResult.averageFlow - 2.0f) < 0.001f);
  assert(std::fabs(drsBrewResult.peakFlow - 2.0f) < 0.001f);
  sample(26800, 30.0f);
  hdsDrsTimerStop();
  assert(drsBrewResult.weight == 8.8f && f_flow_rate == 0.0f);
  const auto afterLift = snapshot();
  assert(afterLift.shotPhase == DrsShotPhase::Finished && !afterLift.shotTiming.sampleValid);
  assert(afterLift.result.weight == drsBrewResult.weight && afterLift.result.seconds == drsBrewResult.seconds);
  hdsDrsPrepareManualTare();
  hdsDrsOnTareComplete(false);
  assert(!drsBrewResult.valid && f_flow_rate == 0.0f);

  clockMs = 28000;
  hdsDrsOnTareComplete(true);
  for (unsigned long dt = 100; dt <= 15000; dt += 100) {
    sample(28000 + dt, dt * 0.00012f);
  }
  assert(stopWatch.isRunning() && std::fabs(f_flow_rate - 0.12f) < 0.001f);
  sample(44000, 8.0f);
  assert(f_flow_rate == 0.0f);
  hdsDrsTimerStop();
  assert(drsBrewResult.valid && drsBrewResult.peakFlow < 0.2f);

  hdsDrsOnTareComplete(true);
  sample(44100, 0.2f);
  hdsDrsTimerStop();
  assert(!drsBrewResult.valid);
  hdsDrsOnTareComplete(true);
  sample(44200, 1.0f);
  hdsDrsPrepareManualTare();
  assert(!drsBrewResult.valid);

  hdsDrsSetMode(0, false);
  hdsDrsOnTareComplete(false);
  hdsDrsTimerStart();
  for (unsigned long dt = 100; dt <= 500; dt += 100) sample(44200 + dt, dt * 0.02f);
  assert(std::fabs(f_flow_rate - 20.0f) < 0.001f);
  hdsDrsExitExtraction();
  assert(!drsBrewResult.valid);

  hdsDrsSetMode(1, false);
  hdsDrsEnterExtraction();
  hdsDrsApplyEspressoPrimeTare();
  hdsDrsOnTareComplete(true);
  sample(44900, 34.0f);
  assert(hdsDrsTargetState() == DrsTargetState::None);
  drsEspressoTargetEnabled = true;
  f_weight_dose = 18.0f;
  hdsDrsOnTareComplete(true);
  drsEspressoTargetEnabled = false;
  f_weight_dose = 25.0f;
  sample(45000, 33.99f);
  assert(hdsDrsTargetState() == DrsTargetState::None);
  sample(45100, 34.0f);
  assert(hdsDrsTargetState() == DrsTargetState::Near);
  assert(std::string(websocketDrsTarget(target, snapshot())) == ",\"target_g\":36.0,\"target_min_g\":34.0");
  sample(45200, 35.99f);
  assert(hdsDrsTargetState() == DrsTargetState::Near);
  sample(45300, 36.0f);
  assert(hdsDrsTargetState() == DrsTargetState::Reached && stopWatch.isRunning());
  sample(45400, 38.0f);
  hdsDrsTimerStop();
  assert(hdsDrsTargetState() == DrsTargetState::None);
  assert(drsBrewResult.valid && drsBrewResult.weight == 38.0f);
  assert(std::fabs(drsBrewResult.ratio - 38.0f / 18.0f) < 0.001f);
  char result[192];
  assert(std::string(websocketDrsResult(result, snapshot().result, snapshot().precision)).find("\"weight_g\":38.0,") == 1);
  i_decimal_precision = 2;
  assert(std::string(websocketDrsResult(result, snapshot().result, snapshot().precision)).find("\"weight_g\":38.00,") == 1);
  assert(std::string(websocketDrsTarget(target, snapshot())) == ",\"target_g\":36.00,\"target_min_g\":34.00");

  clockMs = 46000;
  const int requestsBeforeArming = tareRequests;
  hdsDrsOnTareComplete(true);
  assert(drsEspressoAwaitingDrop && !stopWatch.isRunning() && !drsBrewResult.valid);
  const auto beforeDropTimer = snapshot();
  assert(beforeDropTimer.shotPhase == DrsShotPhase::Waiting && !beforeDropTimer.shotTiming.timerStarted);
  assert(std::string(websocketDrsTarget(target, beforeDropTimer)) == ",\"target_g\":null,\"target_min_g\":null");
  sample(47800, 0.49f);
  assert(drsEspressoAwaitingDrop && !stopWatch.isRunning() && tareRequests == requestsBeforeArming);
  millisStep = 1;
  sample(48000, 0.5f);
  millisStep = 0;
  assert(!drsEspressoAwaitingDrop && stopWatch.isRunning() && stopWatch.elapsed() == 0);
  assert(t_extraction_begin == 48000 && t_extraction_first_drop == 48000);
  assert(t_extraction_first_drop - drsEspressoCupTaredAt == 2000);
  const auto dropTimer = snapshot();
  assert(dropTimer.shotTiming.id == beforeDropTimer.shotTiming.id);
  assert(dropTimer.shotTiming.timerStartMs == 2000 && dropTimer.firstDropMs == 2000);
  assert(dropTimer.shotTiming.sampleMs == 48000);
  sample(48200, 2.0f);
  sample(48300, 1.0f);
  sample(48700, 1.0f);
  sample(48800, -50.0f);
  assert(drsBrewResult.valid && drsBrewResult.weight == 1.0f);

  hdsDrsOnTareComplete(true);
  sample(48900, -50.0f);
  assert(!drsEspressoAwaitingDrop && !stopWatch.isRunning() && !drsBrewResult.valid);
  sample(49000, 1.0f);
  assert(!stopWatch.isRunning() && !drsBrewResult.valid);

  hdsDrsOnTareComplete(true);
  hdsDrsTimerStop();
  assert(!drsEspressoAwaitingDrop && !drsBrewResult.valid);
  hdsDrsOnTareComplete(true);
  sample(49100, 0.2f);
  hdsDrsTimerStart();
  assert(stopWatch.isRunning() && t_extraction_begin == 49100);
  sample(50000, 0.5f);
  assert(t_extraction_first_drop - drsEspressoCupTaredAt == 1000);
  hdsDrsTimerReset();
  assert(!drsEspressoAwaitingDrop && !drsBrewResult.valid);
  assert(snapshot().shotPhase == DrsShotPhase::Idle && snapshot().shotTiming.id == 0);
  assert(std::string(websocketDrsTarget(target, snapshot())) == ",\"target_g\":null,\"target_min_g\":null");

  drsShotSequence = UINT32_MAX - 1;
  clockMs = UINT32_MAX - 1000;
  hdsDrsOnTareComplete(true);
  sample(UINT32_MAX, 1.0f);
  const auto wrap = snapshot();
  assert(wrap.firstDropMs == 1000 && wrap.shotTiming.id == UINT32_MAX && wrap.shotTiming.sampleValid);
  sendWebsocketWeightAll(-1500.0f, UINT32_MAX);
  assert(websocket.frame.find("\"grams\":-1500.00,\"ms\":4294967295") != std::string::npos);
  assert(websocket.frame.find("\"shot_id\":4294967295,\"phase\":2,\"sample_ms\":4294967295") != std::string::npos);
  clockMs = 0;
  hdsDrsOnTareComplete(true);
  sample(0, 0.0f);
  assert(snapshot().shotTiming.id == 1 && snapshot().shotTiming.sampleValid);
  sendWebsocketWeightAll(0.0f, 0);
  assert(websocket.frame.find("\"sample_ms\":0") != std::string::npos);

  testEspressoRearm(false);
  testEspressoRearm(true);
  hdsDrsResetForNextShot();
  hdsDrsTimerStart();
  assert(stopWatch.isRunning() && !drsEspressoRearm.waiting);
  hdsDrsPrepareManualTare();
  hdsDrsOnTareComplete(false);
  hdsDrsTimerStart();
  hdsDrsResetForNextShot();
  assert(!stopWatch.isRunning() && !b_ready_to_brew && !drsEspressoRearm.waiting);
  assert(hdsDrsSetMode(0, false));
  hdsDrsOnTareComplete(false);
  hdsDrsResetForNextShot();
  assert(!b_ready_to_brew && !drsEspressoRearm.waiting);
  assert(!hdsDrsSelectedRecipe());
  const DrsGuideRecipe recipe{"V60", 150, 2, DrsGuideTiming::Weight, {{500, 0, 0, ""}, {0, 30, 0, ""}}};
  drsGuideActiveRecipe = &recipe;
  assert(hdsDrsSelectedRecipe() == &recipe);
  assert(hdsDrsSetMode(1, false) && !hdsDrsSelectedRecipe());
  assert(hdsDrsSetMode(0, false) && hdsDrsSelectedRecipe() == &recipe);
  hdsDrsOnTareComplete(false);
  clockMs += 4000;
  sample(clockMs, 2.0f);
  assert(!stopWatch.isRunning());
  sample(clockMs + 100, 0.0f);
  scaleTimerLegacy();
  hdsDrsServiceRecipeStart();
  assert(!stopWatch.isRunning() && drsRecipeStart == DrsRecipeStart::AwaitingWater);
  confirmTestPour(clockMs + 100);
  assert(stopWatch.isRunning() && drsGuideRun.phase == DrsGuidePhase::Pour && f_weight_dose == 15.0f);
  sample(clockMs + 100, 50.1f);
  sample(clockMs + 100, 50.2f);
  assert(drsGuideRun.phase == DrsGuidePhase::Hold);
  hdsDrsPrepareManualTare();
  assert(!stopWatch.isRunning() && drsGuideRun.phase == DrsGuidePhase::Idle);
  drsGuideActiveRecipe = nullptr;
  hdsDrsOnTareComplete(false);
  clockMs += 4000;
  confirmTestPour(clockMs);
  assert(stopWatch.isRunning() && drsGuideRun.phase == DrsGuidePhase::Idle);
  testRecipeStart();
  testKasuyaFirstPour();
  testBrewStart(0);
  testBrewStart(1);
  testEspressoProfile();
  testAdcStartFailure(0, true);
  testAdcStartFailure(0, false);
  testAdcStartFailure(1, false);
  testAdcStartFailure(1, false, false);

  for (const bool modernStart : {false, true}) {
    hdsDrsExitExtraction();
    assert(hdsDrsSetMode(0, false));
    drsPourDose = 16.0f;
    f_displayedValue = 0.0f;
    hdsDrsEnterExtraction(false);
    hdsDrsTimerStart();
    drsBrewCapture.hasDrink = true;
    drsBrewCapture.lastWeight = drsExtractionWeight = 32.0f;
    hdsDrsTimerStop();
    assert(hdsDrsSetModeDose(0, 20.0f) && drsPourDose == 20.0f);
    const auto held = snapshot();
    assert(held.shotPhase == DrsShotPhase::Finished && held.result.valid && held.result.ratio == 2.0f);
    assert(held.dose == 16.0f && held.shotDose == 16.0f && held.ratio == 2.0f);

    if (modernStart) {
      hdsDrsRequestBrewStart();
      assert(!drsBrewResult.valid && f_weight_dose == 20.0f);
      tareAccepted = true;
      hdsDrsServiceRecipeStart();
      hdsDrsOnTareComplete(false);
      hdsDrsStartClock(clockMs);
    } else {
      hdsDrsTimerStart();
    }
    assert(stopWatch.isRunning() && drsBrewCapture.dose == 20.0f);
  }

  hdsDrsExitExtraction();
  const DrsGuideRecipe minimumDose{"Tiny dose", 1, 1, DrsGuideTiming::Time, {{100, 20, 20, ""}}};
  assert(drsGuideRecipeValid(minimumDose));
  drsGuideActiveRecipe = &minimumDose;
  hdsDrsRequestBrewStart();
  hdsDrsServiceRecipeStart();
  hdsDrsOnTareComplete(false);
  hdsDrsStartClock(clockMs);
  sample(clockMs + 100, 10.0f);
  assert(std::fabs(snapshot().ratio - 100.0f) < 0.001f);
  hdsDrsTimerStop();
  assert(drsBrewResult.valid && std::fabs(drsBrewResult.ratio - 100.0f) < 0.001f);

  hdsDrsExitExtraction();
  assert(hdsDrsSetMode(1, false));
  drsEspressoTargetEnabled = true;
  hdsDrsEnterExtraction(false);
  hdsDrsTimerStart();
  sample(clockMs + 250, 10.0f);
  hdsDrsTimerStop();
  const auto finished = snapshot();
  assert(finished.result.valid && finished.firstDropSeen && finished.firstDropMs == 250);
  hdsDrsExitExtraction(true);
  assert(!b_extraction && hdsDrsSetMode(0, false));
  i_decimal_precision = finished.precision == 2 ? 1 : 2;
  drsGuideRevision = 42;
  const auto retained = snapshot();
  assert(!retained.extraction && retained.mode == 0 && retained.shotMode == 1 && retained.result.valid);
  assert(retained.guide.phase == DrsGuideDisplayPhase::Setup && retained.guideRevision == 42);
  assert(retained.shotPhase == DrsShotPhase::Finished && retained.shotTiming.id == finished.shotTiming.id);
  assert(retained.firstDropSeen && retained.firstDropMs == finished.firstDropMs);
  assert(retained.shotDose == finished.shotDose && retained.shotTarget == finished.shotTarget && retained.precision == finished.precision);
  AsyncWebSocketClient client;
  sendWebsocketStatus(&client, "ok");
  assert(client.frame.find("\"drs_guide_revision\":42") != std::string::npos);
  assert(client.frame.find("\"phase\":3,\"mode\":1") != std::string::npos);
  assert(client.frame.find("\"first_drop_ms\":250") != std::string::npos);
  drsApiBle = true;
  sendWebsocketStatus(&client, "ok");
  assert(client.frame.find("drs") == std::string::npos && client.frame.find("grams") != std::string::npos);
  sendWebsocketWeightAll(0, clockMs);
  assert(websocket.frame.find("drs") == std::string::npos && websocket.frame.find("grams") != std::string::npos);
  drsApiBle = false;
  drsActive = false;
  snapshot();
  sendWebsocketWeightAll(12.5f, 123);
  assert(websocket.frame == "{\"grams\":12.50,\"ms\":123}");
  sendWebsocketStatus(&client, "ok");
  assert(client.frame.find("\"drs_enabled\":false") != std::string::npos);
  drsActive = true;
  snapshot();
  sendWebsocketWeightAll(0, clockMs);
  assert(websocket.frame.find("\"guide_revision\":42") != std::string::npos);
  assert(websocket.frame.find("\"shot_id\":" + std::to_string(finished.shotTiming.id) + ",\"phase\":3") != std::string::npos);
  hdsDrsRequestBrewStart();
  assert(snapshot().shotPhase == DrsShotPhase::Idle && !drsBrewResult.valid);
  testDrsSubscription();
  testBleDiagnostics();
  testPourLiftBeforeWater(false, false);
  testPourLiftBeforeWater(true, false);
  testPourLiftBeforeWater(false, true);
}
"""


def main():
    compiler = os.environ.get("CXX") or shutil.which("g++") or shutil.which("clang++")
    assert compiler, "g++ or clang++ required"
    header = (ROOT / "include" / "hds_drs.h").read_text(encoding="utf-8") + "\n" + (
        ROOT / "include" / "hds_drs_brew_start.h").read_text(encoding="utf-8")
    storage = (ROOT / "include" / "hds_drs_storage.h").read_text(encoding="utf-8")
    dose_valid = re.search(r"^inline bool hdsDrsDoseValid\(.*?^\}", storage, re.M | re.S).group()
    parameters = (ROOT / "include" / "parameter.h").read_text(encoding="utf-8")
    websocket = (ROOT / "include" / "websocket.h").read_text(encoding="utf-8")
    ble = (ROOT / "include" / "hds_drs_ble.h").read_text(encoding="utf-8")
    ble_transport = [
        '#include "test_hds_drs_ble.h"',
        re.search(r"^  void onSubscribe\(.*?^  \}", ble, re.M | re.S).group().replace(" override", ""),
        ble[ble.index("inline bool drsBleButtons"):ble.index("struct DrsJsonReader")],
        ble[ble.index("struct __attribute__((packed)) DrsFrame"):],
    ]
    main_source = (ROOT / "src" / "hds.ino").read_text(encoding="utf-8")
    square_timers = re.findall(r"^void scaleTimer(?:Legacy)?\(\) \{.*?^\}", main_source, re.M | re.S)
    assert len(square_timers) == 2
    sample_body = re.search(
        r"^      const bool brewButtonActive = .*?^      drsEspressoCupTareRequested = hdsDrsSample\([^\n]+;",
        main_source, re.M | re.S).group()
    scale_sample = ("bool sampleFromScale(float temperature_compensated) {\n"
                    f"  bool drsEspressoCupTareRequested;\n{sample_body}\n"
                    "  return drsEspressoCupTareRequested;\n}")
    definitions = re.search(r"^enum class DrsShotPhase.*?^volatile DrsStatusSnapshot drsStatusSnapshot\{\};",
                            parameters, re.M | re.S).group()
    recipe_start_state = re.search(r"^DrsRecipeStart drsRecipeStart.+\nunsigned long drsRecipeStartAt.+\nDrsGuideSignal.+", parameters, re.M).group()
    state = re.search(r"^struct DrsFlowWindow \{.*?^uint32_t drsShotSequence = 0;",
                      parameters, re.M | re.S).group()
    constants = re.findall(r"^constexpr .+ HDS_DRS_.+;$", header, re.M)
    functions = [
        re.search(rf"^inline [^(\n]+?\bhdsDrs{name}\(.*?^\}}", header, re.M | re.S).group()
        for name in FUNCTIONS
    ]
    wire_helpers = re.search(r"^template<size_t N>\ninline void websocketDrsEscapeGuideText.*?^constexpr size_t drsGuideJsonSize = \d+;",
                             websocket, re.M | re.S).group()
    status_macros = re.search(r"^#define HDS_DRS_WS_STATUS_JSON .*?(?=^#else)", websocket, re.M | re.S).group()
    wire_functions = [
        re.search(rf"^{signature}\([^;\n]*\) \{{.*?^\}}", websocket, re.M | re.S).group()
        for signature in ("inline const char \\*websocketDrsStart", "inline const char \\*websocketDrsMillis", "inline const char \\*websocketDrsResult",
                          "inline const char \\*websocketDrsTarget", "inline const char \\*websocketDrsGuide",
                          "void sendWebsocketStatus", "void sendWebsocketWeightAll")
    ]
    readings = re.search(r"^struct WebsocketReadings \{.*?^\};", parameters, re.M | re.S).group()
    source = "\n".join([GLOBALS.replace("WS_READINGS", readings), definitions, recipe_start_state, state, *constants, dose_valid, *functions, wire_helpers, status_macros, *wire_functions,
                        *square_timers, scale_sample, *ble_transport, SCENARIOS])
    with tempfile.TemporaryDirectory() as directory:
        binary = Path(directory) / "hds_drs_extraction.exe"
        subprocess.run(
            [compiler, "-std=c++17", "-Wall", "-Wextra", "-Werror", "-I", str(ROOT / "include"), "-I", str(ROOT / "tools"),
             "-x", "c++", "-", "-o", str(binary)],
            input=source, text=True, check=True,
        )
        subprocess.run([str(binary)], check=True)
        subprocess.run(
            [compiler, "-std=c++11", "-Wall", "-Wextra", "-Werror", "-I", str(ROOT / "include"),
             str(ROOT / "tools" / "test_hds_drs_guide.cpp"), "-o", str(binary)],
            check=True,
        )
        subprocess.run([str(binary)], check=True)
    print("hds-drs extraction runtime tests passed")


if __name__ == "__main__":
    main()
