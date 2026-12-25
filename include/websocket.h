#ifndef WEBSOCKET_H
#define WEBSOCKET_H
#include "config.h"
#include "declare.h"
#include "parameter.h"
#include "power.h"
#include "display.h"
#if HDS_ENABLE_HDS_DRS
#include "hds_drs.h"
#endif
#if HDS_FEATURE_WEBSOCKET
#include "wifi_setup.h"
#include "webserver.h"
#include <cstdlib>
#include <cstring>
#include <string_view>
#endif
#include "decent_protocol.h"

#if HDS_FEATURE_PULL_OTA
void wifiUpdate();
void wifiUpdate(const PullOtaTargetVersion &target);
#endif
#if defined(ACC_MPU6050) || defined(ACC_BMA400)
void sendBleGyro();
#endif

#if HDS_FEATURE_WEBSOCKET
std::string_view websocketTrimView(std::string_view value) {
  while (!value.empty() && static_cast<unsigned char>(value.front()) <= ' ') {
    value.remove_prefix(1);
  }
  while (!value.empty() && static_cast<unsigned char>(value.back()) <= ' ') {
    value.remove_suffix(1);
  }
  return value;
}

char websocketAsciiLower(char value) {
  return value >= 'A' && value <= 'Z' ? value + ('a' - 'A') : value;
}

bool websocketEqualsIgnoreCase(std::string_view left, std::string_view right) {
  if (left.size() != right.size()) {
    return false;
  }
  for (size_t i = 0; i < left.size(); i++) {
    if (websocketAsciiLower(left[i]) != websocketAsciiLower(right[i])) {
      return false;
    }
  }
  return true;
}

bool websocketStartsWithIgnoreCase(std::string_view value, std::string_view prefix) {
  return value.size() >= prefix.size() &&
         websocketEqualsIgnoreCase(value.substr(0, prefix.size()), prefix);
}

float websocketFloatValue(std::string_view value) {
  value = websocketTrimView(value);
  char text[32];
  if (value.empty() || value.size() >= sizeof(text)) {
    return 0;
  }
  memcpy(text, value.data(), value.size());
  text[value.size()] = '\0';
  char *end = nullptr;
  const float parsed = strtof(text, &end);
  return end != text && end == text + value.size() ? parsed : 0;
}

unsigned long websocketUnsignedValue(std::string_view value) {
  value = websocketTrimView(value);
  char text[32];
  if (value.empty() || value.size() >= sizeof(text) || value.front() == '-') {
    return 0;
  }
  memcpy(text, value.data(), value.size());
  text[value.size()] = '\0';
  char *end = nullptr;
  const unsigned long parsed = strtoul(text, &end, 10);
  return end != text && end == text + value.size() ? parsed : 0;
}

unsigned long websocketIntervalForRate(float hz) {
  if (fabs(hz - 2.0) < 0.01) {
    return WEBSOCKET_2HZ_NOTIFY_INTERVAL_MS;
  }
  if (fabs(hz - 5.0) < 0.01) {
    return WEBSOCKET_5HZ_NOTIFY_INTERVAL_MS;
  }
  if (fabs(hz - 10.0) < 0.01) {
    return WEBSOCKET_10HZ_NOTIFY_INTERVAL_MS;
  }
  return 0;
}

unsigned long websocketIntervalForLabel(std::string_view label) {
  label = websocketTrimView(label);
  if (websocketEqualsIgnoreCase(label, "2") ||
      websocketEqualsIgnoreCase(label, "2hz") ||
      websocketEqualsIgnoreCase(label, "2k")) {
    return WEBSOCKET_2HZ_NOTIFY_INTERVAL_MS;
  }
  if (websocketEqualsIgnoreCase(label, "5") ||
      websocketEqualsIgnoreCase(label, "5hz") ||
      websocketEqualsIgnoreCase(label, "5k")) {
    return WEBSOCKET_5HZ_NOTIFY_INTERVAL_MS;
  }
  if (websocketEqualsIgnoreCase(label, "10") ||
      websocketEqualsIgnoreCase(label, "10hz") ||
      websocketEqualsIgnoreCase(label, "10k")) {
    return WEBSOCKET_10HZ_NOTIFY_INTERVAL_MS;
  }
  return 0;
}

unsigned long websocketRateForInterval(unsigned long intervalMs) {
  if (intervalMs == WEBSOCKET_2HZ_NOTIFY_INTERVAL_MS) {
    return 2;
  }
  if (intervalMs == WEBSOCKET_5HZ_NOTIFY_INTERVAL_MS) {
    return 5;
  }
  if (intervalMs == WEBSOCKET_10HZ_NOTIFY_INTERVAL_MS) {
    return 10;
  }
  return 0;
}

const char *websocketButtonName(int buttonNumber) {
  if (buttonNumber == 1) {
    return "circle";
  }
  if (buttonNumber == 2) {
    return "square";
  }
  return "unknown";
}

const char *websocketPressName(int buttonShortPress) {
  if (buttonShortPress == 1) {
    return "short";
  }
  if (buttonShortPress == 2) {
    return "long";
  }
  return "release";
}

const char *websocketPowerOffReason(int reason) {
  switch (reason) {
    case 0: return "disabled";
    case 1: return "circle_double_click";
    case 2: return "square_double_click";
    case 3: return "low_battery";
#if defined(ACC_MPU6050) || defined(ACC_BMA400)
    case 4: return "gyro";
#endif
    default: return "unknown";
  }
}

bool websocketIsCharging() {
#if defined(USB_DET)
  return digitalRead(USB_DET) == LOW;
#else
  return digitalRead(BATTERY_CHARGING) == LOW;
#endif
}

void publishWebsocketReadings() {
  const bool running = stopWatch.isRunning();
  const unsigned long elapsed = stopWatch.elapsed();
  const int percent = batteryPercent();
  portENTER_CRITICAL(&websocketReadingsMux);
  websocketReadings.grams = f_displayedValue;
  websocketReadings.voltage = f_batteryVoltage;
  websocketReadings.maxDrift = f_maxDriftCompensation;
  websocketReadings.percent = percent;
  websocketReadings.timerRunning = running;
  websocketReadings.timerSeconds = elapsed;
  portEXIT_CRITICAL(&websocketReadingsMux);
}

WebsocketReadings readWebsocketReadings() {
  portENTER_CRITICAL(&websocketReadingsMux);
  const WebsocketReadings readings = {
    websocketReadings.grams, websocketReadings.voltage, websocketReadings.maxDrift,
    websocketReadings.percent, websocketReadings.timerRunning, websocketReadings.timerSeconds
  };
  portEXIT_CRITICAL(&websocketReadingsMux);
  return readings;
}
#endif

inline void remoteQueuePending(uint32_t bits) {
  portENTER_CRITICAL(&wsPendingMux);
  if (bits & WSP_RESET) {
    pendingResetAt = 0;
  }
  wsPendingMask |= bits;
  portEXIT_CRITICAL(&wsPendingMux);
#if HDS_ENABLE_ENERGY_MENU
  notifyEnergyMainLoop();
#endif
}

inline void remoteReplacePending(uint32_t setBits, uint32_t clearBits) {
  portENTER_CRITICAL(&wsPendingMux);
  const uint32_t timerResetBits = (setBits & WSP_TIMER_STOP)
      ? wsPendingMask & (WSP_TIMER_START | WSP_TIMER_ZERO) : 0;
  wsPendingMask = (wsPendingMask & ~clearBits) | setBits | timerResetBits;
  portEXIT_CRITICAL(&wsPendingMux);
#if HDS_ENABLE_ENERGY_MENU
  notifyEnergyMainLoop();
#endif
}

