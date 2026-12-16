import shutil
import subprocess
import tempfile
from pathlib import Path

from test_usb_text_actions_contract import block_after


ROOT = Path(__file__).resolve().parents[1]
PROTOCOL_HEADER = ROOT / "include" / "grinder_protocol.h"
RUNTIME_HEADER = ROOT / "include" / "grinder_runtime.h"
REARM_HEADER = ROOT / "include" / "grinder_runtime_rearm.h"
LOW_LATENCY_HEADER = ROOT / "include" / "grinder_runtime_low_latency.h"
TRANSPORT_HEADER = ROOT / "include" / "grinder_ble_transport.h"
ADAPTIVE_HEADER = ROOT / "include" / "grinder_adaptive_safety.h"
RUNTIME_ADAPTIVE_HEADER = ROOT / "include" / "grinder_runtime_adaptive.h"
PERSISTENCE_HEADER = ROOT / "include" / "grinder_settings_persistence.h"
MENU_HEADER = ROOT / "include" / "menu.h"
HDS_SOURCE = ROOT / "src" / "hds.ino"
POWER_HEADER = ROOT / "include" / "power.h"
PARAMETER_HEADER = ROOT / "include" / "parameter.h"
HOST_CONTRACT = ROOT / "tools" / "test_grinder_contract.cpp"


def source(path):
    return path.read_text(encoding="utf-8")


def assert_contains(path, text):
    assert text in source(path), f"{path} missing {text!r}"


def assert_not_contains(path, text):
    assert text not in source(path), f"{path} unexpectedly contains {text!r}"


def test_production_contract():
    assert HOST_CONTRACT.exists()
    compiler = next((shutil.which(name) for name in ("g++", "clang++") if shutil.which(name)), None)
    if compiler is None:
        print("native C++ grinder contract skipped: no host compiler")
        return
    with tempfile.TemporaryDirectory() as directory:
        executable = Path(directory) / "grinder_contract"
        subprocess.run(
            [compiler, "-std=c++11", "-I", str(ROOT / "include"), str(HOST_CONTRACT), "-o", str(executable)],
            check=True,
        )
        subprocess.run([str(executable)], check=True)