inline void remoteQueueSamplesInUse(uint8_t samplesInUse) {
  portENTER_CRITICAL(&wsPendingMux);
  pendingSamplesInUse = samplesInUse;
  wsPendingMask |= WSP_SET_SAMPLES;
  portEXIT_CRITICAL(&wsPendingMux);
#if HDS_ENABLE_ENERGY_MENU
  notifyEnergyMainLoop();
#endif
}

inline bool remoteQueueWifiUpdate(const PullOtaTargetVersion &target) {
  bool queued = false;
  portENTER_CRITICAL(&wsPendingMux);
  if (!(wsPendingMask & WSP_WIFI_UPDATE) && !pendingOtaDispatching &&
      !b_ota && !b_pullOtaRunning) {
    pendingOtaTargetMajor = target.major;
    pendingOtaTargetMinor = target.minor;
    pendingOtaTargetPatch = target.patch;
    pendingOtaTargetPresent = target.present;
    wsPendingMask |= WSP_WIFI_UPDATE;
    queued = true;
  }
  portEXIT_CRITICAL(&wsPendingMux);
  if (!queued) {
    return false;
  }
#if HDS_ENABLE_ENERGY_MENU
  notifyEnergyMainLoop();
#endif
  return true;
}

inline void remoteFinishWifiUpdateDispatch() {
  portENTER_CRITICAL(&wsPendingMux);
  pendingOtaDispatching = false;
  portEXIT_CRITICAL(&wsPendingMux);
}

inline void remoteRestoreDeferredPendingLocked(uint32_t deferredMask,
                                               unsigned long resetAt) {
  const uint32_t timerResetBits =
      (wsPendingMask & (WSP_TIMER_START | WSP_TIMER_STOP | WSP_TIMER_ZERO)) == WSP_TIMER_STOP
          ? deferredMask & (WSP_TIMER_START | WSP_TIMER_ZERO) : 0;
#if HDS_ENABLE_HDS_DRS
  if ((wsPendingMask & WSP_DRS_BREW_START) && (deferredMask & WSP_DRS_TIMER_STOP)) {
    wsPendingMask |= WSP_DRS_TIMER_STOP;
  }
  deferredMask &= ~WSP_DRS_BREW_START;
#endif
  const uint32_t replacementGroups[] = {
    WSP_CALIBRATION,
    WSP_DISPLAY_ON | WSP_DISPLAY_OFF,
    WSP_LOWPWR_ON | WSP_LOWPWR_OFF,
    WSP_SLEEP_ON | WSP_SLEEP_OFF,
    WSP_TIMER_START | WSP_TIMER_STOP | WSP_TIMER_ZERO,
#if HDS_ENABLE_HDS_DRS
    WSP_DRS_EXTRACTION,
    WSP_DRS_MODE,
    WSP_DRS_TIMER,
#endif
  };
  for (const uint32_t group : replacementGroups) {
    if (wsPendingMask & group) {
      deferredMask &= ~group;
    }
  }
  if ((deferredMask & WSP_RESET) && !(wsPendingMask & WSP_RESET)) {
    pendingResetAt = resetAt;
  }
  wsPendingMask |= deferredMask | timerResetBits;
}

inline void wsQueuePending(uint32_t bits) {
  remoteQueuePending(bits);
}

inline void wsReplacePending(uint32_t setBits, uint32_t clearBits) {
  remoteReplacePending(setBits, clearBits);
}

#if HDS_ENABLE_HDS_DRS && HDS_FEATURE_WEBSOCKET
inline void drsDispatch(uint32_t mask, DrsWire::EspressoProfile profile = {}) {
  if ((mask & (WSP_DRS_MODE | WSP_DRS_EXTRACTION | WSP_DRS_TIMER | WSP_DRS_TARE)) &&
      hdsDrsIsActive() && !b_menu && !b_calibration && !b_softSleep && !chargingUiActive()) {
    const bool wasExtracting = b_extraction;
    const bool startRecipe = (mask & WSP_DRS_RECIPE_START) && !(mask & WSP_DRS_EXTRACT_OFF);
    const bool startBrew = (mask & WSP_DRS_BREW_START) &&
        !(mask & (WSP_DRS_TIMER_STOP | WSP_TIMER_STOP | WSP_DRS_EXTRACT_OFF | WSP_DRS_TARE | WSP_POWER_OFF));
    if (mask & WSP_DRS_MODE_POUR)     hdsDrsSetMode(0, false);
    if ((mask & WSP_DRS_MODE_ESPRESSO) && !((startRecipe || startBrew) && hdsDrsSelectedRecipe())) {
      hdsDrsSetMode(1, false);
    }
    if (mask & WSP_DRS_EXTRACT_ON)     hdsDrsEnterExtraction();
    if (mask & WSP_DRS_EXTRACT_OFF)    hdsDrsExitExtraction();
    if (mask & WSP_DRS_EXTRACT_TOGGLE) hdsDrsToggleExtraction();
    if (startRecipe && (!wasExtracting || b_extraction)) {
      hdsDrsRequestRecipeStart();
    }
    if (startBrew && (!wasExtracting || b_extraction)) hdsDrsRequestBrewStart(profile);
    if (b_extraction) {
      if (mask & WSP_DRS_TIMER_START) hdsDrsTimerStart();
      if (mask & WSP_DRS_TIMER_STOP)  hdsDrsTimerStop();
      if (mask & WSP_DRS_TIMER_ZERO)  hdsDrsResetForNextShot();
    }
    if ((mask & WSP_DRS_TARE) && !b_bootTare && !b_adc_recovery_active) {
      drsWebTarePending = true;
    }
  }
}

inline DrsWire::EspressoProfile wsDrsProfile(std::string_view args) {
  const auto separator = args.find(' ');
  if (separator < 2 || separator > 4 || args.size() != separator + 3) return {};
  DrsWire::EspressoProfile profile{};
  for (size_t i = 0; i < args.size(); ++i) {
    if (i == separator) continue;
    if (args[i] < '0' || args[i] > '9') return {};
    if (i < separator) profile.doseDg = profile.doseDg * 10 + (args[i] - '0');
    else profile.ratio = profile.ratio * 10 + (args[i] - '0');
  }
  return profile;
}

inline bool wsQueueDrsBrewStart(DrsWire::EspressoProfile profile = DrsWire::EspressoProfile()) {
  portENTER_CRITICAL(&wsPendingMux);
  const bool allowed = !b_ota && !b_pullOtaRunning && !pendingOtaDispatching &&
      !(wsPendingMask & (WSP_WIFI_UPDATE | WSP_DRS_BREW_START));
  if (allowed) {
    pendingDrsProfile.doseDg = profile.doseDg;
    pendingDrsProfile.ratio = profile.ratio;
    wsPendingMask = (wsPendingMask & ~(WSP_DRS_TIMER & ~WSP_DRS_TIMER_STOP)) | WSP_DRS_BREW_START;
  }
  portEXIT_CRITICAL(&wsPendingMux);
#if HDS_ENABLE_ENERGY_MENU
  if (allowed) notifyEnergyMainLoop();
#endif
  return allowed;
}
#endif

#if HDS_ENABLE_GRINDER || HDS_ENABLE_PRESSENSOR
bool integrationCanRestart();
#endif
#if HDS_ENABLE_HDS_DRS && HDS_FEATURE_WEBSOCKET
void sendWebsocketWeightAll(float grams, unsigned long ms);
#endif

void processWsPendingCmds() {
  if (wsPendingMask == 0) return;
  portENTER_CRITICAL(&wsPendingMux);
#if HDS_ENABLE_HDS_DRS
  if (b_ota) wsPendingMask &= ~WSP_DRS_BREW_START;
  const DrsWire::EspressoProfile profile{pendingDrsProfile.doseDg, pendingDrsProfile.ratio};
#endif
  const uint32_t pending = wsPendingMask;
  uint32_t mask = b_ota ? (pending & WSP_OTA_RESET) : pending;
#if HDS_ENABLE_ENERGY_MENU
  mask = energyWsRunnableMask(mask);
#endif
  uint8_t samplesInUse = pendingSamplesInUse;
  PullOtaTargetVersion otaTarget;
  otaTarget.major = pendingOtaTargetMajor;
  otaTarget.minor = pendingOtaTargetMinor;
  otaTarget.patch = pendingOtaTargetPatch;
  otaTarget.present = pendingOtaTargetPresent;
  unsigned long resetAt = pendingResetAt;
  unsigned long otaResetAt = pendingOtaResetAt;
  wsPendingMask &= ~mask;
  if (mask & WSP_WIFI_UPDATE) {
    pendingOtaDispatching = true;
  }
  if (mask & WSP_RESET) {
    pendingResetAt = 0;
  }
  if (mask & WSP_OTA_RESET) {
    pendingOtaResetAt = 0;
  }
  portEXIT_CRITICAL(&wsPendingMux);
  if (mask == 0) return;

  std::lock_guard<std::mutex> otaDispatchLock(otaDispatchMutex);
  bool droppedWifiUpdate = false;
  portENTER_CRITICAL(&wsPendingMux);
  if (b_ota) {
    droppedWifiUpdate = (mask & WSP_WIFI_UPDATE) != 0;
    remoteRestoreDeferredPendingLocked(
        mask & ~(WSP_OTA_RESET | WSP_WIFI_UPDATE), resetAt);
    if (mask & WSP_WIFI_UPDATE) {
      pendingOtaDispatching = false;
    }
    mask &= WSP_OTA_RESET;
  }
  portEXIT_CRITICAL(&wsPendingMux);
  if (droppedWifiUpdate) {
    Serial.println("WiFi OTA start dropped; an update is already running.");
  }
  if (mask == 0) return;

  if (mask & WSP_OTA_RESET) {
    if (otaResetAt != 0 && (long)(millis() - otaResetAt) < 0) {
      portENTER_CRITICAL(&wsPendingMux);
      if (!(wsPendingMask & WSP_OTA_RESET)) {
        pendingOtaResetAt = otaResetAt;
      }
      wsPendingMask |= WSP_OTA_RESET;
      portEXIT_CRITICAL(&wsPendingMux);
      mask &= ~WSP_OTA_RESET;
      if (mask == 0) return;
    } else {
      reset();
      return;
    }
  }
  if (mask & WSP_RESET) {
    if (resetAt != 0 && (long)(millis() - resetAt) < 0) {
      portENTER_CRITICAL(&wsPendingMux);
      if (!(wsPendingMask & WSP_RESET)) {
        pendingResetAt = resetAt;
      }
      wsPendingMask |= WSP_RESET;
      portEXIT_CRITICAL(&wsPendingMux);
      mask &= ~WSP_RESET;
      if (mask == 0) return;
    } else {
#if HDS_ENABLE_GRINDER || HDS_ENABLE_PRESSENSOR
      if (integrationCanRestart()) {
        reset();
        return;
      }
      markMenuRestartRequired();
      Serial.println("Integration restart blocked: confirm grinder stop, then exit menu again.");
      mask &= ~WSP_RESET;
#else
      reset();
      return;
#endif
    }
  }
  if (mask & WSP_WIFI_UPDATE) {
    portENTER_CRITICAL(&wsPendingMux);
    remoteRestoreDeferredPendingLocked(mask & ~WSP_WIFI_UPDATE, resetAt);
    portEXIT_CRITICAL(&wsPendingMux);
#if HDS_FEATURE_PULL_OTA
    wifiUpdate(otaTarget);
#endif
    remoteFinishWifiUpdateDispatch();
    return;
  }
  if (mask & WSP_CALIBRATION) {
    startDecentCalibration((mask & WSP_CALIBRATION_SMART) ? 1 : 0, "BLE");
  }
  const uint32_t sleepCommands = WSP_SLEEP_ON | WSP_SLEEP_OFF;
  if (mask & sleepCommands) {
    portENTER_CRITICAL(&wsPendingMux);
    if (wsPendingMask & sleepCommands) {
      mask &= ~sleepCommands;
    }
    portEXIT_CRITICAL(&wsPendingMux);
  }
  if (mask & WSP_SLEEP_OFF) {
    if (b_softSleep) {
      wakeScaleFromSoftSleep("remote soft wake");
    } else {
      u8g2.setPowerSave(0);
      b_u8g2Sleep = false;
    }
  }
  if (mask & WSP_DISPLAY_RESTORE) {
    if (!b_softSleep && !chargingUiActive() &&
        !(mask & (WSP_DISPLAY_ON | WSP_DISPLAY_OFF))) {
      mask |= WSP_DISPLAY_ON;
    }
  }
#if HDS_ENABLE_ENERGY_MENU
  if (mask & WSP_DISPLAY_ON)  { applyEnergyDisplayCommand(true); }
  if (mask & WSP_DISPLAY_OFF) { applyEnergyDisplayCommand(false); }
  if (mask & (WSP_LOWPWR_ON | WSP_LOWPWR_OFF)) { applyEnergyLowPowerCommand(); }
#else
  if (mask & WSP_DISPLAY_ON)  { u8g2.setPowerSave(0); b_u8g2Sleep = false; }
  if (mask & WSP_DISPLAY_OFF) { u8g2.setPowerSave(1); b_u8g2Sleep = true; }
  if (mask & WSP_LOWPWR_ON)   { u8g2.setContrast(0); }
  if (mask & WSP_LOWPWR_OFF)  { u8g2.setContrast(255); }
#endif
  if (mask & WSP_SLEEP_ON) {
    portENTER_CRITICAL(&wsPendingMux);
    if (wsPendingMask & sleepCommands) {
      mask &= ~WSP_SLEEP_ON;
    }
    portEXIT_CRITICAL(&wsPendingMux);
  }
#if defined(ACC_MPU6050) || defined(ACC_BMA400)
  if ((mask & WSP_BLE_GYRO) && !(mask & WSP_SLEEP_ON) && !b_softSleep) {
    sendBleGyro();
  }
#endif
  if (mask & WSP_SLEEP_ON) {
    rejectScaleSignal();
    quiesceFuelGaugeForShutdown();
    fuelGaugeSleep();
    b_softSleep = true;
    b_u8g2Sleep = true;
    u8g2.setPowerSave(1);
    digitalWrite(PWR_CTRL, LOW);
    if (fuelGaugeLegacyHardware()) {
      digitalWrite(ACC_PWR_CTRL, LOW);
    }
#if HDS_ENABLE_ENERGY_MENU
    refreshEnergyIdleWakeForRuntimeState();
#endif
  }
#if HDS_ENABLE_HDS_DRS
  if (!drsApiBle) drsDispatch(mask, profile);
  if (b_extraction && hdsDrsIsActive()) {
    if (mask & WSP_TIMER_START) hdsDrsTimerStart();
    if (mask & WSP_TIMER_STOP)  hdsDrsTimerStop();
    if (mask & WSP_TIMER_ZERO)  hdsDrsTimerReset();
  } else
#endif
  {
    if (mask & WSP_TIMER_START) {
      stopWatch.reset();
      stopWatch.start();
#if HDS_ENABLE_ENERGY_MENU
      recordEnergyActivity();
#endif
    }
    if (mask & WSP_TIMER_STOP)  {
      stopWatch.stop();
#if HDS_ENABLE_ENERGY_MENU
      recordEnergyActivity();
#endif
    }
    if (mask & WSP_TIMER_ZERO)  {
      stopWatch.reset();
#if HDS_ENABLE_ENERGY_MENU
      recordEnergyActivity();
#endif
    }
  }
#if HDS_ENABLE_HDS_DRS && HDS_FEATURE_WEBSOCKET
  if ((mask & WSP_DRS_BREW_START) && !b_softSleep && !scaleSignal.invalid && !b_adc_recovery_active) {
    const unsigned long now = millis();
    if (now - scaleSignal.lastSampleAt <= DEFAULT_SIGNAL_TIMEOUT_MS) sendWebsocketWeightAll(f_displayedValue, now);
  }
#endif
  if (mask & WSP_SET_SAMPLES) {
    if (setScaleSamplesInUseWhenReady(samplesInUse, "remote samples")) {
      Serial.print("Samples in use set to: ");
      Serial.println(scale.getSamplesInUse());
    } else {
      Serial.println("Samples in use refresh failed");
    }
  }
  if (b_ota) {
    remoteQueuePending(mask & WSP_POWER_OFF);
    return;
  }
  if (mask & WSP_POWER_OFF) {
    b_powerOff = true;
  }
#ifdef BUZZER
  if (mask & WSP_BLE_BEEP) buzzer.beep(1, BUZZER_DURATION);
#endif
}