def test_start_settings_runtime_contract():
    compiler = shutil.which("g++") or shutil.which("clang++")
    assert compiler, "a host C++ compiler is required"
    harness = r'''
#include <cassert>
#include <cstdint>
#include <initializer_list>
#include "grinder_protocol.h"
enum State { GRINDER_STATE_CONNECTED, GRINDER_STATE_ARMED, GRINDER_STATE_ERROR };
enum Command { GRINDER_COMMAND_NONE, GRINDER_COMMAND_ON };
struct { float zeroMaxGrams, targetGrams = 15.0f, safetyMarginGrams = 2.0f, maxRateGps = 9.0f; } grinderSettings;
bool connected = true, offSucceeds = true;
int order = 0, offAt = 0, closeAt = 0, onCount = 0;
bool grinderBleConnected() { return connected; }
struct {
  State state = GRINDER_STATE_CONNECTED;
  Command pendingCommand = GRINDER_COMMAND_NONE;
  uint32_t lastCommandAt = 100;
  GrinderRecoveryState recovery = grinderRecoveryStart();
  bool resumeAfterRecovery = true;
  bool settingsDirty = false;
} grinderRuntime;
bool canOpen = false;
size_t written = 0;
float storedRate = grinderSettings.maxRateGps;
const char *notice = nullptr;
struct Preferences {
  bool begin(const char *ns, bool readOnly) { assert(!strcmp(ns, "grinder") && !readOnly); return canOpen; }
  size_t putFloat(const char *key, float value) {
    assert(canOpen && !strcmp(key, "max_rate"));
    if (written == sizeof(value)) storedRate = value;
    return written;
  }
  void end() {}
};
void grinderSaveSettings() { assert(false); }
#include "grinder_settings_persistence.h"
bool grinderEditNumber(const char*, float *value, float, float, const char*) { *value = 8.29f; return true; }
void grinderSetActionMessage(const char *message) { notice = message; }
void grinderMaxRateMenu() { @MAX_RATE_MENU@ }
struct Logger {
  void println(const char*) {}
  void printf(const char*, const char*) {}
} Serial;
uint32_t millis() { return 100; }
bool grinderSendOff() { offAt = ++order; return offSucceeds; }
void grinderCloseClient() { closeAt = ++order; connected = false; }
void grinderSetStatus(const char*) {}
void grinderSetState(State state) { grinderRuntime.state = state; }
bool grinderSendSimpleCommand(const char*, Command command) {
  ++onCount;
  grinderRuntime.pendingCommand = command;
  return true;
}
void grinderEnterError(const char *status) { @ERROR@ }
void grinderResetCutoffGuard() {}
void grinderStartFromZero() { @START@ }
int main() {
  for (bool open : {false, true}) {
    canOpen = open;
    for (size_t count : {size_t(0), size_t(1), sizeof(float)}) {
      written = count;
      grinderMaxRateMenu();
      const bool saved = open && count == sizeof(float);
      assert(notice && !strcmp(notice, saved ? "Max Rate Saved" : "Save Failed"));
      assert(grinderSettings.maxRateGps == (saved ? 8.3f : 9.0f));
      assert(storedRate == grinderSettings.maxRateGps);
    }
  }
  for (float zero : {20.0f, 13.0f, 1.0f}) {
    for (bool offSuccess : {false, true}) {
      grinderSettings.zeroMaxGrams = zero;
      grinderRuntime.state = GRINDER_STATE_CONNECTED;
      grinderRuntime.pendingCommand = GRINDER_COMMAND_NONE;
      grinderRuntime.resumeAfterRecovery = connected = true;
      offSucceeds = offSuccess;
      order = offAt = closeAt = onCount = 0;
      grinderStartFromZero();
      if (zero >= 13.0f) {
        assert(onCount == 0 && offAt > 0 && offAt < closeAt);
        assert(!connected && !grinderRuntime.resumeAfterRecovery);
        assert(grinderRuntime.state == GRINDER_STATE_ERROR);
      } else {
        assert(onCount == 1 && offAt == 0 && closeAt == 0 && connected);
        assert(grinderRuntime.state == GRINDER_STATE_ARMED);
      }
    }
  }
}
'''.replace("@ERROR@", block_after(source(RUNTIME_HEADER), "void grinderEnterError("))
    harness = harness.replace("@START@", block_after(source(REARM_HEADER), "void grinderStartFromZero("))
    harness = harness.replace("@MAX_RATE_MENU@", block_after(source(MENU_HEADER), "void grinderMaxRateMenu() {"))
    with tempfile.TemporaryDirectory() as directory:
        cpp, executable = Path(directory) / "armed.cpp", Path(directory) / "armed.exe"
        cpp.write_text(harness, encoding="utf-8")
        subprocess.run([compiler, "-std=c++11", "-I", str(ROOT / "include"),
                        str(cpp), "-o", str(executable)], check=True)
        subprocess.run([str(executable)], check=True)


def test_wrong_mac_runtime_contract():
    assert_contains(RUNTIME_HEADER, "if (!grinderResponseMatchesSelection(response))")
    assert_contains(RUNTIME_HEADER, 'grinderEnterError("wrong mac")')