#if HDS_FEATURE_WEBSOCKET
static const uint32_t WS_BROADCAST_HEAP_FLOOR = 32000;
static const size_t WS_CONTROL_MAX_FRAME_BYTES = 512;
static inline bool wsBroadcastHeapOk() {
  if (ESP.getFreeHeap() >= WS_BROADCAST_HEAP_FLOOR) return true;
  const uint32_t skips = wsBroadcastHeapSkips.fetch_add(1) + 1;
  unsigned long lastLog = wsBroadcastLastLog;
  const unsigned long now = millis();
  if (now - lastLog >= 2000 && wsBroadcastLastLog.compare_exchange_strong(lastLog, now)) {
    Serial.printf("[ws] low heap %lu < %lu -> skip broadcast (total skips=%lu)\n",
                  (unsigned long)ESP.getFreeHeap(),
                  (unsigned long)WS_BROADCAST_HEAP_FLOOR,
                  (unsigned long)skips);
  }
  return false;
}

static uint32_t g_wsClientHeapSkips = 0;
static inline bool wsClientHeapOk() {
  if (ESP.getFreeHeap() >= WS_BROADCAST_HEAP_FLOOR) return true;
  g_wsClientHeapSkips++;
  static unsigned long lastLog = 0;
  unsigned long now = millis();
  if (now - lastLog >= 2000) {
    lastLog = now;
    Serial.printf("[ws] low heap %lu < %lu -> skip client reply (total skips=%lu)\n",
                  (unsigned long)ESP.getFreeHeap(),
                  (unsigned long)WS_BROADCAST_HEAP_FLOOR,
                  (unsigned long)g_wsClientHeapSkips);
  }
  return false;
}

void sendWebsocketButton(int buttonNumber, int buttonShortPress) {
  if (!b_wifiEnabled || !b_websocketEventsEnabled || !websocketHasClients()) return;
  if (!wsBroadcastHeapOk()) return;
  websocket.printfAll("{\"type\":\"button\",\"button\":\"%s\",\"button_number\":%d,\"press\":\"%s\",\"press_code\":%d,\"ms\":%lu}",
                      websocketButtonName(buttonNumber),
                      buttonNumber,
                      websocketPressName(buttonShortPress),
                      buttonShortPress,
                      millis());
}

void sendWebsocketPowerOff(int i_reason) {
  if (!b_wifiEnabled || !b_websocketEventsEnabled || !websocketHasClients()) return;
  if (!wsBroadcastHeapOk()) return;
  websocket.printfAll("{\"type\":\"power\",\"event\":\"power_off\",\"reason\":\"%s\",\"reason_code\":%d,\"ms\":%lu}",
                      websocketPowerOffReason(i_reason),
                      i_reason,
                      millis());
}

void sendWebsocketRateInfo(AsyncWebSocketClient *client, const char *status) {
  if (!wsClientHeapOk()) return;
  const unsigned long intervalMs = weightWebsocketNotifyInterval;
  const unsigned long hz = websocketRateForInterval(intervalMs);
  client->printf("{\"type\":\"rate\",\"status\":\"%s\",\"interval_ms\":%lu,\"hz\":%lu,\"supported_hz\":[2,5,10]}",
                 status,
                 intervalMs,
                 hz);
}

const char *websocketWifiModeName() {
  wifi_mode_t mode = WiFi.getMode();
  if (mode == WIFI_STA) {
    return "sta";
  }
  if (mode == WIFI_AP) {
    return "ap";
  }
  if (mode == WIFI_AP_STA) {
    return "sta_ap";
  }
  return "off";
}

#if HDS_ENABLE_HDS_DRS
inline const char *websocketDrsStart(DrsBrewStartPhase start) {
  switch (start) {
    case DrsBrewStartPhase::Taring: return "taring";
    case DrsBrewStartPhase::AwaitingWater: return "awaiting_water";
    case DrsBrewStartPhase::AwaitingDrop: return "awaiting_drop";
    case DrsBrewStartPhase::TareFailed: return "tare_failed";
    case DrsBrewStartPhase::Idle: return "idle";
  }
  return "idle";
}

inline const char *websocketDrsMillis(char (&buffer)[11], bool valid, uint32_t value) {
  if (!valid) return "null";
  snprintf(buffer, sizeof(buffer), "%lu", static_cast<unsigned long>(value));
  return buffer;
}

inline const char *websocketDrsResult(char (&buffer)[192], const DrsBrewResult &result, int precision) {
  if (!result.valid) return "null";
  const int length = snprintf(buffer, sizeof(buffer),
                              "{\"weight_g\":%.*f,\"timer_seconds\":%lu,\"ratio\":%.*f,"
                              "\"average_flow_g_s\":%.2f,\"peak_flow_g_s\":%.2f}",
                              precision, result.weight, result.seconds, precision, result.ratio,
                              result.averageFlow, result.peakFlow);
  return length > 0 && static_cast<size_t>(length) < sizeof(buffer) ? buffer : "null";
}

inline const char *websocketDrsTarget(char (&buffer)[72], const DrsStatusSnapshot &drs) {
  constexpr const char *noTarget = ",\"target_g\":null,\"target_min_g\":null";
  if (drs.shotTarget <= 0.0f) return noTarget;
  const float minimum = fmaxf(0.0f, drs.shotTarget - HDS_DRS_TARGET_WARNING_G);
  const int length = snprintf(buffer, sizeof(buffer), ",\"target_g\":%.*f,\"target_min_g\":%.*f",
                              drs.precision, drs.shotTarget, drs.precision, minimum);
  return length > 0 && static_cast<size_t>(length) < sizeof(buffer) ? buffer : noTarget;
}

template<size_t N>
inline void websocketDrsEscapeGuideText(const char (&value)[N], char (&escaped)[2 * N - 1]) {
  size_t end = 0;
  for (size_t i = 0; i + 1 < N && value[i]; ++i) {
    const char c = value[i];
    if (c == '"' || c == '\\') escaped[end++] = '\\';
    escaped[end++] = c;
  }
  escaped[end] = '\0';
}

constexpr size_t drsGuideJsonSize = 384;

inline const char *websocketDrsGuide(char (&buffer)[drsGuideJsonSize], const DrsGuideSnapshot &guide) {
  if (guide.phase == DrsGuideDisplayPhase::None) return "null";
  constexpr const char *phases[] = {"", "setup", "taring", "ready", "pour", "wait", "drawdown", "finished", "tare_failed", "awaiting_water"};
  constexpr const char *paceStates[] = {"null", "\"below\"", "\"in-range\"", "\"above\""};
  char name[2 * drsGuideNameSize - 1], cue[2 * drsGuideCueSize - 1];
  websocketDrsEscapeGuideText(guide.name, name);
  websocketDrsEscapeGuideText(guide.cue, cue);
  char pace[8] = "null", rate[8] = "null", next[8] = "null";
  if (guide.paceDg >= 0) {
    const uint16_t paceDg = static_cast<uint16_t>(guide.paceDg);
    snprintf(pace, sizeof(pace), "%u.%u", paceDg / 10u, paceDg % 10u);
  }
  if (guide.paceRateDg) snprintf(rate, sizeof(rate), "%u.%u", guide.paceRateDg / 10u, guide.paceRateDg % 10u);
  if (guide.nextDg) snprintf(next, sizeof(next), "%u.%u", guide.nextDg / 10u, guide.nextDg % 10u);
  const int length = snprintf(buffer, sizeof(buffer),
    "{\"name\":\"%s\",\"phase\":\"%s\",\"step\":%u,\"count\":%u,\"target_g\":%u.%u,\"remaining_ms\":%lu,"
    "\"reached\":%s,\"overshot\":%s,\"missed_any\":%s,\"pace_g\":%s,\"pace_state\":%s,\"next_g\":%s,"
    "\"dose_g\":%u.%u,\"cue\":\"%s\",\"pace_g_s\":%s}",
    name, phases[static_cast<uint8_t>(guide.phase)], unsigned(guide.step), unsigned(guide.count),
    guide.targetDg / 10u, guide.targetDg % 10u, static_cast<unsigned long>(guide.remainingMs),
    guide.reached ? "true" : "false", guide.overshot ? "true" : "false", guide.missedAny ? "true" : "false",
    pace, paceStates[static_cast<uint8_t>(guide.paceState)], next,
    guide.doseDg / 10u, guide.doseDg % 10u, cue, rate);
  return length > 0 && static_cast<size_t>(length) < sizeof(buffer) ? buffer : "null";
}

#define HDS_DRS_WS_STATUS_JSON ",\"drs_enabled\":%s,\"drs_mode\":%d,\"drs_extraction\":%s,\"drs_weight\":%.2f,\"drs_flow\":%.2f,\"drs_ratio\":%.2f,\"drs_dose\":%.1f,\"drs_guide\":%s,\"drs_start\":\"%s\",\"drs_guide_revision\":%lu" \
  ",\"drs_shot\":{\"id\":%lu,\"phase\":%d,\"mode\":%d,\"dose_g\":%.9g,\"precision\":%d,\"origin_ms\":%lu,\"timer_start_ms\":%s,\"first_drop_ms\":%s,\"result\":%s%s}"
#define HDS_DRS_WS_STATUS_ARGS , (drs.enabled ? "true" : "false"), drs.mode, (drs.extraction ? "true" : "false"), drs.weight, drs.flow, drs.ratio, drs.dose, websocketDrsGuide(guide, drs.guide), websocketDrsStart(drs.start), \
  static_cast<unsigned long>(drs.guideRevision), static_cast<unsigned long>(drs.shotTiming.id), static_cast<int>(drs.shotPhase), drs.shotMode, drs.shotDose, drs.precision, \
  static_cast<unsigned long>(drs.shotTiming.originMs), \
  websocketDrsMillis(timerStart, drs.shotTiming.timerStarted, drs.shotTiming.timerStartMs), \
  websocketDrsMillis(firstDrop, drs.firstDropSeen, drs.firstDropMs), \
  websocketDrsResult(result, drs.result, drs.precision), websocketDrsTarget(target, drs)
#else
#define HDS_DRS_WS_STATUS_JSON ""
#define HDS_DRS_WS_STATUS_ARGS
#endif

void sendWebsocketStatus(AsyncWebSocketClient *client, const char *status) {
  if (client ? !wsClientHeapOk() : !b_wifiEnabled || !websocketHasClients() || !wsBroadcastHeapOk()) return;
  const WebsocketReadings readings = readWebsocketReadings();
  const unsigned long intervalMs = weightWebsocketNotifyInterval;
  const auto send = [client](auto... args) {
    if (client) client->printf(args...);
    else websocket.printfAll(args...);
  };
#if HDS_ENABLE_HDS_DRS
  const bool includeDrs = !drsApiBle;
  const DrsStatusSnapshot drs = includeDrs ? hdsDrsReadSnapshot() : DrsStatusSnapshot{};
  char timerStart[11], firstDrop[11], result[192], target[72], guide[drsGuideJsonSize];
#else
  constexpr bool includeDrs = false;
#endif
#define HDS_WS_BASE "{\"type\":\"status\",\"status\":\"%s\",\"protocol_version\":1,\"firmware_version\":\"%s\",\"grams\":%.2f,\"ms\":%lu,\"battery_percent\":%d,\"battery_voltage\":%.2f,\"charging\":%s,\"timer_running\":%s,\"timer_seconds\":%lu,\"display_on\":%s,\"low_power\":%s,\"soft_sleep\":%s,\"events_enabled\":%s,\"rate_hz\":%lu,\"interval_ms\":%lu,\"wifi_on_boot\":%s,\"wifi_active\":%s,\"wifi_connected\":%s,\"wifi_mode\":\"%s\",\"wifi_credentials_saved\":%s,\"mdns_name\":\"%s\",\"ble_enabled\":%s,\"ble_connected\":%s,\"ble_buttons_enabled\":%s,\"ble_heartbeat_required\":%s,\"auto_sleep_enabled\":%s,\"auto_sleep_minutes\":15,\"quick_boot_enabled\":%s,\"time_on_top\":%s,\"drift_compensation_max_grams\":%.3f"
  send(includeDrs ? HDS_WS_BASE HDS_DRS_WS_STATUS_JSON "}" : HDS_WS_BASE "}",
#undef HDS_WS_BASE
                 status,
                 FIRMWARE_VER,
                 readings.grams,
                 millis(),
                 readings.percent,
                 readings.voltage,
                 websocketIsCharging() ? "true" : "false",
#if HDS_ENABLE_HDS_DRS
                 (drs.enabled ? drs.timerRunning : readings.timerRunning) ? "true" : "false",
                 drs.enabled ? drs.timer : readings.timerSeconds,
#else
                 readings.timerRunning ? "true" : "false",
                 readings.timerSeconds,
#endif
                 b_u8g2Sleep ? "false" : "true",
                 b_websocketLowPowerEnabled ? "true" : "false",
                 b_softSleep ? "true" : "false",
                 b_websocketEventsEnabled ? "true" : "false",
                 websocketRateForInterval(intervalMs),
                 intervalMs,
                 b_wifiOnBoot ? "true" : "false",
                 b_wifiEnabled ? "true" : "false",
                 WiFi.status() == WL_CONNECTED ? "true" : "false",
                 websocketWifiModeName(),
                 wifiCredentialsSaved() ? "true" : "false",
                 wifiDeviceName(),
                 b_ble_enabled ? "true" : "false",
                 deviceConnected ? "true" : "false",
                 b_btnFuncWhileConnected ? "true" : "false",
                 b_requireHeartBeat ? "true" : "false",
                 b_autoSleep ? "true" : "false",
                 b_quickBoot ? "true" : "false",
                 b_timeOnTop ? "true" : "false",
                 readings.maxDrift HDS_DRS_WS_STATUS_ARGS);
}