def test_adaptive_safety_source_contracts():
    adaptive = source(ADAPTIVE_HEADER)
    runtime_adaptive = source(RUNTIME_ADAPTIVE_HEADER)
    rearm = source(REARM_HEADER)
    assert "GRINDER_ADAPTIVE_FINAL_DELAY_MS 1000" in adaptive
    assert "GRINDER_ADAPTIVE_FINAL_STABLE_MS 1500" in adaptive
    assert "GRINDER_ADAPTIVE_FINAL_STABLE_TOLERANCE_GRAMS 0.15f" in adaptive
    assert "GRINDER_ADAPTIVE_STALL_MS 2000" in adaptive
    assert "GRINDER_ADAPTIVE_MAX_POST_OFF_DROP_GRAMS 0.50f" in adaptive
    assert "weight + GRINDER_ADAPTIVE_MAX_POST_OFF_DROP_GRAMS < shot->finalWeight" in adaptive
    assert "now - shot->offAt >= GRINDER_ADAPTIVE_FINAL_DELAY_MS && now - shot->stableSinceAt >= GRINDER_ADAPTIVE_FINAL_STABLE_MS" in adaptive
    assert "shot->finalWeight < targetGrams && now - shot->lastIncreaseAt >= GRINDER_ADAPTIVE_STALL_MS" in adaptive
    assert "grinderAdaptiveSafetyCalculate" in adaptive
    assert "grinderAdaptiveSafetyRecord" in adaptive
    assert "grinderAdaptiveShotInvalidate" in adaptive
    assert "grinderAdaptiveShotMarkOff" in adaptive
    assert "GRINDER_ADAPTIVE_SKIP_POST_OFF_DROP" in adaptive
    assert "GRINDER_ADAPTIVE_SKIP_REMOVED" in adaptive
    assert "removed && !grinderRuntime.adaptiveShot.finalWeightLocked" in rearm
    assert "grinderInvalidateAdaptiveShot(GRINDER_ADAPTIVE_SKIP_REMOVED)" in rearm
    assert "grinderLearnAdaptiveSafetyIfReady();" in rearm
    assert "grinderLearnAdaptiveSafety();" in rearm
    assert "grinderSettings.maxRateGps" in runtime_adaptive
    assert "grinderMarkSettingsDirty();" in runtime_adaptive
    assert "grinderSaveSettings();" not in runtime_adaptive


def test_low_latency_cutoff_source_contracts():
    low_latency = source(LOW_LATENCY_HEADER)
    runtime = source(RUNTIME_HEADER)
    connection_loss_start = runtime.index("static inline void grinderCheckConnectionLoss")
    connection_loss_end = runtime.index("static inline void grinderTickArmed")
    connection_loss = runtime[connection_loss_start:connection_loss_end]
    disconnect_start = runtime.index("static inline void grinderDisconnectToFinding")
    disconnect_end = runtime.index("static inline bool grinderSendOff")
    disconnect = runtime[disconnect_start:disconnect_end]
    tare_requested_start = low_latency.index("static inline void grinderRuntimeNotifyTareRequested")
    tare_complete_start = low_latency.index("static inline void grinderRuntimeNotifyTareComplete")
    tare_complete_end = low_latency.index("static inline void grinderStartGrindCandidate")
    tare_requested = low_latency[tare_requested_start:tare_complete_start]
    tare_complete = low_latency[tare_complete_start:tare_complete_end]
    cutoff_start = low_latency.index("static inline void grinderTickGrindingCutoff")
    fresh_start = low_latency.index("static inline void grinderRuntimeFreshWeightTick")
    assert 'grinderSendCommand("!", 1, GRINDER_COMMAND_OFF)' in low_latency
    assert 'return grinderSendSimpleCommand("OFF", GRINDER_COMMAND_OFF);' in low_latency
    assert low_latency.index("grinderSendOff()", cutoff_start) < low_latency.index("[grinder] cutoff", cutoff_start)
    assert low_latency.index("grinderPlugConnectionStale(millis())", fresh_start) < low_latency.index("grinderTickGrindingCutoff(weight, sampleAt);", fresh_start)
    assert_contains(PROTOCOL_HEADER, "GRINDER_CUTOFF_ZERO_EXIT_PROTECTION_MS 1500")
    assert "GRINDER_CONFIRM_MIN_DURATION_MS 750" in low_latency
    assert "GRINDER_CONFIRM_MIN_RISE_GRAMS 1.0f" in low_latency
    assert "GRINDER_CONFIRM_MIN_POSITIVE_SAMPLES 3" in low_latency
    assert "grinderRuntime.tarePending" in low_latency
    assert "grinderRuntime.cutoffGuard.setupMassBlocked" in low_latency
    cutoff = low_latency[cutoff_start:fresh_start]
    blocked_start = cutoff.index("if (grinderRuntime.cutoffGuard.setupMassBlocked)")
    blocked_end = cutoff.index("grinderUpdateRate(weight, sampleAt)")
    blocked = cutoff[blocked_start:blocked_end]
    assert 'grinderSetStatus("tare cup")' not in cutoff
    assert "grinderZeroStable(weight)" in blocked
    assert "grinderResetCutoffGuard()" in blocked
    assert 'grinderSetStatus("ready")' in blocked
    assert "grinderSendOff()" not in blocked
    assert "grinderRiseExceedsRate(rise, grinderSettings.maxRateGps, duration)" in low_latency[:cutoff_start]
    assert "grinderRuntime.grindConfirmed = true" in low_latency
    assert "grinderWeightInPositiveDoseRange(weight)" in low_latency
    assert "grinderCutoffShouldStop" in low_latency
    observe = block_after(low_latency, "bool grinderObserveCutoff(")
    assert "grinderSettings.maxRateGps" in observe
    assert "grinderObserveCutoff(weight, sampleAt, cutoff)" in cutoff
    assert "grinderRuntime.userTareComplete" not in low_latency[cutoff_start:fresh_start]
    assert 'grinderSetStatus("ready");' in runtime
    assert low_latency.index('grinderSetStatus("grinding");') > low_latency.index("grinderRuntime.grindConfirmed = true")
    assert "grinderCutoffGrams(grinderSettings.targetGrams, grinderSettings.safetyMarginGrams)" in low_latency
    assert "now - grinderRuntime.lastCommandAt >= 150" in runtime
    assert 'grinderSetStatus("lost plug")' in connection_loss
    assert "grinderSendOff();" in connection_loss
    assert "grinderDisconnectToFinding(grinderRuntime.lastCommandAt, GRINDER_RUNTIME_RECOVERY_DELAY_MS);" in connection_loss
    assert_contains(PROTOCOL_HEADER, "GRINDER_RUNTIME_RECOVERY_DELAY_MS 2250")
    assert_contains(PROTOCOL_HEADER, "GRINDER_RUNTIME_BUSY_BACKOFF_MS 500")
    assert_contains(PROTOCOL_HEADER, "GRINDER_RUNTIME_BUSY_FAST_RETRIES 2")
    assert_contains(PROTOCOL_HEADER, "GRINDER_RUNTIME_BUSY_RETRY_INTERVAL_MS 10000")
    assert_contains(RUNTIME_HEADER, 'grinderSetStatus("plug busy")')
    assert_contains(RUNTIME_HEADER, "grinderDisconnectToFinding(grinderRuntime.lastRxAt, retryDelayMs);")
    assert "grinderRuntime.userTareComplete = false;" not in disconnect
    assert "grinderRuntime.recovery = grinderRecoveryStart();" in connection_loss
    assert "grinderRuntime.resumeAfterRecovery = grinderRuntime.userTareComplete;" in connection_loss
    assert_contains(RUNTIME_HEADER, "if (grinderRuntime.recovery.active)")
    assert_contains(RUNTIME_HEADER, "grinderRecoveryBusyDelay(grinderRuntime.recovery)")
    assert_contains(RUNTIME_HEADER, "grinderRuntime.recovery = grinderRecoveryComplete();")
    assert_contains(RUNTIME_HEADER, "grinderRuntime.resumeAfterRecovery = false;")
    assert_contains(RUNTIME_HEADER, "static inline void grinderWaitAfterRecovery()")
    assert_contains(RUNTIME_HEADER, "grinderRuntime.removalSeen ? GRINDER_STATE_AWAIT_ZERO : GRINDER_STATE_AWAIT_REMOVAL")
    assert 'grinderEnterError("lost plug")' not in runtime
    assert 'grinderEnterError("lost plug")' not in low_latency
    assert "grinderCheckConnectionLoss();" in low_latency[fresh_start:]
    assert "GRINDER_HEARTBEAT_INTERVAL_MS 500" in source(PROTOCOL_HEADER)
    assert "GRINDER_HEARTBEAT_RESPONSE_TIMEOUT_MS 500" in source(PROTOCOL_HEADER)
    assert "GRINDER_HEARTBEAT_MAX_MISSES 3" in source(PROTOCOL_HEADER)
    assert "GRINDER_HEARTBEAT_MAX_SILENCE_MS 1750" in source(PROTOCOL_HEADER)
    assert "grinderRuntime.pendingCommand = GRINDER_COMMAND_NONE;" in connection_loss
    assert "grinderRuntime.missedPingResponses++;" in connection_loss
    assert "grinderRuntime.state == GRINDER_STATE_ERROR" in tare_requested
    assert 'grinderSetStatus("armed");' in tare_complete
    assert 'grinderSetStatus("plug wait");' in tare_complete