void sendWebsocketWeightAll(float grams, unsigned long ms) {
  if (!b_wifiEnabled || !websocketHasClients()) return;
  if (!wsBroadcastHeapOk()) return;
#if HDS_ENABLE_HDS_DRS
  if (drsApiBle || !hdsDrsIsActive()) {
    char plain[96];
    const int size = snprintf(plain, sizeof(plain), "{\"grams\":%.2f,\"ms\":%lu}", grams, ms);
    if (size > 0 && size_t(size) < sizeof(plain)) websocket.textAll(plain, size);
    return;
  }
  char guide[drsGuideJsonSize], message[336 + drsGuideJsonSize], sampleTime[11];
  const DrsStatusSnapshot drs = hdsDrsReadSnapshot();
  int messageLength = snprintf(message, sizeof(message),
                               "{\"grams\":%.2f,\"ms\":%lu,\"drs\":{\"enabled\":%d,\"extract\":%d,\"mode\":%d,"
                               "\"weight\":%.2f,\"flow\":%.2f,\"ratio\":%.2f,\"dose\":%.1f,\"timer\":%lu,\"trun\":%d,"
                               "\"shot_id\":%lu,\"phase\":%d,\"sample_ms\":%s,\"guide\":%s,\"start\":\"%s\",\"guide_revision\":%lu}}",
                               grams, ms, drs.enabled, drs.extraction, drs.mode,
                               drs.weight, drs.flow, drs.ratio, drs.dose,
                               drs.timer, drs.timerRunning, static_cast<unsigned long>(drs.shotTiming.id),
                               static_cast<int>(drs.shotPhase),
                               websocketDrsMillis(sampleTime, drsHasTraceSample(drs.shotTiming), drs.shotTiming.sampleMs),
                               websocketDrsGuide(guide, drs.guide), websocketDrsStart(drs.start),
                               static_cast<unsigned long>(drs.guideRevision));
#else
  char message[96];
  int messageLength = snprintf(message, sizeof(message),
                               "{\"grams\":%.2f,\"ms\":%lu}", grams, ms);
#endif
  if (messageLength <= 0 ||
      static_cast<size_t>(messageLength) >= sizeof(message)) return;
  websocket.textAll(message, static_cast<size_t>(messageLength));
}

void sendWebsocketError(AsyncWebSocketClient *client, const char *code, const char *message) {
  if (!wsClientHeapOk()) return;
  client->printf("{\"type\":\"error\",\"code\":\"%s\",\"message\":\"%s\",\"ms\":%lu}",
                 code,
                 message,
                 millis());
}

bool setWebsocketRateFromInterval(AsyncWebSocketClient *client, unsigned long intervalMs) {
  if (websocketRateForInterval(intervalMs) == 0) {
    sendWebsocketRateInfo(client, "invalid");
    return false;
  }
  weightWebsocketNotifyInterval = intervalMs;
#if HDS_ENABLE_ENERGY_MENU
  recordEnergyActivity();
#endif
  Serial.print("Websocket notify interval set to ");
  Serial.print(weightWebsocketNotifyInterval);
  Serial.println(" ms");
  sendWebsocketRateInfo(client, "ok");
  return true;
}

bool setWebsocketRateFromHz(AsyncWebSocketClient *client, float hz) {
  unsigned long intervalMs = websocketIntervalForRate(hz);
  if (intervalMs == 0) {
    sendWebsocketRateInfo(client, "invalid");
    return false;
  }
  return setWebsocketRateFromInterval(client, intervalMs);
}

bool setWebsocketRateFromValue(AsyncWebSocketClient *client, std::string_view value) {
  unsigned long intervalMs = websocketIntervalForLabel(value);
  if (intervalMs > 0) {
    return setWebsocketRateFromInterval(client, intervalMs);
  }
  return setWebsocketRateFromHz(client, websocketFloatValue(value));
}

bool handleWebsocketControlCommand(
    AsyncWebSocketClient *client,
    std::string_view command,
    std::string_view action = "") {
  command = websocketTrimView(command);
  action = websocketTrimView(action);
  if (websocketEqualsIgnoreCase(command, "tare") && !action.empty() &&
      !websocketEqualsIgnoreCase(action, "on")) {
    return false;
  }

#if HDS_ENABLE_ENERGY_MENU
  const bool onOff = websocketEqualsIgnoreCase(action, "on") ||
                     websocketEqualsIgnoreCase(action, "off");
  const bool eventAction = onOff ||
                           websocketEqualsIgnoreCase(action, "enable") ||
                           websocketEqualsIgnoreCase(action, "enabled") ||
                           websocketEqualsIgnoreCase(action, "disable") ||
                           websocketEqualsIgnoreCase(action, "disabled");
  const bool timerAction = websocketEqualsIgnoreCase(action, "start") ||
                           websocketEqualsIgnoreCase(action, "stop") ||
                           websocketEqualsIgnoreCase(action, "zero") ||
                           websocketEqualsIgnoreCase(action, "reset");
  const bool sleepAction = onOff || websocketEqualsIgnoreCase(action, "wake");
  if (websocketEqualsIgnoreCase(command, "tare") ||
      (websocketEqualsIgnoreCase(command, "events") && eventAction) ||
      (websocketEqualsIgnoreCase(command, "timer") && timerAction) ||
      (websocketEqualsIgnoreCase(command, "display") && onOff) ||
      (websocketEqualsIgnoreCase(command, "low_power") && onOff) ||
      ((websocketEqualsIgnoreCase(command, "sleep") ||
        websocketEqualsIgnoreCase(command, "soft_sleep")) && sleepAction) ||
      (websocketEqualsIgnoreCase(command, "power") &&
       websocketEqualsIgnoreCase(action, "off"))
#if HDS_FEATURE_PULL_OTA
      || websocketEqualsIgnoreCase(command, "wifi_update")
#endif
      ) {
    recordEnergyActivity();
  }
#endif

  if (websocketEqualsIgnoreCase(command, "status") ||
      websocketEqualsIgnoreCase(command, "battery") ||
      websocketEqualsIgnoreCase(command, "info")) {
    sendWebsocketStatus(client, "ok");
    return true;
  }

  if (websocketEqualsIgnoreCase(command, "events")) {
    if (websocketEqualsIgnoreCase(action, "on") ||
        websocketEqualsIgnoreCase(action, "enable") ||
        websocketEqualsIgnoreCase(action, "enabled")) {
      b_websocketEventsEnabled = true;
      sendWebsocketStatus(client, "ok");
      return true;
    }
    if (websocketEqualsIgnoreCase(action, "off") ||
        websocketEqualsIgnoreCase(action, "disable") ||
        websocketEqualsIgnoreCase(action, "disabled")) {
      b_websocketEventsEnabled = false;
      sendWebsocketStatus(client, "ok");
      return true;
    }
    sendWebsocketStatus(client, "invalid");
    return true;
  }

#if HDS_ENABLE_HDS_DRS
  if (drsApiBle && (websocketEqualsIgnoreCase(command, "tare") || websocketEqualsIgnoreCase(command, "timer")) &&
      hdsDrsReadSnapshot().extraction) {
    sendWebsocketStatus(client, "disabled");
    return true;
  }
#endif
  if (websocketEqualsIgnoreCase(command, "tare")) {
    requestRemoteTare();
    sendWebsocketStatus(client, "ok");
    return true;
  }

  if (websocketEqualsIgnoreCase(command, "timer")) {
    if (websocketEqualsIgnoreCase(action, "start")) {
      Serial.println("Websocket timer start detected.");
      wsReplacePending(WSP_TIMER_START, WSP_TIMER_STOP | WSP_TIMER_ZERO);
      sendWebsocketStatus(client, "ok");
      return true;
    }
    if (websocketEqualsIgnoreCase(action, "stop")) {
      Serial.println("Websocket timer stop detected.");
      wsReplacePending(WSP_TIMER_STOP, WSP_TIMER_START | WSP_TIMER_ZERO);
      sendWebsocketStatus(client, "ok");
      return true;
    }
    if (websocketEqualsIgnoreCase(action, "zero") ||
        websocketEqualsIgnoreCase(action, "reset")) {
      Serial.println("Websocket timer zero detected.");
      wsReplacePending(WSP_TIMER_ZERO, WSP_TIMER_START | WSP_TIMER_STOP);
      sendWebsocketStatus(client, "ok");
      return true;
    }
    sendWebsocketStatus(client, "invalid");
    return true;
  }

#if HDS_ENABLE_HDS_DRS
  if (websocketEqualsIgnoreCase(command, "drs")) {
    if (drsApiBle || !hdsDrsReadSnapshot().enabled) {
      sendWebsocketStatus(client, "disabled");
      return true;
    }
    uint32_t pending = 0;
    if (action.empty() || websocketEqualsIgnoreCase(action, "toggle")) {
      pending = WSP_DRS_EXTRACT_TOGGLE;
    } else if (websocketEqualsIgnoreCase(action, "on")) {
      pending = WSP_DRS_EXTRACT_ON;
    } else if (websocketEqualsIgnoreCase(action, "off")) {
      pending = WSP_DRS_EXTRACT_OFF;
    } else if (websocketEqualsIgnoreCase(action, "pour") ||
               websocketEqualsIgnoreCase(action, "mode pour")) {
      pending = WSP_DRS_MODE_POUR;
    } else if (websocketEqualsIgnoreCase(action, "espresso") ||
               websocketEqualsIgnoreCase(action, "mode espresso")) {
      pending = WSP_DRS_MODE_ESPRESSO;
    } else if (websocketEqualsIgnoreCase(action, "timer start")) {
      pending = WSP_DRS_TIMER_START;
    } else if (websocketEqualsIgnoreCase(action, "brew start")) {
      if (!wsQueueDrsBrewStart()) sendWebsocketStatus(client, "busy");
      return true;
    } else if (websocketStartsWithIgnoreCase(action, "brew start ")) {
      const auto profile = wsDrsProfile(action.substr(11));
      if (!profile.valid()) sendWebsocketStatus(client, "invalid");
      else if (!wsQueueDrsBrewStart(profile)) sendWebsocketStatus(client, "busy");
      return true;
    } else if (websocketEqualsIgnoreCase(action, "recipe start")) {
      pending = WSP_DRS_RECIPE_START;
    } else if (websocketEqualsIgnoreCase(action, "timer stop")) {
      pending = WSP_DRS_TIMER_STOP;
    } else if (websocketEqualsIgnoreCase(action, "timer zero")) {
      pending = WSP_DRS_TIMER_ZERO;
    } else if (websocketEqualsIgnoreCase(action, "tare")) {
      pending = WSP_DRS_TARE;
    }
    if (pending) {
      const uint32_t group = pending & WSP_DRS_MODE ? WSP_DRS_MODE :
                             pending & WSP_DRS_TIMER ? WSP_DRS_TIMER :
                             pending & WSP_DRS_EXTRACTION ? WSP_DRS_EXTRACTION : 0;
      wsReplacePending(pending, group);
      sendWebsocketStatus(client, "ok");
    } else {
      sendWebsocketStatus(client, "invalid");
    }
    return true;
  }
#endif

  if (websocketEqualsIgnoreCase(command, "display")) {
    if (websocketEqualsIgnoreCase(action, "on")) {
      Serial.println("Websocket display on detected.");
#if HDS_ENABLE_ENERGY_MENU
      requestEnergyDisplay(true);
#else
      b_u8g2Sleep = false;
#endif
      wsReplacePending(WSP_DISPLAY_ON, WSP_DISPLAY_OFF);
      sendWebsocketStatus(client, "ok");
      return true;
    }
    if (websocketEqualsIgnoreCase(action, "off")) {
      Serial.println("Websocket display off detected.");
#if HDS_ENABLE_ENERGY_MENU
      requestEnergyDisplay(false);
#else
      b_u8g2Sleep = true;
#endif
      wsReplacePending(WSP_DISPLAY_OFF, WSP_DISPLAY_ON);
      sendWebsocketStatus(client, "ok");
      return true;
    }
    sendWebsocketStatus(client, "invalid");
    return true;
  }

  if (websocketEqualsIgnoreCase(command, "low_power")) {
    if (websocketEqualsIgnoreCase(action, "on")) {
      Serial.println("Websocket low power mode on detected.");
#if HDS_ENABLE_ENERGY_MENU
      requestEnergyLowPower(true);
#else
      b_websocketLowPowerEnabled = true;
#endif
      wsReplacePending(WSP_LOWPWR_ON, WSP_LOWPWR_OFF);
      sendWebsocketStatus(client, "ok");
      return true;
    }
    if (websocketEqualsIgnoreCase(action, "off")) {
      Serial.println("Websocket low power mode off detected.");
#if HDS_ENABLE_ENERGY_MENU
      requestEnergyLowPower(false);
#else
      b_websocketLowPowerEnabled = false;
#endif
      wsReplacePending(WSP_LOWPWR_OFF, WSP_LOWPWR_ON);
      sendWebsocketStatus(client, "ok");
      return true;
    }
    sendWebsocketStatus(client, "invalid");
    return true;
  }

  if (websocketEqualsIgnoreCase(command, "sleep") ||
      websocketEqualsIgnoreCase(command, "soft_sleep")) {
    if (websocketEqualsIgnoreCase(action, "on")) {
      Serial.println("Websocket soft sleep on detected.");
      wsReplacePending(WSP_SLEEP_ON, WSP_SLEEP_OFF);
      sendWebsocketStatus(client, "ok");
      return true;
    }
    if (websocketEqualsIgnoreCase(action, "off") ||
        websocketEqualsIgnoreCase(action, "wake")) {
      Serial.println("Websocket soft sleep off detected.");
      wsReplacePending(WSP_SLEEP_OFF, WSP_SLEEP_ON | WSP_DISPLAY_OFF);
      sendWebsocketStatus(client, "ok");
      return true;
    }
    sendWebsocketStatus(client, "invalid");
    return true;
  }

  if (websocketEqualsIgnoreCase(command, "power") &&
      websocketEqualsIgnoreCase(action, "off")) {
    Serial.println("Websocket power off detected.");
    sendWebsocketPowerOff(0);
    wsQueuePending(WSP_POWER_OFF);
    sendWebsocketStatus(client, "ok");
    return true;
  }

#if HDS_FEATURE_PULL_OTA
  if (websocketEqualsIgnoreCase(command, "wifi_update")) {
    if (b_pullOtaRunning || b_ota) {
      sendWebsocketError(client, "ota_busy", "an update is already running");
      return true;
    }
    PullOtaTargetVersion target = pullOtaNoTargetVersion();
    if (!action.empty() &&
        !pullOtaParseTargetVersion(action.data(), action.size(), target)) {
      sendWebsocketError(client, "ota_version_invalid",
                         "version must be major.minor.patch");
      return true;
    }
    if (!remoteQueueWifiUpdate(target)) {
      sendWebsocketError(client, "ota_busy", "a start request is already queued");
      return true;
    }
    Serial.println("Websocket WiFi update queued.");
    sendWebsocketStatus(client, "ok");
    return true;
  }
#endif

  return false;
}