def test_pending_command_timeouts_source_contracts():
    runtime = source(RUNTIME_HEADER)
    armed_start = runtime.index("static inline void grinderTickArmed")
    stopping_start = runtime.index("static inline void grinderTickStopping")
    rearm_start = runtime.index('#include "grinder_runtime_rearm.h"')
    armed = runtime[armed_start:stopping_start]
    stopping = runtime[stopping_start:rearm_start]
    assert "grinderRuntime.pendingCommand == GRINDER_COMMAND_ON" in armed
    assert 'grinderEnterError("on timeout")' in armed
    assert "grinderSendSimpleCommand" not in armed
    assert "now - grinderRuntime.stateEnteredAt > 2500" in stopping
    assert "now - grinderRuntime.lastCommandAt >= 150" in stopping
    assert stopping.index("stateEnteredAt > 2500") < stopping.index("grinderSendOff();")


def test_weight_and_loop_source_order():
    hds = source(HDS_SOURCE)
    assert hds.index("f_grinder_fast_weight = tracking_compensated;") < hds.index("float stable_output = applyStableOutput(tracking_compensated, temperature_compensated);")
    assert "grinderRuntimeFreshWeightTick(f_grinder_fast_weight, grinderFastWeightSequence, t_lastScaleData);" in hds
    assert "grinderRuntimeTick(f_displayedValue);" in hds
    rearm_tick = "grinderRuntimeTick(f_displayedValue, grinderFastWeightSequence != priorWeightSequence);"
    assert hds.index("pureScale();") < hds.index("updateOled();") < hds.index(rearm_tick)
    assert "grinderRuntimeNotifyTareRequested(userRequested);" in hds
    assert "grinderRuntimeNotifyTareComplete();" in hds
    assert 'tareScaleWhenAdcReady("button tare", true)' in hds
    assert 'tareScaleWhenAdcReady("remote tare", true)' in hds
    assert 'tareScaleWhenAdcReady("ADC recovery tare")' in hds
    assert 'tareScaleWhenAdcReady("charging wake tare")' in hds
    assert 'tareScaleWhenAdcReady("ADS reset tare")' in source(ROOT / "include" / "usbcomm.h")


def test_sampling_changes_blocked_during_grinder_cutoff_states():
    low_latency = source(LOW_LATENCY_HEADER)
    assert "grinderRuntimeLocksScaleSampling" in low_latency
    assert "GRINDER_STATE_GRINDING" in low_latency
    assert "GRINDER_STATE_STOPPING" in low_latency
    assert_contains(HDS_SOURCE, "grinderRuntimeLocksScaleSampling()")
    assert_contains(MENU_HEADER, "grinderRuntimeLocksScaleSampling()")


def test_ble_transport_contracts():
    assert_contains(RUNTIME_HEADER, 'grinderBleStartScan(grinderSettings.selectedMac)')
    assert_contains(RUNTIME_HEADER, 'grinderBleWrite(data, length, requestId)')
    assert_contains(RUNTIME_HEADER, 'grinderBleRead(&requestId, data, sizeof(data))')
    for header in (RUNTIME_HEADER, LOW_LATENCY_HEADER, TRANSPORT_HEADER):
        for legacy in ("WiFiClient", "WiFi.", "ESPmDNS", "mdns_", "GRINDER_TCP_PORT"):
            assert_not_contains(header, legacy)
    assert_not_contains(TRANSPORT_HEADER, "BLEDevice::deinit")
    assert_not_contains(MENU_HEADER, "grinderEnsureWifiReadyForDiscovery")