bool handleWebsocketTextCommand(AsyncWebSocketClient *client, std::string_view msg) {
  msg = websocketTrimView(msg);

  if (websocketEqualsIgnoreCase(msg, "tare")) {
    requestRemoteTare();
    return true;
  }

  if (handleWebsocketControlCommand(client, msg)) {
    return true;
  }

  const char *space = static_cast<const char *>(memchr(msg.data(), ' ', msg.size()));
  if (space != nullptr && space != msg.data() &&
      handleWebsocketControlCommand(
          client,
          msg.substr(0, static_cast<size_t>(space - msg.data())),
          msg.substr(static_cast<size_t>(space - msg.data()) + 1))) {
    return true;
  }

  if (websocketEqualsIgnoreCase(msg, "rate") ||
      websocketEqualsIgnoreCase(msg, "get_rate")) {
    sendWebsocketRateInfo(client, "ok");
    return true;
  }

  if (websocketStartsWithIgnoreCase(msg, "rate ")) {
    std::string_view value = msg.substr(5);
    unsigned long intervalMs = websocketIntervalForLabel(value);
    if (intervalMs > 0) {
      return setWebsocketRateFromInterval(client, intervalMs);
    }
    return setWebsocketRateFromHz(client, websocketFloatValue(value));
  }

  if (websocketStartsWithIgnoreCase(msg, "interval ")) {
    return setWebsocketRateFromInterval(client, websocketUnsignedValue(msg.substr(9)));
  }

  return false;
}

bool handleWebsocketNamedJsonCommand(AsyncWebSocketClient *client, JsonDocument &doc, const char *key) {
  if (!doc[key].is<const char *>()) {
    return false;
  }

  std::string_view command = websocketTrimView(doc[key].as<const char *>());
  if (!doc["action"].isNull() && !doc["action"].is<const char *>()) {
    sendWebsocketError(client, "invalid_action", "action must be a string");
    return true;
  }
  const char *action = doc["action"].is<const char *>()
                           ? doc["action"].as<const char *>()
                           : "";

  if (websocketEqualsIgnoreCase(command, "rate") && doc["value"].is<const char *>()) {
    return setWebsocketRateFromValue(client, doc["value"].as<const char *>());
  }

  return handleWebsocketControlCommand(client, command, action);
}

static bool websocketHasEmbeddedNul(JsonString text) {
  return text.size() != 0 && memchr(text.c_str(), '\0', text.size()) != nullptr;
}

struct WebsocketJsonReader {
  std::string_view remaining;

  int read() {
    if (remaining.empty()) return -1;
    const auto value = static_cast<unsigned char>(remaining.front());
    remaining.remove_prefix(1);
    return value;
  }

  size_t readBytes(char *out, size_t count) {
    const size_t consumed = remaining.copy(out, count);
    remaining.remove_prefix(consumed);
    return consumed;
  }
};

bool handleWebsocketRateCommand(AsyncWebSocketClient *client, uint8_t *data, size_t len) {
  const std::string_view frame(reinterpret_cast<const char *>(data), len);
  if (frame.find('\0') != std::string_view::npos) {
    return false;
  }
  const std::string_view msg = websocketTrimView(frame);
  if (msg.empty()) {
    return false;
  }
  if (msg.front() != '{') {
    return handleWebsocketTextCommand(client, msg);
  }

  JsonDocument doc;
  WebsocketJsonReader reader{frame};
  const DeserializationError error = deserializeJson(doc, reader);
  if (error || reader.remaining.find_first_not_of(" \t\r\n") != std::string_view::npos) {
    return false;
  }
  for (JsonPairConst field : doc.as<JsonObjectConst>()) {
    if (websocketHasEmbeddedNul(field.key()) ||
        websocketHasEmbeddedNul(field.value().as<JsonString>())) {
      return false;
    }
  }

  if (doc["rate_hz"].is<float>()) {
    return setWebsocketRateFromHz(client, doc["rate_hz"].as<float>());
  }

  if (doc["hz"].is<float>()) {
    return setWebsocketRateFromHz(client, doc["hz"].as<float>());
  }

  if (doc["rate"].is<const char *>()) {
    unsigned long intervalMs = websocketIntervalForLabel(doc["rate"].as<const char *>());
    if (intervalMs > 0) {
      return setWebsocketRateFromInterval(client, intervalMs);
    }
  }

  if (doc["interval_ms"].is<unsigned long>()) {
    return setWebsocketRateFromInterval(client, doc["interval_ms"].as<unsigned long>());
  }

  static const char *kControlKeys[] = {
      "events", "tare", "timer", "display", "low_power", "sleep", "soft_sleep", "power"};
  for (const char *key : kControlKeys) {
    if (doc[key].is<const char *>()) {
      const auto action = websocketTrimView(doc[key].as<const char *>());
      if (strcmp(key, "tare") == 0 && action.empty()) {
        return false;
      }
      return handleWebsocketControlCommand(client, key, action);
    }
    if (doc[key].is<bool>() && strcmp(key, "power") != 0) {
      return handleWebsocketControlCommand(client, key, doc[key].as<bool>() ? "on" : "off");
    }
  }

  if (handleWebsocketNamedJsonCommand(client, doc, "command")) {
    return true;
  }

  if (handleWebsocketNamedJsonCommand(client, doc, "cmd")) {
    return true;
  }

  return false;
}

void setupWebsocketEvents() {
  websocket.onEvent([](
                      AsyncWebSocket *server, AsyncWebSocketClient *client,
                      AwsEventType type, void *arg, uint8_t *data, size_t len) {
    if (b_ota && (type == WS_EVT_CONNECT || type == WS_EVT_DATA)) {
      client->close();
      return;
    }
    if (type == WS_EVT_CONNECT) {
#if HDS_ENABLE_ENERGY_MENU
      recordEnergyActivity();
#endif
      server->cleanupClients(4);
      if (server->count() > 4) {
        client->close();
      }
      g_websocketClientCount.store(server->count(), std::memory_order_relaxed);
      Serial.printf("Client %u connected\n", client->id());
      client->setCloseClientOnQueueFull(false);
      client->client()->setAckTimeout(30000);
    } else if (type == WS_EVT_DISCONNECT) {
      Serial.printf("Client %u disconnected\n", client->id());
      g_websocketClientCount.store(server->count(), std::memory_order_relaxed);
      if (!websocketHasClients()) {
        weightWebsocketNotifyInterval = WEBSOCKET_DEFAULT_NOTIFY_INTERVAL_MS;
        b_websocketEventsEnabled = false;
      }
    } else if (type == WS_EVT_ERROR) {
      Serial.printf("WebSocket error on client %u: code=%u reason=%.*s\n",
                    client->id(), arg ? *((uint16_t *)arg) : 0,
                    (int)len, (len && data) ? (const char *)data : "");
    } else if (type == WS_EVT_PONG) {
      Serial.printf("Pong received from client %u\n", client->id());
    }
    if (type == WS_EVT_DATA) {
      AwsFrameInfo *info = (AwsFrameInfo *)arg;
      if (info->final && info->index == 0 && info->len == len && info->opcode == WS_TEXT) {
        if (info->len > WS_CONTROL_MAX_FRAME_BYTES) {
          sendWebsocketError(client, "frame_too_large", "control frame too large");
          return;
        }
        Serial.printf("Websocket recv: %.*s\n", static_cast<int>(len),
                      reinterpret_cast<const char *>(data));
        if (!handleWebsocketRateCommand(client, data, len)) {
          sendWebsocketError(client, "unknown_command",
                             "unrecognized or malformed command");
        }
      }
    }
  });
}
#endif
#endif