def test_firmware_contracts():
    assert_contains(PROTOCOL_HEADER, "grinderParseResponse")
    assert_contains(PROTOCOL_HEADER, "grinderCopyMacPrefix")
    assert_contains(PROTOCOL_HEADER, "strlen(value) < 17")
    assert_contains(PROTOCOL_HEADER, "length != 29 && length != 30")
    assert_contains(PROTOCOL_HEADER, "length < 30 || length > GRINDER_TCP_MAX_LINE_LENGTH")
    assert_contains(PROTOCOL_HEADER, "grinderCutoffGrams")
    assert_contains(PROTOCOL_HEADER, "return targetGrams - safetyMarginGrams;")
    assert_not_contains(PROTOCOL_HEADER, "effectiveLatencySeconds")
    assert_not_contains(RUNTIME_HEADER, "effectiveLatencySeconds")
    assert_not_contains(RUNTIME_HEADER, 'preferences.getFloat("latency"')
    assert_not_contains(RUNTIME_HEADER, 'preferences.putFloat("latency"')
    assert_contains(RUNTIME_HEADER, "targetGrams = 15.0f")
    assert_contains(RUNTIME_HEADER, "safetyMarginGrams = 2.0f")
    assert_contains(RUNTIME_HEADER, "grinderNormalizeTargetGrams")
    assert_contains(RUNTIME_HEADER, "grinderNormalizeSafetyGrams")
    assert_contains(REARM_HEADER, 'grinderSetStatus("tare to arm")')
    assert_contains(RUNTIME_HEADER, "bool userTareComplete = false")
    assert_contains(RUNTIME_HEADER, "grinderRuntime.userTareComplete = false")
    assert source(RUNTIME_HEADER).count("grinderRuntime.userTareComplete = false;") == 1
    assert_contains(RUNTIME_HEADER, "grinderRuntime.tareRearmRequested = response.relayOn")
    assert_not_contains(RUNTIME_HEADER, "grind timeout")
    assert_contains(RUNTIME_HEADER, "GrinderCutoffGuard cutoffGuard")
    assert_contains(RUNTIME_HEADER, 'preferences.getFloat("max_rate", GRINDER_DEFAULT_MAX_RATE_GPS)')
    assert_not_contains(RUNTIME_HEADER, 'preferences.putFloat("max_rate"')
    assert_contains(PROTOCOL_HEADER, "GRINDER_MIN_CUTOFF_GRAMS 5.0f")
    assert_contains(RUNTIME_HEADER, 'preferences.getFloat("safety", 2.0f)')
    assert_contains(RUNTIME_HEADER, "previousWifiOnBoot")
    assert_contains(RUNTIME_HEADER, 'preferences.getBool("wifi_prev", false)')
    assert_contains(RUNTIME_HEADER, 'preferences.begin("grinder"')
    assert_contains(RUNTIME_HEADER, '#include "grinder_runtime_adaptive.h"')
    assert_contains(RUNTIME_HEADER, '#include "grinder_settings_persistence.h"')
    assert_contains(RUNTIME_HEADER, '#include "grinder_ble_transport.h"')
    assert_contains(RUNTIME_HEADER, '#include "grinder_runtime_low_latency.h"')
    assert_contains(RUNTIME_HEADER, 'preferences.getUInt("safe_count"')
    assert_contains(RUNTIME_HEADER, 'preferences.isKey("safe0"')
    assert_contains(RUNTIME_HEADER, 'preferences.isKey("safe1"')
    assert_contains(RUNTIME_HEADER, 'preferences.isKey("safe2"')
    assert_contains(RUNTIME_HEADER, 'preferences.putFloat("safe2"')
    assert_contains(RUNTIME_HEADER, "esp_read_mac(mac, ESP_MAC_WIFI_STA)")
    assert_contains(RUNTIME_HEADER, "[grinder] bad response line=")
    assert_contains(RUNTIME_HEADER, 'grinderSetStatus("plug wait")')
    assert_not_contains(RUNTIME_HEADER, 'grinderEnterError("select plug")')
    assert_contains(PERSISTENCE_HEADER, "grinderFlushSettingsIfDirty")
    assert_contains(MENU_HEADER, "menuGrinder")
    assert_contains(MENU_HEADER, "Grind by weight")
    assert_contains(MENU_HEADER, "grinderRenderPlugSelection")
    assert_contains(MENU_HEADER, "grinderDrawPlugList")
    assert_contains(MENU_HEADER, "grinderEditNumber")
    assert_contains(MENU_HEADER, "grinderHandleDraftAdjust")
    assert_contains(RUNTIME_HEADER, "grinderSendOff();")
    assert_contains(MENU_HEADER, "toggleIntegration(IntegrationMode::Grinder);")
    assert_not_contains(HDS_SOURCE, "if (grinderSettings.enabled && !b_wifiOnBoot)")
    assert_not_contains(MENU_HEADER, "WiFi Off deferred until Grind by weight is disabled.")
    assert_contains(MENU_HEADER, "step * 10.0f")
    assert_contains(MENU_HEADER, "GRINDER_TARGET_MIN_GRAMS")
    assert_contains(MENU_HEADER, "grinderMaxSafetyGrams(grinderSettings.targetGrams)")
    assert_contains(MENU_HEADER, "grinderResetAdaptiveSafety();")
    assert_contains(PARAMETER_HEADER, "bool b_grinderMenuDirectEntry = false")
    assert_contains(PARAMETER_HEADER, "bool b_buttonChordSuppressUntilRelease = false")
    assert_contains(PARAMETER_HEADER, "extern GrinderSettings grinderSettings")
    assert_contains(PARAMETER_HEADER, "extern GrinderRuntime grinderRuntime")
    assert_contains(MENU_HEADER, "currentMenu == grinderMenu && b_grinderMenuDirectEntry")
    assert_not_contains(MENU_HEADER, "menuGrinderFind")
    assert_not_contains(MENU_HEADER, "menuGrinderLightScan")
    assert_not_contains(MENU_HEADER, "grinderLightScanMenu")
    assert_not_contains(RUNTIME_HEADER, "grinderCycleTarget")
    assert_contains(HDS_SOURCE, "grinderLoadSettings();")
    assert_contains(HDS_SOURCE, "GRINDER_MENU_CHORD_HOLD_MS 500")
    assert_contains(HDS_SOURCE, "bool handleMenuChord()")
    assert_contains(HDS_SOURCE, "currentMenu = grinderMenu;")
    assert_contains(HDS_SOURCE, "b_buttonChordSuppressUntilRelease = true")
    assert_contains(HDS_SOURCE, "grinderPauseForMenu();")
    assert_contains(HDS_SOURCE, "grinderRuntimeTick(f_displayedValue);")
    assert_contains(HDS_SOURCE, "showMenu();")
    assert_contains(HDS_SOURCE, "buttonChecksSuppressedUntilRelease()")
    assert_contains(MENU_HEADER, "grinderResumeAfterMenu();")
    assert_contains(RUNTIME_HEADER, "bool menuPaused = false")
    assert_contains(RUNTIME_HEADER, "static inline void grinderTickWhileMenuOpen(float weight)")
    assert_contains(HDS_SOURCE, "&& !buttonChecksSuppressedUntilRelease()")
    assert_contains(HDS_SOURCE, "&& !handleMenuChord()")
    assert_contains(HDS_SOURCE, "void beforeDeepSleepFlush()")
    assert_contains(HDS_SOURCE, "grinderFlushSettingsIfDirty();")
    assert_contains(POWER_HEADER, "beforeDeepSleepFlush();")


if __name__ == "__main__":
    test_production_contract()
    test_start_settings_runtime_contract()
    test_wrong_mac_runtime_contract()
    test_adaptive_safety_source_contracts()
    test_low_latency_cutoff_source_contracts()
    test_pending_command_timeouts_source_contracts()
    test_weight_and_loop_source_order()
    test_sampling_changes_blocked_during_grinder_cutoff_states()
    test_ble_transport_contracts()
    test_firmware_contracts()
    print("grinder BLE contract tests passed")
