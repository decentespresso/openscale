#include <Arduino.h>
#include <cstring>
#include "config.h"

#include "parameter.h"
#include "scale_drift.h"
#if HDS_ENABLE_HDS_DRS
#include "hds_drs.h"
#include "hds_drs_guide_transfer.h"
#endif
#if HDS_ENABLE_ENERGY_MENU
#include "energy_idle_wake.h"
void applyEnergyDisplayCommand(bool enabled);
void applyEnergyLowPowerCommand();
void applyEnergyFeatureTransition(EnergyFeature feature, bool wasEnabled, bool isEnabled);
bool initEnergyPowerManagement();
bool applyEnergyLightSleepSetting(bool enabled);
bool setEnergyLightSleepEnabled(bool enabled);
void refreshEnergyIdleWakeForRuntimeState();
bool setEnergyPerformanceCritical(bool required);
void serviceEnergyPowerManagement();
bool setEnergyIdleWakeEnabled(bool enabled);
uint32_t energyWsRunnableMask(uint32_t pending);
void waitForEnergyMainLoopWork();
#endif

#include "storage.h"
#include "app_prompt.h"
#include "power.h"
#include "gyro.h"
#include "display.h"
#include "declare.h"
#if HDS_FEATURE_WIFI
#include "wifi_setup.h"
#include <WiFi.h>
#endif
#if HDS_FEATURE_WEBSERVER
#include "webserver.h"
#endif
#include "websocket.h"
#if HDS_FEATURE_ELEGANT_OTA
#include "wifi_ota.h"
#endif
#if HDS_ENABLE_GRINDER
static float grinderStartWeight();
static bool grinderAutoTareScale();
#include "grinder_runtime.h"
#endif
#if HDS_ENABLE_PRESSENSOR
#include "pressensor_runtime.h"
#endif
#include "integration_settings.h"
#if HDS_FEATURE_PULL_OTA
#include "pull_ota.h"
#include "ota_rollback.h"
#include "custom_build_ota.h"
#elif HDS_CUSTOM_BUILD
#include "custom_ota_public_key.h"
#endif


static void serviceMenuEditor();
#include "menu.h"
#include "ble.h"
#include "usbcomm.h"
#include "fuel_gauge.h"
#include "finger_detection.h"
#include "timing.h"
#include "tap_detection.h"
#include "scale_signal.h"
#include "weighing_frame.h"
#include "boot_startup.h"
#include "usb_low_voltage_boot.h"
#if HDS_ENABLE_HDS_DRS
#include "hds_drs_recipe_oled.h"
#endif

#if HDS_ENABLE_GRINDER
#ifndef GRINDER_MENU_CHORD_HOLD_MS
#define GRINDER_MENU_CHORD_HOLD_MS 500
#endif
#endif
bool handleMenuChord();

constexpr unsigned long BUTTON_POLL_INTERVAL_MS = 2;

bool anyScaleButtonPressed() {
  return digitalRead(BUTTON_CIRCLE) == LOW || digitalRead(BUTTON_SQUARE) == LOW;
}

void resetReleasedScaleButtons() {
  const uint16_t debounceDelay = config1.getDebounceDelay();
  config1.setDebounceDelay(0);
  buttonCircle.init(BUTTON_CIRCLE);
  buttonCircle.checkState(HIGH);
  buttonCircle.checkState(HIGH);
  buttonSquare.init(BUTTON_SQUARE);
  buttonSquare.checkState(HIGH);
  buttonSquare.checkState(HIGH);
  config1.setDebounceDelay(debounceDelay);
}

bool buttonChecksSuppressedUntilRelease() {
  if (!b_buttonChordSuppressUntilRelease) {
    return false;
  }
  if (usbWakeChordPending && handleMenuChord()) return true;
  if (!anyScaleButtonPressed()) {
    resetReleasedScaleButtons();
    usbWakeChordPending = false;
    b_buttonChordSuppressUntilRelease = false;
  }
  return true;
}

#if HDS_ENABLE_ENERGY_MENU
constexpr unsigned long ENERGY_ADC_SIGNAL_TIMEOUT_MS = 301;
constexpr unsigned long ENERGY_ADC_RECOVERY_START_MS = 1501;
constexpr unsigned long ENERGY_ADC_RECOVERY_RETRY_MS = 5001;
constexpr unsigned long ENERGY_USB_FALLBACK_POLL_MS = 10;
constexpr unsigned long ENERGY_BUTTON_RESPONSE_BOOST_MS = 50;

bool energyLightSleepButtonWake(uint64_t wakeMask) {
  return (wakeMask & energyLightSleepWakePinMask((gpio_num_t)BUTTON_CIRCLE)) != 0 ||
         (wakeMask & energyLightSleepWakePinMask((gpio_num_t)BUTTON_SQUARE)) != 0;
}

bool clearEnergyLightSleepProfileSelection() {
  energyPolicy.settings.select(EnergyFeature::LightSleep, false);
  energyPolicy.settings.select(EnergyFeature::LightSleepPlus, false);
  const bool lightStored = energyStoreFeature(EnergyFeature::LightSleep, false);
  const bool plusStored = energyStoreFeature(EnergyFeature::LightSleepPlus, false);
  updateEnergyMenuRow(EnergyFeature::LightSleep);
  return lightStored && plusStored;
}

bool energySerialTransportActive() {
#ifdef USB_DET
  return b_usbLinked || digitalRead(USB_DET) == LOW;
#else
  return true;
#endif
}

bool energyLightSleepAllowedByUsbPolicy() {
  return energyPolicy.settings.lightSleepAllowed(energySerialTransportActive());
}

bool energyUsbSleepTestActive() {
  return energyPolicy.settings.usbSleepTestActive();
}

bool setEnergyIdleWakeEnabled(bool enabled) {
  const bool scaleWakeEnabled = !b_softSleep;
  const bool usbWakeEnabled =
    !energyPolicy.featureEnabled(EnergyFeature::UsbSleepTest);
  if (enabled == energyIdle.wakeInterruptsAttached &&
      scaleWakeEnabled == energyIdle.scaleWakeEnabled &&
      usbWakeEnabled == energyIdle.usbWakeEnabled) return true;
  uint64_t rtcWakeMask = 0;
  if (!setEnergyLightSleepWakeSourceEnabled(
        enabled, scaleWakeEnabled, usbWakeEnabled, &rtcWakeMask)) {
    if (energyIdle.wakeInterruptsAttached) {
      detachInterrupt(digitalPinToInterrupt(SCALE_DOUT));
      detachInterrupt(digitalPinToInterrupt(BUTTON_CIRCLE));
      detachInterrupt(digitalPinToInterrupt(BUTTON_SQUARE));
#ifdef USB_DET
      detachInterrupt(digitalPinToInterrupt(USB_DET));
#endif
      energyIdle.wakeInterruptsAttached = false;
    }
    energyIdle.scaleWakeFallback = false;
    energyIdle.circleButtonWakeFallback = false;
    energyIdle.squareButtonWakeFallback = false;
    energyIdle.usbWakeFallback = false;
    energyIdle.rtcWakeMask = 0;
    return false;
  }
  const bool interruptsChanged = enabled != energyIdle.wakeInterruptsAttached;
  if (interruptsChanged && enabled) {
    attachInterruptArg(digitalPinToInterrupt(SCALE_DOUT), energyMainLoopWakeIsr,
                       energyIdle.mainTask, FALLING);
    attachInterruptArg(digitalPinToInterrupt(BUTTON_CIRCLE), energyMainLoopWakeIsr,
                       energyIdle.mainTask, FALLING);
    attachInterruptArg(digitalPinToInterrupt(BUTTON_SQUARE), energyMainLoopWakeIsr,
                       energyIdle.mainTask, FALLING);
#ifdef USB_DET
    attachInterruptArg(digitalPinToInterrupt(USB_DET), energyMainLoopWakeIsr,
                       energyIdle.mainTask, FALLING);
#endif
  } else if (interruptsChanged) {
    detachInterrupt(digitalPinToInterrupt(SCALE_DOUT));
    detachInterrupt(digitalPinToInterrupt(BUTTON_CIRCLE));
    detachInterrupt(digitalPinToInterrupt(BUTTON_SQUARE));
#ifdef USB_DET
    detachInterrupt(digitalPinToInterrupt(USB_DET));
#endif
  }
  energyIdle.wakeInterruptsAttached = enabled;
  energyIdle.scaleWakeEnabled = scaleWakeEnabled;
  energyIdle.usbWakeEnabled = usbWakeEnabled;
  energyIdle.scaleWakeFallback = enabled && scaleWakeEnabled &&
    !energyLightSleepWakePinSupported((gpio_num_t)SCALE_DOUT);
  energyIdle.circleButtonWakeFallback = enabled &&
    !energyLightSleepWakePinSupported((gpio_num_t)BUTTON_CIRCLE);
  energyIdle.squareButtonWakeFallback = enabled &&
    !energyLightSleepWakePinSupported((gpio_num_t)BUTTON_SQUARE);
#ifdef USB_DET
  energyIdle.usbWakeFallback = enabled && usbWakeEnabled &&
    !energyLightSleepWakePinSupported((gpio_num_t)USB_DET);
#else
  energyIdle.usbWakeFallback = enabled && usbWakeEnabled;
#endif
  energyIdle.rtcWakeMask = rtcWakeMask;
  return true;
}

bool initEnergyIdleWake() {
  if (energyIdle.lightSleepCallbackRegistered) return true;
  energyIdle.lightSleepCallbackRegistered =
    registerEnergyMainLoopLightSleepCallback(&energyIdle);
  return energyIdle.lightSleepCallbackRegistered;
}

bool setEnergyLightSleepEnabled(bool enabled) {
  if (enabled) {
    if (!energyPowerManagement.ready() ||
        !energyIdle.lightSleepCallbackRegistered ||
        !setEnergyIdleWakeEnabled(true)) {
      setEnergyIdleWakeEnabled(false);
      applyEnergyLightSleepSetting(false);
      return false;
    }
    if (applyEnergyLightSleepSetting(true)) return true;
    setEnergyIdleWakeEnabled(false);
    applyEnergyLightSleepSetting(false);
    return false;
  }
  const bool powerManagementDisabled = applyEnergyLightSleepSetting(false);
  const bool wakeDisabled = setEnergyIdleWakeEnabled(false);
  return powerManagementDisabled && wakeDisabled;
}

void refreshEnergyIdleWakeForRuntimeState() {
  if (!energyPolicy.featureEnabled(EnergyFeature::LightSleep) ||
      setEnergyIdleWakeEnabled(true)) return;
  setEnergyLightSleepEnabled(false);
  clearEnergyLightSleepProfileSelection();
  Serial.println("[energy] Light Sleep disabled after wake source failure");
}

bool serviceEnergyLightSleepWakeRestore() {
  if (!energyIdle.wakePinsNeedRestore.exchange(0)) return false;
  const uint64_t wakeMask = esp_sleep_get_wakeup_cause() == ESP_SLEEP_WAKEUP_EXT1
                              ? esp_sleep_get_ext1_wakeup_status()
                              : 0;
  const bool restored = restoreEnergyLightSleepWakePins(energyIdle.rtcWakeMask);
  pinMode(SCALE_DOUT, INPUT);
  pinMode(BUTTON_CIRCLE, INPUT_PULLUP);
  pinMode(BUTTON_SQUARE, INPUT_PULLUP);
#ifdef USB_DET
  pinMode(USB_DET, INPUT_PULLUP);
#endif
  if (!restored) {
    setEnergyLightSleepEnabled(false);
    clearEnergyLightSleepProfileSelection();
    Serial.println("[energy] Light Sleep disabled after wake pin restore failure");
    return false;
  }
  energyIdle.lastLightSleepWakeMask = wakeMask;
  if (!energyLightSleepButtonWake(wakeMask) && !anyScaleButtonPressed()) return false;
  const unsigned long wakeAt = millis();
  energyIdle.buttonGestureActive = true;
  energyIdle.lastButtonActivityAt = wakeAt;
  energyIdle.lastLightSleepButtonWakeAt = wakeAt;
  energyIdle.lastLightSleepButtonPollAt = 0;
  energyIdle.lastLightSleepButtonEventAt = 0;
  energyIdle.lightSleepButtonTracePending = true;
  energyIdle.lightSleepButtonWakeCount++;
  return true;
}

bool serviceEnergyButtonGesture(unsigned long now) {
  if (!energyPolicy.featureEnabled(EnergyFeature::LightSleep)) return true;
  if (anyScaleButtonPressed()) {
    energyIdle.buttonGestureActive = true;
    energyIdle.lastButtonActivityAt = now;
  } else if (energyIdle.buttonGestureActive &&
             now - energyIdle.lastButtonActivityAt > DOUBLECLICK_DELAY) {
    energyIdle.buttonGestureActive = false;
    energyIdle.lightSleepButtonTracePending = false;
  }
  return energyIdle.buttonGestureActive;
}

bool energyResponsiveButtonBoostActive(unsigned long now) {
  return energyPolicy.featureEnabled(EnergyFeature::LightSleep) &&
         energyIdle.buttonGestureActive &&
         now - energyIdle.lastButtonActivityAt <= ENERGY_BUTTON_RESPONSE_BOOST_MS;
}

bool energyButtonQualifying() {
  return pressDebouncePending(millis(), config1.getDebounceDelay() + BUTTON_POLL_INTERVAL_MS);
}

bool energyPressNeedsEarlyPoll() {
  if (b_ota || !energyPolicy.featureEnabled(EnergyFeature::LightSleep)) return false;
  if (energyIdle.buttonGestureActive &&
      !hdsIntervalElapsed(millis(), energyIdle.lastButtonPoll, BUTTON_POLL_INTERVAL_MS)) return false;
  return (buttonCircle.getLastButtonState() == HIGH && buttonCircle.isPressedRaw()) ||
         (buttonSquare.getLastButtonState() == HIGH && buttonSquare.isPressedRaw());
}

uint32_t energyWsRunnableMask(uint32_t pending) {
  if (!pending || b_ota || (pending & (WSP_SLEEP_ON | WSP_SLEEP_OFF)) ||
      !energyButtonQualifying()) return pending;
  const uint32_t deferrable = WSP_DISPLAY_ON | WSP_DISPLAY_OFF | WSP_DISPLAY_RESTORE |
    WSP_LOWPWR_ON | WSP_LOWPWR_OFF | WSP_SET_SAMPLES | WSP_BLE_GYRO;
  return pending & ~deferrable;
}

bool energyMainLoopHasPendingWork() {
  if (otaDisplayState != OTA_DISPLAY_NONE || b_powerOff) return true;
  if (wsPendingMask != 0) {
    portENTER_CRITICAL(&wsPendingMux);
    const uint32_t pending = wsPendingMask;
    portEXIT_CRITICAL(&wsPendingMux);
    if (energyWsRunnableMask(pending)) return true;
  }
  if (b_softSleep || b_usbLinked || chargingUiActive()) return false;
  return digitalRead(SCALE_DOUT) == LOW ||
         (!b_bootTare && !b_tareByButton && !scaleSignal.invalid && hasRemoteTareRequest());
}

bool energyMainLoopCanBlock() {
  const bool usbSleepTest = energyUsbSleepTestActive();
  const bool chargingBlocksSleep = !usbSleepTest &&
    (b_showChargingUI || b_is_charging ||
     GPIO_power_on_with == BATTERY_CHARGING);
  if (!energyLightSleepAllowedByUsbPolicy() ||
      b_ota || b_pullOtaRunning || b_menu || b_calibration ||
      chargingBlocksSleep) {
    return false;
  }
#if HDS_ENABLE_GRINDER
  if (grinderRuntimeKeepsAwake()) return false;
#endif
#if HDS_FEATURE_WIFI && !HDS_FEATURE_WEBSERVER
  if (b_wifiEnabled) return false;
#endif
  return true;
}

unsigned long energyMainLoopWaitMs(unsigned long now) {
  const bool weighing = !b_softSleep && !b_usbLinked && !chargingUiActive();
  const bool timedOut = weighing && scale.getSignalTimeoutFlag();
  unsigned long waitMs = 200;
  if (timedOut) {
    const unsigned long dataWait = EnergyRuntimePolicy::timeUntil(
      now, energyIdle.lastScaleData, ENERGY_ADC_RECOVERY_START_MS);
    const unsigned long recoveryWait = EnergyRuntimePolicy::timeUntil(
      now, energyIdle.lastScaleRecovery, ENERGY_ADC_RECOVERY_RETRY_MS);
    waitMs = max(dataWait, recoveryWait);
  } else if (weighing) {
    waitMs = EnergyRuntimePolicy::timeUntil(
      now, energyIdle.lastScaleData, ENERGY_ADC_SIGNAL_TIMEOUT_MS);
  }

  if (weighing && energyIdle.scaleWakeFallback) {
    const float conversionMs = scale.getConversionTime();
    const unsigned long scalePollMs = isfinite(conversionMs) && conversionMs >= 1.0f
      ? static_cast<unsigned long>(ceilf(conversionMs))
      : ADS1232_DEFAULT_CONVERSION_MS;
    const unsigned long pollWait = timedOut ? scalePollMs : EnergyRuntimePolicy::timeUntil(
      now, energyIdle.lastScaleData, max(1UL, scalePollMs));
    waitMs = EnergyRuntimePolicy::earlier(waitMs, pollWait);
  }

  if (energyIdle.circleButtonWakeFallback ||
      energyIdle.squareButtonWakeFallback) {
    waitMs = EnergyRuntimePolicy::earlier(waitMs, BUTTON_POLL_INTERVAL_MS);
  }

  if (energyIdle.usbWakeFallback) {
    waitMs = EnergyRuntimePolicy::earlier(waitMs, ENERGY_USB_FALLBACK_POLL_MS);
  }

  if (anyScaleButtonPressed() || energyIdle.buttonGestureActive) {
    waitMs = EnergyRuntimePolicy::earlier(
      waitMs, EnergyRuntimePolicy::timeUntil(
        now, energyIdle.lastButtonPoll, BUTTON_POLL_INTERVAL_MS));
  }

  const bool weightOutputActive = b_weight_in_serial || b_usbweight_enabled ||
                                  bleHasLiveClient()
#if HDS_FEATURE_WEBSOCKET
                                  || (b_wifiEnabled && websocketHasClients())
#endif
                                  ;
  if (weighing && !scaleSignal.invalid && !b_adc_recovery_active && weightOutputActive) {
    waitMs = EnergyRuntimePolicy::earlier(
      waitMs, EnergyRuntimePolicy::timeUntil(
        now, energyIdle.lastWeightTick, WEIGHT_BASE_INTERVAL_MS));
  }

  if (weighing && !b_bootTare && !scaleSignal.invalid) {
    if (b_tareByButton) {
      waitMs = EnergyRuntimePolicy::earlier(waitMs,
        EnergyRuntimePolicy::timeUntil(now, t_tareByButton, i_tareDelay + 1UL));
    }
    if (!tapDetectionGated) {
      waitMs = EnergyRuntimePolicy::earlier(waitMs, tapDetector.nextWaitMs(now));
    }
  }
  if (weighing && !b_u8g2Sleep) {
    if (energyRuntime.oledFrames.weighingFramePending) {
      waitMs = EnergyRuntimePolicy::earlier(waitMs,
        EnergyRuntimePolicy::timeUntil(now, t_oled_refresh, i_oled_print_interval));
    }
    if (stopWatch.isRunning() && !appPromptScrollState.visible) {
      waitMs = EnergyRuntimePolicy::earlier(waitMs, 1000 - now % 1000);
    }
    if (appPromptScrollState.visible && appPromptScrollState.textWidth > LCDWidth) {
      const unsigned long scrollWait = appPromptScrollWaitMs(
        appPromptScrollState, appPromptScrollState.textWidth, LCDWidth, t_oled_refresh);
      waitMs = EnergyRuntimePolicy::earlier(
        waitMs, EnergyRuntimePolicy::timeUntil(now, t_oled_refresh, scrollWait));
    }
#if HDS_ENABLE_HDS_DRS
    if (!b_softSleep && drsGuideCueScroll.visible && drsGuideCueScroll.textWidth > drsRecipeCueViewport()) {
      const auto scrollWait = appPromptScrollWaitMs(drsGuideCueScroll, drsGuideCueScroll.textWidth,
                                                   drsRecipeCueViewport(), t_oled_refresh);
      waitMs = EnergyRuntimePolicy::earlier(
        waitMs, EnergyRuntimePolicy::timeUntil(now, t_oled_refresh, scrollWait));
    }
#endif
  }
  waitMs = EnergyRuntimePolicy::earlier(waitMs, 200);
  waitMs = EnergyRuntimePolicy::earlier(waitMs, bleResponseWaitMs(now));
  waitMs = EnergyRuntimePolicy::earlier(waitMs, fuelGaugeWaitMs(now));
  if (!b_softSleep && fuelGaugeLegacyHardware()) {
    waitMs = EnergyRuntimePolicy::earlier(
      waitMs, EnergyRuntimePolicy::timeUntil(
        now, t_batteryRefresh, i_batteryRefreshTareInterval + 1UL));
  }

#if HDS_FEATURE_WIFI
  if (b_wifiEnabled) {
    waitMs = EnergyRuntimePolicy::earlier(waitMs, WIFI_SUPERVISE_INTERVAL_MS);
  }
#endif

  if (bleHasLiveClient() && b_requireHeartBeat) {
    unsigned long heartbeatWait = max(
      EnergyRuntimePolicy::timeUntil(now, t_firstConnect, HEARTBEAT_TIMEOUT + 1),
      EnergyRuntimePolicy::timeUntil(now, t_heartBeat, HEARTBEAT_TIMEOUT + 1));
    if (t_lastDisconnectAttempt != 0) {
      heartbeatWait = max(
        heartbeatWait,
        EnergyRuntimePolicy::timeUntil(
          now, t_lastDisconnectAttempt, HEARTBEAT_DISCONNECT_RETRY_INTERVAL));
    }
    waitMs = EnergyRuntimePolicy::earlier(waitMs, heartbeatWait);
  }
  return waitMs;
}

void waitForEnergyMainLoopWork() {
  if (!energyMainLoopCanBlock() || energyMainLoopHasPendingWork()) return;
  const unsigned long waitMs = energyMainLoopWaitMs(millis());
  if (waitMs == 0) return;
  TickType_t waitTicks = pdMS_TO_TICKS(waitMs);
  if (waitTicks == 0) waitTicks = 1;
  if (energyPowerManagement.setIdleWait(true)) {
    ulTaskNotifyTake(pdTRUE, waitTicks);
    if (energyPowerManagement.setIdleWait(false)) return;
    serviceEnergyLightSleepWakeRestore();
  }
  setEnergyLightSleepEnabled(false);
  clearEnergyLightSleepProfileSelection();
  Serial.println("[energy] Light Sleep disabled after idle lock failure");
}

void trackEnergyButtonInputs(unsigned long now, uint8_t circle, uint8_t square) {
  const unsigned long sampleAge = now - scaleSignal.lastSampleAt;
  if (circle == square || !energyPolicy.featureEnabled(EnergyFeature::LightSleep) ||
      b_menu || b_calibration || b_softSleep || b_usbLinked || chargingUiActive() ||
      b_bootTare || b_bootFreshTarePending || b_weight_quick_zero || b_tareByButton ||
      b_adc_recovery_active || scaleSignal.invalid || !isfinite(f_current_raw_value) ||
      sampleAge > DEFAULT_SIGNAL_TIMEOUT_MS || (t_tareStatus && sampleAge >= now - t_tareStatus) ||
      hasRemoteTareRequest()) {
    cancelPressDebounce();
    return;
  }
  trackPressDebounce(circle_press_data, circle == LOW && buttonCircle.getLastButtonState() == HIGH, now);
  trackPressDebounce(square_press_data, square == LOW && buttonSquare.getLastButtonState() == HIGH, now);
}
#endif

bool serviceScaleButtonInputs(bool forcePoll) {
  const bool buttonInputAllowed = !b_ota
      && !buttonChecksSuppressedUntilRelease()
      && !handleMenuChord()
      ;
  if (!buttonInputAllowed) {
#if HDS_ENABLE_ENERGY_MENU
    cancelPressDebounce();
    if (!b_ota) {
      energyIdle.lastButtonPoll = millis();
      serviceEnergyButtonGesture(energyIdle.lastButtonPoll);
    }
#endif
    return false;
  }
  const unsigned long buttonNow = millis();
#if HDS_ENABLE_ENERGY_MENU
  const bool gestureWasActive = energyIdle.buttonGestureActive;
  const bool gestureActive = serviceEnergyButtonGesture(buttonNow);
  const bool gestureExpired = gestureWasActive && !gestureActive;
  const bool buttonPollDue = forcePoll || gestureExpired ||
    (gestureActive &&
     hdsIntervalElapsed(buttonNow, energyIdle.lastButtonPoll, BUTTON_POLL_INTERVAL_MS));
  if (buttonPollDue) energyIdle.lastButtonPoll = buttonNow;
#else
  static unsigned long lastButtonPoll = 0;
  const bool buttonPollDue = forcePoll ||
    hdsIntervalElapsed(buttonNow, lastButtonPoll, BUTTON_POLL_INTERVAL_MS);
  if (buttonPollDue) lastButtonPoll = buttonNow;
#endif
  if (!buttonPollDue) return false;
#if HDS_ENABLE_ENERGY_MENU
  if (forcePoll && energyIdle.lightSleepButtonTracePending &&
      energyIdle.lastLightSleepButtonPollAt == 0) {
    energyIdle.lastLightSleepButtonPollAt = buttonNow;
  }
  const uint8_t previousCircleState = buttonCircle.getLastButtonState();
  const uint8_t previousSquareState = buttonSquare.getLastButtonState();
  const uint8_t circle = config1.readButton(BUTTON_CIRCLE);
  const uint8_t square = config1.readButton(BUTTON_SQUARE);
  trackEnergyButtonInputs(buttonNow, circle, square);
  buttonCircle.checkState(circle);
  buttonSquare.checkState(square);
  if ((previousCircleState == LOW && buttonCircle.getLastButtonState() == HIGH) ||
      (previousSquareState == LOW && buttonSquare.getLastButtonState() == HIGH)) {
    energyIdle.lastButtonActivityAt = millis();
    energyIdle.buttonGestureActive = true;
  }
#else
  buttonCircle.check();
  buttonSquare.check();
#endif
  return true;
}

#if HDS_ENABLE_ENERGY_MENU
void primeScaleButtonInputs() {
  buttonCircle.check();
  buttonSquare.check();
  const unsigned long startedAt = millis();
  while (millis() - startedAt < config1.getDebounceDelay()) {
    delay(BUTTON_POLL_INTERVAL_MS);
  }
  buttonCircle.check();
  buttonSquare.check();
  serviceEnergyButtonGesture(millis());
}

void finishEnergyButtonWakeDebounce() {
  if (energyPolicy.settings.lightSleepPlusActive()) return;
  const unsigned long startedAt = millis();
  const unsigned long debounceMs = config1.getDebounceDelay();
  while ((buttonCircle.isPressedRaw() && buttonCircle.getLastButtonState() != LOW) ||
         (buttonSquare.isPressedRaw() && buttonSquare.getLastButtonState() != LOW)) {
    if (millis() - startedAt >= debounceMs + BUTTON_POLL_INTERVAL_MS) break;
    delay(BUTTON_POLL_INTERVAL_MS);
    if (!serviceScaleButtonInputs(true)) break;
  }
}
#endif

void adsDebugCallback(const ADS1232DebugInfo& info) {
  static unsigned long lastDebugPrint = 0;
  unsigned long now = millis();

  if (now - lastDebugPrint >= 1000) {
    Serial.println("=== ADS1232 Debug Info ===");
    Serial.print("Timestamp: "); Serial.println(info.timestamp);
    Serial.print("Raw Value: "); Serial.print(info.rawValue);
    Serial.print(" | Smoothed: "); Serial.println(info.smoothedValue);
    Serial.print("Tare Offset: "); Serial.println(info.tareOffset);
    Serial.print("Conv Time: "); Serial.print(info.conversionTimeMs, 3);
    Serial.print("ms | SPS: "); Serial.println(info.sps, 2);
    Serial.print("Samples: "); Serial.print(info.samplesInUse);
    Serial.print(" | Valid: "); Serial.print(info.validSamples);
    Serial.print(" | Read Index: "); Serial.println(info.readIndex);

    Serial.print("Flags - OutOfRange: "); Serial.print(scaleLastConversionOutOfRange(info));
    Serial.print(" | SignalTimeout: "); Serial.println(info.signalTimeout);
    Serial.println("==========================");

    lastDebugPrint = now;
  }
}


void aceButtonHandleEvent(AceButton *button, uint8_t eventType, uint8_t buttonState) {
  power_off(-1);
  const bool chargingUi = chargingUiActive();
#if HDS_ENABLE_ENERGY_MENU
  if (!chargingUi && b_u8g2Sleep && !energyRuntime.explicitDisplayOff) {
    u8g2.setPowerSave(0);
    b_u8g2Sleep = false;
  }
#else
  if (!chargingUi && b_u8g2Sleep) {
    u8g2.setPowerSave(0);
    b_u8g2Sleep = false;
  }
#endif
  if (!chargingUi && b_softSleep) {
    Serial.println("Exit Soft Sleep.");
    wakeScaleFromSoftSleep("button soft wake");
  }
#if HDS_ENABLE_ENERGY_MENU
  if (!chargingUi && !energyRuntime.explicitDisplayOff) {
    u8g2.setContrast(255);
    b_websocketLowPowerEnabled = false;
    energyRuntime.requestedDisplayContrast = 255;
  }
#else
  if (!chargingUi) {
    u8g2.setContrast(255);
    b_websocketLowPowerEnabled = false;
  }
#endif
  int pin = button->getPin();
  if (handleMenuInfoPageButton(pin, eventType)) return;
#if HDS_ENABLE_HDS_DRS
  if (drsUi.confirming) {
    if (eventType == AceButton::kEventPressed) recordEnergyActivity();
    if (eventType == AceButton::kEventReleased || eventType == AceButton::kEventLongPressed) {
      const bool hold = eventType == AceButton::kEventLongPressed;
      if (pin == BUTTON_CIRCLE) drsUi.discard = !drsUi.discard;
      else if (!hold && drsUi.discard) drsLeaveBrew();
      else drsUi.confirming = false;
      if (hold) b_buttonChordSuppressUntilRelease = true;
    }
    return;
  }
  if (eventType == AceButton::kEventPressed && b_menu) {
    drsUi.untouched = false;
    invalidateMenuFrame();
  }
  if (eventType == AceButton::kEventDoubleClicked && hdsDrsIsActive() &&
      (pin == BUTTON_SQUARE || b_extraction || b_menu || hdsDrsBrewStartBusy())) return;
#endif
  switch (eventType) {
    case AceButton::kEventPressed:
#if HDS_ENABLE_ENERGY_MENU
      if (energyIdle.lightSleepButtonTracePending) {
        energyIdle.lastLightSleepButtonEventAt = millis();
        energyIdle.lightSleepButtonTracePending = false;
      }
#endif
#ifdef BUZZER
      if (GPIO_power_on_with != BATTERY_CHARGING)
        buzzer.beep(1, BUZZER_DURATION);
#endif
      if (b_menu) {
        recordEnergyActivity();
        if (pin == BUTTON_CIRCLE) {
          b_menuCirclePressPending = true;
          b_menuCircleLongHandled = false;
        } else if (pin == BUTTON_SQUARE) {
          b_menuSquarePressPending = true;
          b_menuSquareLongHandled = false;
        }
        break;
      }
      switch (pin) {
        case BUTTON_CIRCLE:
          buttonCircle_Pressed();
          break;
        case BUTTON_SQUARE:
          buttonSquare_Pressed();
          break;
      }
      break;
    case AceButton::kEventDoubleClicked:
      switch (pin) {
        case BUTTON_CIRCLE:
          buttonCircle_DoubleClicked();
          break;
        case BUTTON_SQUARE:
          buttonSquare_DoubleClicked();
          break;
      }
      break;
    case AceButton::kEventLongPressed:
      if (pin == BUTTON_CIRCLE && b_menuCirclePressPending) {
        b_menuCircleLongHandled = true;
        navigateMenu(-1);
        break;
      }
      if (pin == BUTTON_SQUARE && b_menuSquarePressPending) {
        b_menuSquareLongHandled = true;
        backMenu();
        break;
      }
      switch (pin) {
        case BUTTON_CIRCLE:
          buttonCircle_LongPressed();
          break;
        case BUTTON_SQUARE:
          buttonSquare_LongPressed();
          break;
      }
      break;
    case AceButton::kEventReleased:
      if (pin == BUTTON_CIRCLE && b_menuCirclePressPending) {
        if (!b_menuCircleLongHandled && b_menu) navigateMenu(1);
        b_menuCirclePressPending = false;
        b_menuCircleLongHandled = false;
        break;
      }
      if (pin == BUTTON_SQUARE && b_menuSquarePressPending) {
        if (!b_menuSquareLongHandled && b_menu) selectMenu();
        b_menuSquarePressPending = false;
        b_menuSquareLongHandled = false;
        break;
      }
      switch (pin) {
        case BUTTON_CIRCLE:
          buttonCircle_Released();
          break;
        case BUTTON_SQUARE:
          buttonSquare_Released();
          break;
      }
      break;
  }
}

void scaleTimerLegacy() {
#if HDS_ENABLE_HDS_DRS
  if (hdsDrsIsActive()) {
    if (hdsDrsSelectedRecipe() && drsRecipeStart == DrsRecipeStart::Failed) hdsDrsRequestRecipeStart();
    else if (!b_extraction) hdsDrsEnterExtraction();
    else if (stopWatch.isRunning() || hdsDrsRecipeArming()) hdsDrsTimerStop();
    else if (drsBrewResult.valid || stopWatch.elapsed() != 0 ||
             (drsBrewMode && drsShotTiming.id && !drsEspressoAwaitingDrop)) hdsDrsResetForNextShot();
    else hdsDrsTimerStart();
    return;
  }
#endif
  if (stopWatch.isRunning() == false) {
    if (stopWatch.elapsed() == 0) {
      stopWatch.start();
      recordEnergyActivity();
      Serial.println("Timer Start");
    }
    if (stopWatch.elapsed() > 0) {
      stopWatch.reset();
      recordEnergyActivity();
      Serial.println("Timer Reset");
    }
  } else {
    stopWatch.stop();
    recordEnergyActivity();
    Serial.println("Timer Stop");
  }
}

void scaleTimer() {
#if HDS_ENABLE_HDS_DRS
  if (hdsDrsIsActive()) {
    if (hdsDrsBrewStartBusy() || stopWatch.isRunning()) hdsDrsTimerStop();
    else hdsDrsRequestBrewStart();
    return;
  }
#endif
  scaleTimerLegacy();
}

void enterUsbStandby() {
  b_powerOff = false;
  if (b_menu || b_calibration) return;
#if HDS_ENABLE_GRINDER
  grinderPrepareForShutdown();
#endif
  if (b_softSleep) wakeScaleFromSoftSleep("USB standby");
  b_shutdownFailBle = false;
  GPIO_power_on_with = BATTERY_CHARGING;
  b_showChargingUI = b_chargingOLED;
  b_buttonChordSuppressUntilRelease = true;
  circle_press_data = {};
  square_press_data = {};
  u8g2.setPowerSave(0);
  u8g2.setContrast(255);
  u8g2.setFontDirection(0);
  u8g2.setDisplayRotation(b_screenFlipped ? U8G2_R0 : U8G2_R2);
  refreshOLED((char*)"Off", FONT_M);
  const unsigned long offShownAt = millis();
  while (millis() - offShownAt < 1000) {
    serviceFuelGauge();
    delay(20);
  }
#if HDS_ENABLE_ENERGY_MENU
  requestEnergyDisplay(b_chargingOLED);
  applyEnergyDisplayCommand(b_chargingOLED);
#else
  b_u8g2Sleep = !b_chargingOLED;
  u8g2.setPowerSave(!b_chargingOLED);
#endif
  Serial.println("USB charging standby");
}

void wakeFromChargingUi(uint8_t buttonPin) {
  if (!chargingUiActive()) return;
  if (b_softSleep) wakeScaleFromSoftSleep("charging button wake");
  GPIO_power_on_with = buttonPin;
  b_showChargingUI = false;
  b_is_charging = false;
  b_buttonChordSuppressUntilRelease = true;
  circle_press_data = {};
  square_press_data = {};
#if HDS_ENABLE_GRINDER
  grinderResumeAfterMenu();
#endif
#if HDS_ENABLE_ENERGY_MENU
  requestEnergyDisplay(true);
  applyEnergyDisplayCommand(true);
#else
  b_u8g2Sleep = false;
  u8g2.setPowerSave(0);
#endif
  if (!b_ble_enabled) {
    b_ble_enabled = true;
    ble_init();
  }
#if HDS_FEATURE_WIFI
  if (!b_wifiEnabled) {
    wifi_init();
  }
#endif
}

void buttonCircle_Released() {
  Serial.println("O button released");
  onButtonReleased(BUTTON_CIRCLE);
}

void buttonCircle_Pressed() {
  recordEnergyActivity();
  if (chargingUiActive()) {
    if (i_buttonBootDelay == 0) wakeFromChargingUi(BUTTON_CIRCLE);
    return;
  }

  if (b_menu) {
    navigateMenu(1);
    return;
  }
  if (b_calibration) {
    recordEnergyActivity();
    i_cal_weight++;
    Serial.print("i_cal_weight = ");
    Serial.println(i_cal_weight);
    if (i_cal_weight > 5)
      i_cal_weight = 0;
  }
  if (!b_calibration) {
    startPressSampling(BUTTON_CIRCLE);
  }
}
void buttonSquare_Released() {
  Serial.println("□ button released");
  if (!b_calibration) {
    onButtonReleased(BUTTON_SQUARE);
  }
}

void buttonSquare_Pressed() {
  recordEnergyActivity();
  if (chargingUiActive()) {
    if (i_buttonBootDelay == 0) wakeFromChargingUi(BUTTON_SQUARE);
    return;
  }
  if (b_menu) {
    selectMenu();
    return;
  } else if (b_calibration) {
    recordEnergyActivity();
    i_button_cal_status++;
    Serial.print("i_button_cal_status:");
    Serial.println(i_button_cal_status);
  }
  if (b_shutdownFailBle && bleHasLiveClient() && millis() - t_shutdownFailBle < 3000 && !b_menu && !b_calibration && millis() - t_menuExitTime > 1000
#if HDS_ENABLE_HDS_DRS
      && !(hdsDrsIsActive() && b_extraction)
#endif
  ) {
    Serial.println("Going to sleep now by SquarePress");
    b_powerOff = true;
  }
  if (!b_calibration) {
    startPressSampling(BUTTON_SQUARE);
  }
}

void setButtonPressConfig(int button, float min_peak, float max_net,
                         float min_recovery, unsigned long max_press_time,
                         unsigned long min_total_time) {
  Serial.print("Button config updated for ");
  Serial.print(button == BUTTON_CIRCLE ? "Circle" : "Square");
  Serial.print(": min_peak=");
  Serial.print(min_peak);
  Serial.print(", max_net=");
  Serial.print(max_net);
  Serial.print(", min_recovery=");
  Serial.print(min_recovery);
  Serial.println();
}



void buttonCircle_DoubleClicked() {
  Serial.println("O button double clicked");
  const bool bleClientLive = bleHasLiveClient();
  if (!bleClientLive && !b_menu && !b_calibration) {
    Serial.println("Going to sleep now by CircleDoubleClick");
    sendBlePowerOff(1);
#if HDS_FEATURE_WEBSOCKET
    sendWebsocketPowerOff(1);
#endif
    b_powerOff = true;
  } else {
    if (bleClientLive) {
      t_shutdownFailBle = millis();
      b_shutdownFailBle = true;
      Serial.println("BLE connected, not going to sleep.");
    }
    if (b_menu)
      Serial.println("Menu operating, not going to sleep.");
    if (!b_menu) {
      sendBlePowerOff(0);
#if HDS_FEATURE_WEBSOCKET
      sendWebsocketPowerOff(0);
#endif
    }
  }
}

void buttonSquare_DoubleClicked() {
  Serial.println("[] button double clicked");
  const bool bleClientLive = bleHasLiveClient();
  if (!bleClientLive && !b_menu && !b_calibration) {
    Serial.println("Going to sleep now by SquareDoubleClick");
    sendBlePowerOff(2);
#if HDS_FEATURE_WEBSOCKET
    sendWebsocketPowerOff(2);
#endif
    b_powerOff = true;
  } else {
    if (bleClientLive) {
      t_shutdownFailBle = millis();
      b_shutdownFailBle = true;
      Serial.println("BLE connected, not going to sleep.");
    }
    if (b_menu)
      Serial.println("Menu operating, not going to sleep.");
    if (!b_menu) {
      sendBlePowerOff(0);
#if HDS_FEATURE_WEBSOCKET
      sendWebsocketPowerOff(0);
#endif
    }
  }
}

bool appTextScreenAvailable() {
#if HDS_ENABLE_HDS_DRS
  if (hdsDrsIsActive()) return false;
#endif
#if HDS_ENABLE_GRINDER
  if (grinderSettings.enabled && grinderRuntime.state >= GRINDER_STATE_ARMED) return false;
#endif
#if HDS_ENABLE_PRESSENSOR
  if (pressensorActive()) return false;
#endif
  return !b_debug && !b_about && !b_adc_recovery_active && !b_shutdownFailBle &&
    !b_menu && !b_calibration && !b_softSleep && !b_ota && !b_u8g2Sleep &&
    GPIO_power_on_with != BATTERY_CHARGING && f_displayedValue <= OVER_WEIGHT;
}

void buttonCircle_LongPressed() {
  if (appTextScreenAvailable() && cancelAppPrompt()) {
    circle_press_data = {};
    return;
  }
  if (!b_menu) {
    Serial.println("O button long pressed");
#ifdef BUZZER
    buzzer.beep(1, 200);
#endif
    if (GPIO_power_on_with == BATTERY_CHARGING) {
      wakeFromChargingUi(BUTTON_CIRCLE);
    }
#if HDS_ENABLE_HDS_DRS
    else if (hdsDrsIsActive() && !b_calibration && !b_ota &&
             (!bleHasLiveClient() || b_btnFuncWhileConnected || drsBleButtons())) {
      circle_press_data = {};
      if (!hdsDrsBrewStartBusy() && !stopWatch.isRunning()) {
        hdsDrsExitExtraction();
        hdsDrsSetMode(!drsBrewMode, false);
      }
    }
#endif
  }
}

void buttonSquare_LongPressed() {
  if (!b_menu) {
    Serial.println("[] button long pressed");
#ifdef BUZZER
    buzzer.beep(1, 200);
#endif
    if (GPIO_power_on_with == BATTERY_CHARGING) {
      wakeFromChargingUi(BUTTON_SQUARE);
    }
#if HDS_ENABLE_HDS_DRS
    else if (hdsDrsIsActive() && !b_calibration && !b_ota &&
             (!bleHasLiveClient() || b_btnFuncWhileConnected || drsBleButtons())) {
      square_press_data = {};
      drsSquareAction(true);
      b_buttonChordSuppressUntilRelease = true;
    }
#endif
  }
}

bool handleMenuChord() {
  constexpr unsigned long maxStandbyButtonGapMs = 1000;
  const bool fromStandby = chargingUiActive() || usbWakeChordPending;
  const bool circlePressed = digitalRead(BUTTON_CIRCLE) == LOW;
  const bool squarePressed = digitalRead(BUTTON_SQUARE) == LOW;
  const bool bothPressed = circlePressed && squarePressed;
  if (fromStandby && !bothPressed) {
    const bool held = circlePressed || squarePressed;
    if (held && !usbWakeChordPending) usbWakePressedAt = millis();
    usbWakeChordPending = held;
  }
#if HDS_ENABLE_GRINDER
  const bool grinderMenuRequested = grinderSettings.enabled && !fromStandby;
  const unsigned long holdMs = GRINDER_MENU_CHORD_HOLD_MS;
#else
  const bool grinderMenuRequested = false;
  const unsigned long holdMs = 500;
#endif
#if HDS_ENABLE_HDS_DRS
  if (hdsDrsIsActive() && !fromStandby && (!b_menu || currentMenu == drsMenu)) {
    if (b_calibration || b_softSleep || b_u8g2Sleep ||
        (!b_menu && bleHasLiveClient() && !b_btnFuncWhileConnected && !drsBleButtons())) {
      menuChordPressedAt = 0;
      return false;
    }
    if (!bothPressed && !menuChordPressedAt) return false;
    if (!menuChordPressedAt) menuChordPressedAt = millis();
    if (bothPressed && millis() - menuChordPressedAt < holdMs) return true;
    menuChordPressedAt = 0;
    b_buttonChordSuppressUntilRelease = true;
    circle_press_data = {};
    square_press_data = {};
    b_menuCirclePressPending = b_menuSquarePressPending = false;
    b_menuCircleLongHandled = b_menuSquareLongHandled = false;
    if (bothPressed) {
      if (b_shutdownFailBle) b_shutdownFailBle = false;
      else drsChordAction();
    }
    return true;
  }
#endif
  if (!bothPressed || b_menu || b_calibration ||
      (!grinderMenuRequested && !usbPowerKeepsAwake())) {
    menuChordPressedAt = 0;
    return false;
  }
  const unsigned long now = millis();
  if (menuChordPressedAt == 0) {
    if (usbWakeChordPending && now - usbWakePressedAt > maxStandbyButtonGapMs) return false;
    menuChordPressedAt = now;
    return true;
  }
  if (now - menuChordPressedAt < holdMs) {
    return true;
  }
  wakeFromChargingUi(BUTTON_SQUARE);
  usbWakeChordPending = false;
  b_menu = true;
  invalidateMenuFrame();
  b_buttonChordSuppressUntilRelease = true;
  circle_press_data = {};
  square_press_data = {};
  currentMenu = mainMenu;
  currentMenuSize = getMenuSize(mainMenu);
#if HDS_ENABLE_GRINDER
  b_grinderMenuDirectEntry = grinderMenuRequested;
  if (grinderMenuRequested) {
    currentMenu = grinderMenu;
    currentMenuSize = getMenuSize(grinderMenu);
  }
  grinderPauseForMenu();
#endif
#if HDS_ENABLE_HDS_DRS
  drsMenuDirectEntry = false;
#endif
  currentIndex = 0;
  currentSelection = currentMenu[currentIndex];
  menuChordPressedAt = 0;
  Serial.println("Menu chord");
  return true;
}


void button_init() {
  pinMode(BUTTON_CIRCLE, INPUT_PULLUP);
  pinMode(BUTTON_SQUARE, INPUT_PULLUP);
  buttonCircle.init(BUTTON_CIRCLE);
  buttonSquare.init(BUTTON_SQUARE);
  config1.setEventHandler(aceButtonHandleEvent);
  config1.setFeature(ButtonConfig::kFeatureClick);
  config1.setFeature(ButtonConfig::kFeatureDoubleClick);
  config1.setFeature(ButtonConfig::kFeatureLongPress);
  config1.setClickDelay(CLICK_DELAY);
  config1.setDoubleClickDelay(DOUBLECLICK_DELAY);
  config1.setLongPressDelay(LONGPRESS_DELAY);
}

#if HDS_FEATURE_WIFI
void _wifi_init(void *args) {
  wifiWorkerStarted();
  bool transportsStarted = false;
  for (;;) {
    if (!transportsStarted || (!b_wifiEnabled && wifiWorkerNeedsStart())) {
      setupWifi();
      if (b_wifiEnabled) {
#if HDS_FEATURE_ELEGANT_OTA
        wifiOta();
#endif
#if HDS_FEATURE_WEBSOCKET
        setupWebsocketEvents();
#endif
#if HDS_FEATURE_WEBSERVER
        startWebServer();
#endif
        transportsStarted = true;
      }
    }
    wifiSupervise();
    vTaskDelay(pdMS_TO_TICKS(WIFI_SUPERVISE_INTERVAL_MS));
  }
}
void wifi_init() {
  if (!b_wifiOnBoot) {
    return;
  }
  if (!wifiRequestWorkerStart()) return;
  if (xTaskCreate(_wifi_init, "Wifi Init Task", configMINIMAL_STACK_SIZE + 6144,
                  NULL, 0, NULL) != pdPASS) {
    wifiWorkerStartFailed();
    Serial.println("WiFi worker startup failed");
  }
}
#endif

MyUsbCallbacks usbCallbacks;

const char *resetReasonStr(esp_reset_reason_t r) {
  switch (r) {
    case ESP_RST_POWERON:   return "poweron";
    case ESP_RST_EXT:       return "ext";
    case ESP_RST_SW:        return "sw";
    case ESP_RST_PANIC:     return "panic";
    case ESP_RST_INT_WDT:   return "int_wdt";
    case ESP_RST_TASK_WDT:  return "task_wdt";
    case ESP_RST_WDT:       return "wdt";
    case ESP_RST_DEEPSLEEP: return "deepsleep";
    case ESP_RST_BROWNOUT:  return "brownout";
    case ESP_RST_SDIO:      return "sdio";
    default:                return "unknown";
  }
}

#if HDS_ENABLE_GRINDER
void beforeDeepSleepFlush() {
  grinderFlushSettingsIfDirty();
}
#endif

void setup() {
  const char *bootRollbackReason = nullptr;
  wowMicroWakeOrContinue();
#if HDS_ENABLE_ENERGY_MENU
  energyIdle.mainTask = xTaskGetCurrentTaskHandle();
#endif
  Serial.begin(115200);
  while (!Serial)
    ;
  {
    esp_reset_reason_t r = esp_reset_reason();
    g_resetReasonCode = (uint8_t)r;
    Serial.printf("[boot] reset_reason=%s (%u)\n", resetReasonStr(r), (unsigned)g_resetReasonCode);
#if HDS_FEATURE_PULL_OTA
    bootRollbackReason = hdsOtaRollbackBegin(r);
#elif HDS_FEATURE_ELEGANT_OTA && HDS_FEATURE_LITTLEFS
    filesystemRecoveryLoad();
#endif
  }
  bool bootSettingsOpened = false;
  if (!storageInit(&bootSettingsOpened)) {
    Serial.println("NVS settings init failed!");
    if (!bootRollbackReason) {
      while (1) {
        delay(1000);
      }
    }
  }
  bool textEnabled = false;
  if (!bootRollbackReason && !storageLoadValidatedBool(KEY_APP_TEXT, false, textEnabled)) {
    Serial.println("App Text settings init failed!");
    while (true) delay(1000);
  }
  setAppTextEnabled(textEnabled);
#if HDS_ENABLE_ENERGY_MENU
  if (!bootRollbackReason) {
    if (!energyLoadSettings(energyPolicy.settings)) {
      Serial.println("Energy settings init failed!");
      while (1) {
        delay(1000);
      }
    }
    if (energyPolicy.featureEnabled(EnergyFeature::UsbSleepTest)) {
      Serial.println("[energy] USB Sleep Test ON: USB serial reliability not guaranteed");
    }
    if (!initEnergyPowerManagement() || !applyEnergyLightSleepSetting(false)) {
      Serial.println("[energy] Light Sleep unavailable; continuing awake");
    }
    energyPolicy.begin(millis());
    refreshEnergyMenuRows();
  }
#endif
#if HDS_ENABLE_GRINDER
  grinderLoadSettings();
#endif
#if HDS_ENABLE_PRESSENSOR
  pressensorLoadSettings();
#endif
#if HDS_ENABLE_GRINDER || HDS_ENABLE_PRESSENSOR
  if (!bootRollbackReason && !loadIntegrationSelection()) {
    Serial.println("Integration settings init failed!");
    while (true) delay(1000);
  }
#elif HDS_ENABLE_HDS_DRS
  if (!bootRollbackReason && settingsPreferences.isKey(KEY_ACTIVE_INTEGRATION)) {
    loadIntegrationSelection();
  }
#endif

  b_quickBoot = storageGetBool(KEY_QUICK_BOOT, false);
  i_buttonBootDelay = b_quickBoot ? 0 : 500;
  i_wow_interval = storageGetInt(KEY_WOW_INTERVAL, 0);
#ifdef ADS1232ADC
  if (i_wow_interval < 0 || i_wow_interval >= WOW_INTERVAL_COUNT) i_wow_interval = 0;
#endif

  if (!bootRollbackReason) Serial.println("NVS settings init success");

  usbCallbacks.setStableOutputThreshold = setStableOutputThreshold;
  usbCallbacks.setTrackingThreshold = setTrackingThreshold;
  usbCallbacks.setTrackingUpdateInterval = setTrackingUpdateInterval;
  usbCallbacks.buttonSquare_Pressed = buttonSquare_Pressed;
  usbCallbacks.buttonCircle_Pressed = buttonCircle_Pressed;
  usbCallbacks.toggleTimer = scaleTimerLegacy;
#ifdef ESP32
  releaseWakePinsFromRtcMode();
#endif
  button_init();
  pinMode(BATTERY_CHARGING, INPUT_PULLUP);
#if defined(V7_4) || defined(V7_5) || defined(V8_0) || defined(V8_1) || defined(V9_0_5)
  pinMode(USB_DET, INPUT_PULLUP);
  pinMode(OLED_CS, OUTPUT);
  pinMode(OLED_DC, OUTPUT);
  pinMode(SCALE_PDWN, OUTPUT);
  pinMode(SCALE_SCLK, OUTPUT);
  pinMode(PWR_CTRL, OUTPUT);
#endif
  print_wakeup_reason();
  Serial.println("GPIO_power_on_with = " + String(GPIO_power_on_with));

  if (GPIO_power_on_with == BATTERY_CHARGING)
    b_is_charging = true;
  if (GPIO_power_on_with == BUTTON_CIRCLE)
    b_ble_enabled = true;
  else {
    b_ble_enabled = false;
  }
  if (GPIO_power_on_with == -1) {
    b_ble_enabled = true;
  }
  bool usbBootDetectionComplete = false;
  bool usbBootCheck = false;
  bool usbBootRetry = false;
  bool usbBootKeepRailOff = false;
#if defined(ESP32) && defined(USB_DET)
  usbBootRetry = usbLowVoltageRetryArmed && esp_sleep_get_wakeup_cause() == ESP_SLEEP_WAKEUP_TIMER;
  usbLowVoltageRetryArmed = false;
  const bool rawExternalWake = UsbLowVoltagePolicy::externalWakeMask(
      esp_sleep_get_wakeup_cause() == ESP_SLEEP_WAKEUP_EXT1, GPIO_reason,
      BUTTON_PIN_BITMASK(USB_DET) | BUTTON_PIN_BITMASK(BATTERY_CHARGING));
  const bool externalWake = GPIO_power_on_with == BATTERY_CHARGING || rawExternalWake;
  usbBootCheck = UsbLowVoltagePolicy::shouldCheck(externalWake, usbBootRetry);
  usbBootKeepRailOff = usbBootCheck && (usbBootRetry || usbLowVoltageKnownGauge);
#endif
  while (true && GPIO_power_on_with > 0) {
#if defined(ESP32) && defined(USB_DET)
    if (UsbLowVoltagePolicy::skipExternalDebounce(rawExternalWake, usbPowerKeepsAwake(),
        digitalRead(BATTERY_CHARGING) == LOW)) break;
#endif
    if (GPIO_power_on_with == BATTERY_CHARGING && usbPowerKeepsAwake()) break;
#ifdef ADS1232ADC
    if (wowButtonWake) break;
#endif
    if (i_buttonBootDelay == 0){
      Serial.println("Quick boot. Powering on...");
      break;
    }

    if (digitalRead(GPIO_power_on_with) == LOW) {
      if (!b_button_pressed) {
        t_power_on_button = millis();
        b_button_pressed = true;
      }

      if (millis() - t_power_on_button >= i_buttonBootDelay) {
        Serial.println("Button held for 0.5 second. Powering on...");
        break;
      }
    } else {
      Serial.println("Button released before 0.5 second.");
      Serial.println("Going to sleep now.");
      esp32_sleep(true);
      break;
      b_button_pressed = false;
    }
  }
  pinMode(PWR_CTRL, OUTPUT);
  digitalWrite(PWR_CTRL, usbBootKeepRailOff ? LOW : HIGH);
  pinMode(OLED_SDIN, OUTPUT);
  digitalWrite(OLED_SDIN, LOW);
  pinMode(OLED_SCLK, OUTPUT);
  digitalWrite(OLED_SCLK, LOW);
  pinMode(OLED_DC, OUTPUT);
  digitalWrite(OLED_DC, LOW);
  pinMode(OLED_RST, OUTPUT);
  digitalWrite(OLED_RST, usbBootCheck ? LOW : HIGH);
  pinMode(OLED_CS, OUTPUT);
  digitalWrite(OLED_CS, HIGH);
  pinMode(SCALE_SCLK, OUTPUT);
  digitalWrite(SCALE_SCLK, LOW);
  pinMode(SCALE_PDWN, OUTPUT);
  digitalWrite(SCALE_PDWN, usbBootCheck ? LOW : HIGH);
  pinMode(SCALE_DOUT, INPUT);
  pinMode(SCALE2_SCLK, OUTPUT);
  digitalWrite(SCALE2_SCLK, LOW);
  pinMode(SCALE2_PDWN, OUTPUT);
  digitalWrite(SCALE2_PDWN, usbBootCheck ? LOW : HIGH);
  pinMode(SCALE2_DOUT, INPUT);
  pinMode(I2C_SCL, INPUT_PULLUP);
  pinMode(I2C_SDA, INPUT_PULLUP);
  gpio_hold_dis((gpio_num_t)OLED_SDIN);
  gpio_hold_dis((gpio_num_t)OLED_SCLK);
  gpio_hold_dis((gpio_num_t)OLED_DC);
  gpio_hold_dis((gpio_num_t)OLED_RST);
  gpio_hold_dis((gpio_num_t)OLED_CS);
  gpio_hold_dis((gpio_num_t)SCALE_SCLK);
  gpio_hold_dis((gpio_num_t)SCALE_PDWN);
  gpio_hold_dis((gpio_num_t)SCALE_DOUT);
  gpio_hold_dis((gpio_num_t)SCALE2_SCLK);
  gpio_hold_dis((gpio_num_t)SCALE2_PDWN);
  gpio_hold_dis((gpio_num_t)SCALE2_DOUT);
  gpio_hold_dis((gpio_num_t)I2C_SCL);
  gpio_hold_dis((gpio_num_t)I2C_SDA);
  gpio_hold_dis((gpio_num_t)PWR_CTRL);

#if defined(V7_3) || defined(V7_4) || defined(V7_5) || defined(V8_0) || defined(V8_1) || defined(V9_0_5)
#if HDS_OVERLAP_GAUGE_STARTUP
  pinMode(ACC_PWR_CTRL, INPUT);
#endif
  gpio_hold_dis((gpio_num_t)ACC_PWR_CTRL);
#endif
  gpio_deep_sleep_hold_dis();
#ifdef ESP32
  Wire.begin(I2C_SDA, I2C_SCL);
#endif
  b_batteryProtect = storageGetBool(KEY_BAT_PROTECT, false);
  const uint8_t bootResealState = bootSettingsOpened
      ? storageGetResealState() : 2;
  fuelGaugeSetResealPending(bootResealState == 1);
  if (bootResealState > 1) fuelGaugeRuntime.sealRequired = true;
  const int storedBatteryCapacity = storageGetInt(KEY_BAT_CAPACITY, 0);
  const uint16_t batteryCapacity = storedBatteryCapacity >= 300 && storedBatteryCapacity <= 2000
      ? static_cast<uint16_t>(storedBatteryCapacity) : 0;
#if defined(ESP32) && defined(USB_DET)
  if (usbBootCheck) {
    bool usbBootCanConfigure = bootSettingsOpened && !bootRollbackReason;
#if HDS_FEATURE_PULL_OTA
    usbBootCanConfigure = usbBootCanConfigure && !hdsOtaPendingVerify && !filesystemRecoveryActive.load() && !pullOtaHasPendingLittleFs();
#elif HDS_FEATURE_ELEGANT_OTA && HDS_FEATURE_LITTLEFS
    usbBootCanConfigure = usbBootCanConfigure && !filesystemRecoveryActive.load();
#endif
    usbBootDetectionComplete = usbLowVoltageBootGuard(usbBootKeepRailOff, usbBootCanConfigure, batteryCapacity, storageGetBool(KEY_BAT_CAPACITY_SET, false));
    digitalWrite(PWR_CTRL, HIGH);
    digitalWrite(OLED_RST, HIGH);
    digitalWrite(SCALE_PDWN, HIGH);
    digitalWrite(SCALE2_PDWN, HIGH);
  }
#endif
#if HDS_OVERLAP_GAUGE_STARTUP
#ifdef HW_SPI
  SPI.begin(OLED_SCLK, -1, OLED_SDIN, OLED_CS);
#endif
  delay(50);
  initializeBootDisplay();
  renderBootLogo();
  if (!usbBootDetectionComplete) fuelGaugeStartDetection(batteryCapacity, storageGetBool(KEY_BAT_CAPACITY_SET, false));
  scale.begin();
  scale.setSamplesInUse(1);
  stabilizeScaleWithFuelGauge();
#else
  if (!usbBootDetectionComplete) fuelGaugeBegin(batteryCapacity, storageGetBool(KEY_BAT_CAPACITY_SET, false));
#endif
#if defined(ESP32) && defined(USB_DET)
  usbLowVoltageKnownGauge = b_hasFuelGauge;
#endif
#if HDS_FEATURE_PULL_OTA
  if (bootRollbackReason) hdsOtaRollback(bootRollbackReason);
#endif
  if (fuelGaugeLegacyHardware()) {
    pinMode(ACC_PWR_CTRL, OUTPUT);
    digitalWrite(ACC_PWR_CTRL, HIGH);
  }
#if defined(HW_SPI) && !HDS_OVERLAP_GAUGE_STARTUP
  SPI.begin(OLED_SCLK, -1, OLED_SDIN, OLED_CS);
#endif
#ifdef ADS1115ADC
  if (fuelGaugeLegacyHardware()) {
    ADS_init();
  }
#endif
#if !HDS_OVERLAP_GAUGE_STARTUP
  delay(50);
#endif
  b_requireHeartBeat = storageGetBool(KEY_HEARTBEAT, true);
  Serial.println("Begin!");
#if defined(ACC_MPU6050) || defined(ACC_BMA400)
  ACC_init();
  Serial.println("ACC_init complete");
  if (b_gyroEnabled) {
#ifdef GYROFACEUP
#if HDS_ENABLE_ENERGY_MENU
    const double bootGyroZUp = gyro_z(true);
#else
    const double bootGyroZUp = gyro_z();
#endif
    if (bootGyroZUp < 8) {
      Serial.print("gyro_z:");
      Serial.println(bootGyroZUp);
      shut_down_now_accidentTouch();
    }
#endif
#ifdef GYROFACEDOWN
#if HDS_ENABLE_ENERGY_MENU
    const double bootGyroZDown = gyro_z(true);
#else
    const double bootGyroZDown = gyro_z();
#endif
    if (bootGyroZDown > -8) {
      Serial.print("gyro_z:");
      Serial.println(bootGyroZDown);
      shut_down_now_accidentTouch();
    }
#endif
  }
#endif
  analogReadResolution(ADC_BIT);
#ifdef BUZZER
  pinMode(BUZZER, OUTPUT);
  b_beep = storageGetInt(KEY_BEEP, 1);

  if (GPIO_power_on_with != BATTERY_CHARGING) {
    buzzer.beep(1, BUZZER_DURATION);
  }
#endif
#if !HDS_OVERLAP_GAUGE_STARTUP
  initializeBootDisplay();
#endif
  power_off(15);
#if !HDS_OVERLAP_GAUGE_STARTUP
  renderBootLogo();
  unsigned long stabilizingtime = 500;
  scale.begin();
  scale.setSamplesInUse(1);
  scale.start(stabilizingtime, false);
#endif
  resetAdcRecoveryState();
  scale.setCalFactor(f_calibration_value);

  scale.setDebugCallback(adsDebugCallback);


  stopWatch.setResolution(StopWatch::SECONDS);
  stopWatch.start();
  stopWatch.reset();
  INPUTCOFFEEPOUROVER = storageGetFloat(KEY_POUROVER, 16.0f);
  INPUTCOFFEEESPRESSO = storageGetFloat(KEY_ESPRESSO, 18.0f);
  f_batteryCalibrationFactor = storageGetFloat(KEY_BAT_CAL, storageBatteryCalibrationDefault());
  b_mode = storageGetInt(KEY_MODE, 0);
  f_maxDriftCompensation = storageGetFloat(KEY_DRIFT_MAX, 0.05f);

  if (!isValidBatteryCalibration(f_batteryCalibrationFactor)) {
    f_batteryCalibrationFactor = storageBatteryCalibrationDefault();
  }
#ifdef BUZZER
  if (b_beep != 0 && b_beep != 1) {
    b_beep = 1;
    storagePutInt(KEY_BEEP, b_beep);
  }
#endif

  b_timeOnTop = storageGetBool(KEY_TIME_ON_TOP, false);
  b_btnFuncWhileConnected = storageGetBool(KEY_BTN_CONN, false);
  b_autoSleep = storageGetBool(KEY_AUTO_SLEEP, true);
  b_tapTareEnabled = storageGetBool(KEY_TAP_TARE, false);
  b_tapTimerEnabled = storageGetBool(KEY_TAP_TIMER, false);
#if HDS_ENABLE_HDS_DRS
  hdsDrsLoadSettings();
  hdsDrsGuideInit();
  drsLoadStartup();
  hdsDrsRefreshSnapshots();
#endif
  if (b_mode > 1) {
    b_mode = 0;
    storagePutInt(KEY_MODE, b_mode);
  }
  if (b_mode < 0) {
    b_mode = 0;
    storagePutInt(KEY_MODE, b_mode);
  }

  const CalibrationRejectReason bootCalibrationReason = storageLoadCalibration(f_calibration_value);
  calibrationSetStatus(bootCalibrationReason);
  if (bootCalibrationReason != CAL_REJECT_NONE) {
    Serial.print(F("Invalid stored calibration, reason="));
    Serial.println(c_calibrationStatus);
    Serial.println(F("Using temporary default calibration; NVS not overwritten."));
  }
  scale.setCalFactor(f_calibration_value);

#ifdef DEBUG
  if (digitalRead(BUTTON_DEBUG) == LOW && digitalRead(BUTTON_CIRCLE) == HIGH)
    b_debug = true;
  if (digitalRead(BUTTON_DEBUG) == LOW && digitalRead(BUTTON_CIRCLE) == LOW)
    b_debug_battery = true;
#endif  //DEBUG

#ifdef CAL
  if (digitalRead(BUTTON_CIRCLE) == HIGH && digitalRead(BUTTON_SQUARE) == LOW) {
    b_calibration = true;
    i_button_cal_status = 1;
    calibration(0);
  }
#endif
#if HDS_FEATURE_WIFI
  b_wifiOnBoot = storageGetBool(KEY_WIFI_BOOT, false);
#endif
#if HDS_ENABLE_GRINDER
  if (grinderSettings.enabled) grinderRuntimeBegin();
#endif
  refreshMenuRows();
#if HDS_FEATURE_PULL_OTA
  const bool b_pendingOtaLittleFs = pullOtaHasPendingLittleFs();
#else
  const bool b_pendingOtaLittleFs = false;
#endif
  if (b_ble_enabled && !b_pendingOtaLittleFs) {
    ble_init();
  }
#if HDS_FEATURE_WIFI
  if (b_wifiOnBoot && GPIO_power_on_with != BATTERY_CHARGING && !b_pendingOtaLittleFs &&
      !filesystemRecoveryActive.load()) {
    wifi_init();
  }
#endif
  if (digitalRead(BUTTON_CIRCLE) == LOW && digitalRead(BUTTON_SQUARE) == LOW) {
    b_menu = true;
    invalidateMenuFrame();
    b_buttonChordSuppressUntilRelease = true;
#if HDS_ENABLE_GRINDER
    b_grinderMenuDirectEntry = false;
    grinderPauseForMenu();
#endif
    refreshOLED((char *)"HDS Setup", FONT_EXTRACTION);
    delay(1000);
  }

#if DEBUG
  Serial.print("digitalRead(BUTTON_CIRCLE):");
  Serial.print(digitalRead(BUTTON_CIRCLE));
  Serial.print("\tdigitalRead(BUTTON_CIRCLE):");
  Serial.println(digitalRead(BUTTON_CIRCLE));
#endif

  {
#ifdef WELCOME
    String welcome = storageGetString(KEY_WELCOME, String(WELCOME1));
    welcome.trim();
#else
    String welcome = "welcome";
#endif
    Serial.print("Welcome: ");
    if (welcome.length() == 127)
      Serial.print(WELCOME1);
    else
      Serial.print(welcome);
    Serial.print("\t");
    Serial.print(WELCOME2);
    Serial.print("\t");
    Serial.println(WELCOME3);
  }
  Serial.print("Info: ");
  Serial.print(LINE1);
  Serial.print("\t");
  Serial.print(LINE2);
  Serial.print("\t");
  Serial.print(LINE3);
  Serial.print("\t");
  Serial.println(GIT_REV);
  Serial.print("\tCal_Val: ");
  Serial.print(f_calibration_value);
  Serial.print("\tHB_DET: ");
  Serial.print(b_requireHeartBeat);
  Serial.print("\tTime_on_top: ");
  Serial.print(b_timeOnTop);
  Serial.print("\tButton_Func_While_Connected: ");
  Serial.print(b_btnFuncWhileConnected);
  Serial.println("");


  Serial.println("Button:\tSQARE\tCIRCLE");
  Serial.print("Pin:");
  Serial.print("\t");
  Serial.print(BUTTON_SQUARE);
  Serial.print("\t");
  Serial.println(BUTTON_CIRCLE);
#ifdef ADS1232ADC
#ifdef BUZZER
  Serial.println("Pin:\tI2C_SDA\tI2C_SCK ADC_DOUT ADC_SCLK\tADC_PWDN\tBUZZER");
#else
  Serial.println("Pin:\tI2C_SDA\tI2C_SCK ADC_DOUT ADC_SCLK\tADC_PWDN");
#endif
  Serial.print("Pin:");
  Serial.print("\t");
  Serial.print(I2C_SDA);
  Serial.print("\t");
  Serial.print(I2C_SCL);
  Serial.print("\t ");
  Serial.print(SCALE_DOUT);
  Serial.print("\t ");
  Serial.print(SCALE_SCLK);
  Serial.print("\t");
  Serial.print(SCALE_PDWN);
#ifdef BUZZER
  Serial.print("\t");
  Serial.print(BUZZER);
#endif
  Serial.println("");

#endif
#ifdef HX711ADC
  Serial.println("Button:\tI2C_SDA\tI2C_SCK\t711SDA\t711SCK\tBUZZER");
  Serial.print("Pin:");
  Serial.print("\t");
  Serial.print(I2C_SDA);
  Serial.print("\t");
  Serial.print(I2C_SCL);
  Serial.print("\t");
  Serial.print(HX711_SDA);
  Serial.print("\t");
  Serial.print(HX711_SCL);
  Serial.print("\t");
  Serial.println(BUZZER);
#endif

  Serial.println("Setup complete...");
  t_bootTare = millis();
  b_bootTare = true;
  updateBattery(BATTERY_PIN);
#if HDS_FEATURE_PULL_OTA
  if (b_pendingOtaLittleFs) {
    b_ota = true;
    blePauseForOta();
    const bool gaugeClean = quiesceFuelGaugeForShutdown();
    setOtaRuntimePaused(gaugeClean && !bleHasLiveClient());
    if (!gaugeClean || !otaRuntimeIsPaused() || !pullOtaResumePendingLittleFs()) {
      hdsOtaRollback("LittleFS update");
    }
  } else {
    if (filesystemRecoveryActive.load()) {
      if (!filesystemRecoveryStore(true) || !hdsOtaAcceptFilesystemRecovery()) {
        hdsOtaRollback("LittleFS recovery");
      }
    } else {
      hdsOtaRollbackMarkValid();
    }
  }
  if (filesystemRecoveryActive.load()) {
    b_ota = false;
    if (b_pendingOtaLittleFs && b_ble_enabled) ble_init();
    if (!b_wifiEnabled) {
      b_wifiOnBoot = true;
      wifi_init();
    } else {
      pullOtaResumeFilesystemServices();
    }
  }
#elif HDS_FEATURE_ELEGANT_OTA && HDS_FEATURE_LITTLEFS
  if (filesystemRecoveryActive.load() && !b_wifiEnabled) {
    b_wifiOnBoot = true;
    wifi_init();
  }
#endif
  portENTER_CRITICAL(&wsPendingMux);
  const bool bootOtaRebootPending = (wsPendingMask & WSP_OTA_RESET) != 0;
  portEXIT_CRITICAL(&wsPendingMux);
  if (!b_ota && !bootOtaRebootPending) {
    fuelGaugeResume();
    fuelGaugeAllowConfiguration();
#if !HDS_OVERLAP_GAUGE_STARTUP
    fuelGaugeDrain();
    t_bootTare = millis();
#endif
  }
#if HDS_ENABLE_ENERGY_MENU
  primeScaleButtonInputs();
  const bool lightSleepRequested =
    energyPolicy.featureEnabled(EnergyFeature::LightSleep);
  const bool lightSleepReady = initEnergyIdleWake();
  if (lightSleepRequested &&
      (!lightSleepReady || !setEnergyLightSleepEnabled(true))) {
    setEnergyLightSleepEnabled(false);
    const bool stored = clearEnergyLightSleepProfileSelection();
    Serial.println(stored
      ? "[energy] Stored Light Sleep rejected; disabled"
      : "[energy] Stored Light Sleep rejected; persistence failed");
  } else if (!lightSleepReady) {
    Serial.println("[energy] Light Sleep wake setup unavailable; continuing awake");
  }
#endif
}

void updateAdaptiveTracking(float current_weight) {
  unsigned long current_time = millis();

  if (!b_tracking_enabled) {
    return;
  }

  float weight_diff = current_weight - f_tracking_target;

  if (fabs(weight_diff) <= TRACKING_THRESHOLD) {
    i_stable_count++;

    if (i_stable_count >= 3) {
      float adjustment = weight_diff * 0.1;

      if (fabs(adjustment) > MAX_TRACKING_ADJUSTMENT) {
        adjustment = (adjustment > 0) ? MAX_TRACKING_ADJUSTMENT : -MAX_TRACKING_ADJUSTMENT;
      }

      f_tracking_target += adjustment;
   }

  } else {
    i_stable_count = 0;
    b_tracking_active = false;

    if (fabs(weight_diff) > TRACKING_THRESHOLD * 2) {
      if (verifyWeightStability(current_weight)) {
        f_tracking_target = current_weight;
        b_tracking_active = true;
        if (b_weight_in_serial) {
          Serial.print("New weight target set: ");
          Serial.println(f_tracking_target, 4);
        }
      }
    }
  }

  if (i_stable_count >= i_STABLE_COUNT_THRESHOLD) {
    if (current_time - t_last_tracking_update >= TRACKING_UPDATE_INTERVAL) {
      performTrackingAdjustment(current_weight);
    }
  }
}

void performTrackingAdjustment(float current_weight) {
  float old_offset = f_tracking_offset;

  float calculated_offset = current_weight - f_tracking_target;

  f_tracking_offset = f_tracking_offset * 0.8 + calculated_offset * 0.2;

  if (!b_tracking_active) {
    b_tracking_active = true;
  }

  if (b_weight_in_serial) {
    Serial.print("Tracking adjustment: Offset ");
    Serial.print(old_offset, 4);
    Serial.print("g -> ");
    Serial.print(f_tracking_offset, 4);
    Serial.print("g | Target: ");
    Serial.print(f_tracking_target, 4);
    Serial.print("g | Raw: ");
    Serial.print(current_weight, 4);
    Serial.println("g");
  }

  i_stable_count = i_STABLE_COUNT_THRESHOLD - 2;
  t_last_tracking_update = millis();
}

bool verifyWeightStability(float current_weight) {
  static float last_verified_weight = 0.0;
  static int verification_count = 0;

  if (fabs(current_weight - last_verified_weight) <= TRACKING_THRESHOLD) {
    verification_count++;
  } else {
    verification_count = 0;
  }

  last_verified_weight = current_weight;

  return (verification_count >= 3);
}

float applyTrackingCompensation(float raw_weight) {
  if (b_tracking_active && b_tracking_enabled) {
    return raw_weight - f_tracking_offset;
  }
  return raw_weight;
}

float applyStableOutput(float current_value, float driftCorrectedWeight) {
  if (!b_stable_output_enabled) {
    return current_value;
  }

  const unsigned long now = millis();
  if (fabsf(current_value - stableOutputCandidate) > SCALE_QUIET_THRESHOLD) {
    stableOutputCandidate = current_value;
    stableOutputCandidateInput = driftCorrectedWeight;
    stableOutputCandidateSince = now;
  }
  float change = fabs(current_value - f_previous_stable_value);
  const float inputChange = fabsf(driftCorrectedWeight - stableOutputInput);
  const float inputRoundoff =
    (fabsf(driftCorrectedWeight) + fabsf(stableOutputInput)) * FLT_EPSILON;
  const bool changed = change >= STABLE_OUTPUT_THRESHOLD ||
                       inputChange + inputRoundoff >= STABLE_OUTPUT_THRESHOLD;
  if (changed) {
    stableOutputCandidate = current_value;
    stableOutputCandidateInput = driftCorrectedWeight;
    stableOutputCandidateSince = now;
  }
  const bool settledCorrection =
    stableOutputSettling &&
    now - stableOutputCandidateSince >= SCALE_SETTLING_INTERVAL_MS;

  if (changed || settledCorrection) {
    f_previous_stable_value = changed ? current_value : stableOutputCandidate;
    stableOutputInput = changed ? driftCorrectedWeight : stableOutputCandidateInput;
    stableOutputSettling = changed;
    t_last_stable_change = now;

    if (b_weight_in_serial) {
      Serial.print("Output updated: ");
      Serial.print(current_value, 4);
      Serial.print("g (Change: ");
      Serial.print(change, 4);
      Serial.println("g)");
    }
  }

  return f_previous_stable_value;
}

static bool completeScaleTare() {
  if (!scale.getTareStatus() && !scaleSignal.tareConfirmed) {
    return false;
  }
  scaleSignal.tareConfirmed = false;
  scaleSignal.hasDisplayWeight = false;
  t_tareStatus = millis();
  b_weight_quick_zero = false;
  resetTracking();
  resetStableOutput();
  resetDriftCompensation();
  f_displayedValue = 0.0;
#if HDS_ENABLE_GRINDER
  f_grinder_fast_weight = 0.0f;
  grinderRuntimeNotifyTareComplete();
#endif
  if (b_weight_in_serial) {
    Serial.println("TARE: Temperature drift compensation reset");
  }
  return true;
}

bool pureScale(bool menuSample = false) {
#if HDS_ENABLE_ENERGY_MENU
  static float f_last_displayed = 0.0;
#endif
#if HDS_ENABLE_ENERGY_MENU
  unsigned long &t_lastScaleData = energyIdle.lastScaleData;
  unsigned long &t_lastScaleRecovery = energyIdle.lastScaleRecovery;
#else
  static unsigned long t_lastScaleData = 0;
  static unsigned long t_lastScaleRecovery = 0;
#endif
  static unsigned long t_zeroDisplayMismatch = 0;

#if HDS_ENABLE_HDS_DRS
  bool drsEspressoCupTareRequested = false;
#endif
  if (t_lastScaleData == 0) {
    t_lastScaleData = millis();
  }

  const bool b_newDataReady = scale.update();
  if (b_newDataReady) {
    t_lastScaleData = millis();
  } else if (millis() - t_lastScaleData > 1500 &&
             millis() - t_lastScaleRecovery > 5000 &&
             scale.getSignalTimeoutFlag()) {
    Serial.println("Scale ADC timeout. Power cycling ADC.");
#if HDS_ENABLE_GRINDER
    if (grinderSettings.enabled && grinderRuntime.state != GRINDER_STATE_ERROR &&
        grinderRuntime.state != GRINDER_STATE_DISABLED) {
      grinderEnterError("ADC timeout");
    }
#endif
#if HDS_ENABLE_HDS_DRS
    if (hdsDrsRecipeArming()) hdsDrsFailRecipeStart();
#endif
    b_adc_recovery_active = true;
    if (i_adc_recovery_count < 255) {
      i_adc_recovery_count++;
    }
    scale.powerDown();
    delay(5);
    scale.powerUp();
    if (refreshScaleDatasetAfterDiscontinuity("ADC recovery") &&
        tareScaleWhenAdcReady("ADC recovery tare")) {
      resetScaleOutputAfterAdcDiscontinuity();
    }
    t_lastScaleRecovery = millis();
    t_lastScaleData = millis();
  }

  if (b_newDataReady) {
    float raw_weight = scale.getData();
    if (!acceptScaleReading(raw_weight)) return false;
    f_current_raw_value = raw_weight;
    updatePressSampling();
    if (b_tapTraceEnabled) {
      Serial.printf("[TAPRAW] %lu %.3f\n", t_lastScaleData, raw_weight);
    }

    updateDriftCompensation(raw_weight);

    float temperature_compensated = raw_weight - f_driftCompensation;

    float tracking_compensated = applyTrackingCompensation(temperature_compensated);
#if HDS_ENABLE_GRINDER
    if (!menuSample) {
      f_grinder_fast_weight = tracking_compensated;
      grinderFastWeightSequence++;
      if (grinderFastWeightSequence == 0) {
        grinderFastWeightSequence = 1;
      }
      grinderRuntimeFreshWeightTick(f_grinder_fast_weight, grinderFastWeightSequence, t_lastScaleData);
    }
#else
    (void)menuSample;
#endif
    float stable_output = applyStableOutput(tracking_compensated, temperature_compensated);
    scaleSignal.lastWeightAt = scaleSignal.lastSampleAt;
    scaleSignal.hasDisplayWeight = !menuSample;

    if (stable_output >= -0.14 && stable_output <= 0.14) {
      f_displayedValue = 0.0;
    } else {
      f_displayedValue = stable_output;
    }
#if HDS_ENABLE_ENERGY_MENU
    if (EnergyRuntimePolicy::meaningfulWeightChange(
          f_last_displayed, f_displayedValue, STABLE_OUTPUT_THRESHOLD)) {
      recordEnergyActivity();
      f_last_displayed = f_displayedValue;
    }
#endif
    updateAdaptiveTracking(tracking_compensated);

    if (!b_bootTare && !b_weight_quick_zero &&
        fabs(f_displayedValue) <= 0.14 &&
        fabs(temperature_compensated) > ZERO_DISPLAY_MISMATCH_THRESHOLD) {
      if (t_zeroDisplayMismatch == 0) {
        t_zeroDisplayMismatch = millis();
      } else if (millis() - t_zeroDisplayMismatch > ZERO_DISPLAY_MISMATCH_TIMEOUT) {
        Serial.println("Display held at zero while corrected weight moved. Resetting output filters.");
        resetTracking();
        resetStableOutput();
        f_displayedValue = temperature_compensated;
        t_zeroDisplayMismatch = 0;
      }
    } else {
      t_zeroDisplayMismatch = 0;
    }

    if (b_weight_in_serial == true) {
      unsigned long current_time = millis();
      if (current_time - t_last_status_display >= STATUS_DISPLAY_INTERVAL) {
        Serial.println("=== Temperature Drift Status ===");
        Serial.print("Raw: ");
        Serial.print(raw_weight, 4);
        Serial.print("g | TempComp: ");
        Serial.print(f_driftCompensation, 4);
        Serial.print("g | AfterTempComp: ");
        Serial.print(temperature_compensated, 4);
        Serial.println("g");

        Serial.print("Displayed: ");
        Serial.print(f_displayedValue, 4);
        Serial.print("g | Raw-Display Diff: ");
        Serial.print(raw_weight - f_displayedValue, 4);
        Serial.println("g");

        displayEnhancedStatus(temperature_compensated, tracking_compensated, stable_output);
        t_last_status_display = current_time;
      }
    }
#if HDS_ENABLE_HDS_DRS
    if (!menuSample && b_extraction && !drsWebTarePending) {
      const bool brewButtonActive = (hdsDrsBrewStartBusy() || stopWatch.isRunning()) &&
        (square_press_data.active || circle_press_data.active || anyScaleButtonPressed());
      drsEspressoCupTareRequested = hdsDrsSample(temperature_compensated, brewButtonActive);
    }
#endif
  }

#if HDS_ENABLE_HDS_DRS
  if (!menuSample && drsWebTarePending) {
    drsWebTarePending = false;
    if (hdsDrsIsActive() && !b_bootTare && !b_adc_recovery_active && !b_tareByButton) {
      hdsDrsPrepareManualTare();
      recordEnergyActivity();
      tareScaleWhenAdcReady("DRS web tare");
    }
  } else if (!menuSample) {
    hdsDrsApplyEspressoPrimeTare();
  }
  if (!menuSample) hdsDrsServiceRecipeStart();
  if (!menuSample && completeScaleTare() && hdsDrsIsActive()) {
    hdsDrsOnTareComplete(drsEspressoCupTareRequested);
  }
#else
  completeScaleTare();
#endif
  if (b_weight_quick_zero && millis() - t_quickZeroStart > QUICK_ZERO_HOLD_TIMEOUT) {
    Serial.println("Quick zero timeout. Releasing display zero hold.");
    b_weight_quick_zero = false;
    resetTracking();
    resetStableOutput();
    resetDriftCompensation();
#if HDS_ENABLE_GRINDER
    f_grinder_fast_weight = 0.0f;
#endif
  }


  if (b_weight_quick_zero || b_bootTare) {
    scaleSignal.hasDisplayWeight = false;
    f_displayedValue = 0.0;
    resetDriftCompensation();
  }
#if HDS_ENABLE_HDS_DRS
  if (!menuSample && hdsDrsIsActive()) {
    if (b_extraction && stopWatch.isRunning()) {
      if (const auto *recipe = hdsDrsSelectedRecipe()) drsGuideTick(drsGuideRun, *recipe, millis());
    }
    hdsDrsRefreshSnapshots();
  }
#endif
  return b_newDataReady;
}

float getTemperatureDriftCompensation() {
  return f_driftCompensation;
}

void adjustTemperatureDriftCompensation(float amount) {
  f_driftCompensation += amount;
  Serial.print("Manual temp-comp adjust: ");
  Serial.print(amount, 4);
  Serial.print("g, total: ");
  Serial.println(f_driftCompensation, 4);
}

void resetTracking() {
  f_tracking_offset = 0.0;
  f_tracking_target = 0.0;
  i_stable_count = 0;
  b_tracking_active = false;
  t_last_tracking_update = millis();
  if (b_weight_in_serial) {
    Serial.println("Tracking system reset");
  }
}

void resetStableOutput() {
  f_previous_stable_value = 0.0;
  stableOutputCandidate = 0.0f;
  stableOutputCandidateInput = 0.0f;
  stableOutputInput = 0.0f;
  stableOutputCandidateSince = millis();
  stableOutputSettling = false;
  t_last_stable_change = millis();
  if (b_weight_in_serial) {
    Serial.println("Stable output reset");
  }
}

bool wakeScaleFromSoftSleep(const char *context) {
  digitalWrite(PWR_CTRL, HIGH);
  if (fuelGaugeLegacyHardware()) {
    digitalWrite(ACC_PWR_CTRL, HIGH);
  }
  delay(5);
  fuelGaugeResume();
  scale.powerUp();
#if HDS_ENABLE_ENERGY_MENU
  b_softSleep = false;
  refreshEnergyIdleWakeForRuntimeState();
  clearPendingEnergyActivity();
  energyPolicy.recordActivity(millis());
  applyEnergyDisplayCommand(!energyRuntime.explicitDisplayOff);
#else
  u8g2.setPowerSave(0);
  b_softSleep = false;
  b_u8g2Sleep = false;
#endif
  if (refreshScaleDatasetAfterDiscontinuity(context)) {
    resetScaleOutputAfterAdcDiscontinuity();
    return true;
  }
  return false;
}

bool refreshScaleDatasetAfterDiscontinuity(const char *context) {
#if HDS_ENABLE_ENERGY_MENU
  cancelPressDebounce();
#endif
  if (refillScaleDataset()) {
    resetAdcRecoveryState();
    Serial.print(context);
    Serial.println(" dataset refreshed");
    return true;
  }

  discardScaleSamples();
  if (i_adc_recovery_count < 255) {
    i_adc_recovery_count++;
  }
  Serial.print(context);
  Serial.println(" dataset refresh failed");
  return false;
}

void resetScaleOutputAfterAdcDiscontinuity() {
  scaleSignal.invalid = true;
  scaleSignal.hasDisplayWeight = false;
  resetTracking();
  resetStableOutput();
  resetDriftCompensation();
  f_displayedValue = 0.0;
#if HDS_ENABLE_HDS_DRS
  drsEspressoRearm = {};
  if (hdsDrsRecipeArming()) hdsDrsFailRecipeStart();
  if (hdsDrsIsActive() && b_extraction && (stopWatch.isRunning() || drsEspressoAwaitingDrop)) {
    hdsDrsTimerReset();
  }
#endif
#if HDS_ENABLE_GRINDER
  f_grinder_fast_weight = 0.0f;
#endif
}

void holdScaleOutputAtZero() {
  scaleSignal.hasDisplayWeight = false;
  resetDriftCompensation();
  f_displayedValue = 0.0;
}

bool isBootFreshTareInputSettled() {
  if (b_menu || b_calibration || GPIO_power_on_with == BATTERY_CHARGING) {
    return false;
  }
  if (digitalRead(BUTTON_CIRCLE) == LOW || digitalRead(BUTTON_SQUARE) == LOW) {
    return false;
  }
  if (t_menuExitTime > 0 &&
      millis() - t_menuExitTime <= BOOT_FRESH_TARE_INPUT_SETTLE) {
    return false;
  }
  return true;
}

void restoreBootFreshTareSamples() {
  uint8_t samplesInUse = i_bootFreshTareSamplesInUse > 0
                           ? i_bootFreshTareSamplesInUse
                           : 1;
  if (scale.getSamplesInUse() != samplesInUse) {
    scale.setSamplesInUse(samplesInUse);
  }
  i_bootFreshTareSamplesInUse = samplesInUse;
}

bool startBootFreshTare() {
  if (b_bootFreshTarePending) {
    return true;
  }

  int currentSamplesInUse = scale.getSamplesInUse();
  i_bootFreshTareSamplesInUse = currentSamplesInUse > 0
                                  ? (uint8_t)currentSamplesInUse
                                  : 1;
  scale.setSamplesInUse(BOOT_FRESH_TARE_SAMPLES);
  t_bootFreshTare = millis();
  b_bootFreshTarePending = true;
  holdScaleOutputAtZero();
  Serial.println("Boot fresh tare started");
  return true;
}

bool processBootFreshTare() {
  holdScaleOutputAtZero();

  if (scaleSignal.invalid) {
    if (b_bootFreshTarePending) {
      b_bootFreshTarePending = false;
      restoreBootFreshTareSamples();
    }
    t_bootTare = millis();
    return false;
  }

  if (!b_bootFreshTarePending) {
    if (!isBootFreshTareInputSettled()) {
      t_bootTare = millis();
      return false;
    }
    if (millis() - t_bootTare <= (unsigned long)i_bootTareDelay) {
      return false;
    }
    return startBootFreshTare();
  }

  const ADS1232DebugInfo info = scale.getDebugInfo();
  if (info.samplesInUse == BOOT_FRESH_TARE_SAMPLES && scaleDatasetReady(info)) {
    scale.tareNoDelay();
    if (!scale.getTareStatus()) {
      discardScaleSamples();
      return false;
    }
    b_bootFreshTarePending = false;
    restoreBootFreshTareSamples();
    if (!refreshScaleDatasetAfterDiscontinuity("boot tare restore")) {
      t_bootTare = millis();
      resetScaleOutputAfterAdcDiscontinuity();
      Serial.println("Boot fresh tare restore failed");
      return false;
    }
    resetScaleOutputAfterAdcDiscontinuity();
    b_bootTare = false;
    t_bootFreshTare = 0;
    Serial.println("Boot fresh tare complete");
    return true;
  }

  if (millis() - t_bootFreshTare > BOOT_FRESH_TARE_TIMEOUT) {
    b_bootFreshTarePending = false;
    restoreBootFreshTareSamples();
    resetScaleOutputAfterAdcDiscontinuity();
    t_bootTare = millis();
    t_bootFreshTare = 0;
    Serial.println("Boot fresh tare timeout");
  }

  return false;
}

static void tareScaleFromDataset(bool userRequested) {
#if HDS_ENABLE_ENERGY_MENU
  cancelPressDebounce();
#endif
#if HDS_ENABLE_GRINDER
  grinderRuntimeNotifyTareRequested(userRequested);
#endif
  scale.tareNoDelay();
  scaleSignal.tareConfirmed = scale.getTareStatus();
}

#if HDS_ENABLE_GRINDER
static float grinderStartWeight() {
  if (b_bootTare || b_bootFreshTarePending || b_weight_quick_zero ||
      b_tareByButton || hasRemoteTareRequest()) {
    return NAN;
  }
  if (!scaleDatasetReady(scale.getDebugInfo())) return NAN;
  return f_current_raw_value - f_driftCompensation;
}

static bool grinderAutoTareScale() {
  tareScaleFromDataset(false);
  if (!completeScaleTare()) {
    grinderEnterError("tare failed");
    return false;
  }
  return true;
}
#endif

bool tareScaleWhenAdcReady(const char *context, bool userRequested) {
  if (userRequested) recordEnergyActivity();
  if (!scaleDatasetReady(scale.getDebugInfo()) &&
      !refreshScaleDatasetAfterDiscontinuity(context)) return false;
  tareScaleFromDataset(userRequested);
  if (scaleSignal.tareConfirmed) return true;
  discardScaleSamples();
  return false;
}

void consumeScaleTareStatus() {
  scale.getTareStatus();
  scaleSignal.tareConfirmed = false;
}

void clearPendingAutomaticTareState() {
  if (b_bootFreshTarePending) {
    restoreBootFreshTareSamples();
  }
  b_bootFreshTarePending = false;
  b_bootTare = false;
  b_weight_quick_zero = false;
  b_tareByButton = false;
  t_bootFreshTare = 0;
  t_quickZeroStart = 0;
  consumeRemoteTareRequests();
}

bool setScaleSamplesInUseWhenReady(uint8_t samplesInUse, const char *context) {
#if HDS_ENABLE_GRINDER
  if (grinderRuntimeLocksScaleSampling()) {
    Serial.print("Samples in use locked by grinder: ");
    Serial.println(context);
    return false;
  }
#endif
  scale.setSamplesInUse(samplesInUse);
  if (b_softSleep) return true;
  if (!refreshScaleDatasetAfterDiscontinuity(context)) {
    return false;
  }
  resetScaleOutputAfterAdcDiscontinuity();
  return true;
}

void setStableOutputEnabled(bool enabled) {
  b_stable_output_enabled = enabled;
  if (!enabled) {
    resetStableOutput();
  }
  Serial.print("Stable output ");
  Serial.println(enabled ? "enabled" : "disabled");
}

void setStableOutputThreshold(float threshold) {
  STABLE_OUTPUT_THRESHOLD = threshold;
  Serial.print("Stable threshold set to: ");
  Serial.println(threshold, 4);
}

void setTrackingThreshold(float threshold) {
  TRACKING_THRESHOLD = threshold;
  Serial.print("Tracking threshold set to: ");
  Serial.println(threshold, 4);
}

void setTrackingUpdateInterval(unsigned long interval) {
  TRACKING_UPDATE_INTERVAL = interval;
  Serial.print("Tracking update interval set to: ");
  Serial.println(interval);
}


void setTrackingEnabled(bool enabled) {
  b_tracking_enabled = enabled;
  if (!enabled) {
    resetTracking();
  }
  Serial.print("Tracking system ");
  Serial.println(enabled ? "enabled" : "disabled");
}

void displayEnhancedStatus(float raw_weight, float compensated_weight, float stable_weight) {
  Serial.println("=== Enhanced Scale Status ===");
  Serial.print("Raw Input: ");
  Serial.print(raw_weight, 4);
  Serial.print("g | Compensated: ");
  Serial.print(compensated_weight, 4);
  Serial.print("g | Stable Output: ");
  Serial.print(stable_weight, 4);
  Serial.println("g");

  Serial.print("Stable Output: ");
  Serial.print(b_stable_output_enabled ? "ON" : "OFF");
  Serial.print(" | Threshold: ±");
  Serial.print(STABLE_OUTPUT_THRESHOLD, 4);
  Serial.println("g");

  Serial.print("Last Stable Change: ");
  Serial.print((millis() - t_last_stable_change) / 1000);
  Serial.println("s ago");

  Serial.print("Tracking System: ");
  Serial.print(b_tracking_enabled ? "ON" : "OFF");
  Serial.print(" | Active: ");
  Serial.println(b_tracking_active ? "YES" : "NO");

  Serial.print("Tracking Offset: ");
  Serial.print(f_tracking_offset, 4);
  Serial.print("g | Target: ");
  Serial.print(f_tracking_target, 4);
  Serial.println("g");

  Serial.print("Stable Count: ");
  Serial.print(i_stable_count);
  Serial.print("/");
  Serial.println(i_STABLE_COUNT_THRESHOLD);

  Serial.println("=============================");
}

float getTrackingOffset() {
  return f_tracking_offset;
}

float getStableOutputValue() {
  return f_previous_stable_value;
}

void setManualTrackingOffset(float offset) {
  f_tracking_offset = offset;
  b_tracking_active = true;
  Serial.print("Manual tracking offset set: ");
  Serial.println(offset, 4);
}

void setManualStableValue(float value) {
  f_previous_stable_value = value;
  t_last_stable_change = millis();
  Serial.print("Manual stable value set: ");
  Serial.println(value, 4);
}

#if HDS_ENABLE_ENERGY_MENU
void recordEnergyStateTransitions() {
  static bool initialized = false;
  static bool charging = false;
  static bool calibrating = false;
#if HDS_ENABLE_GRINDER
  static GrinderDosingState grinderState = GRINDER_STATE_DISABLED;
#endif
  const bool chargingNow = b_is_charging;
  if (!initialized) {
    charging = chargingNow;
    calibrating = b_calibration;
#if HDS_ENABLE_GRINDER
    grinderState = grinderRuntime.state;
#endif
    initialized = true;
    return;
  }
  if (charging != chargingNow) {
    charging = chargingNow;
    recordEnergyActivity();
  }
  if (calibrating != b_calibration) {
    calibrating = b_calibration;
    recordEnergyActivity();
  }
#if HDS_ENABLE_GRINDER
  if (grinderState != grinderRuntime.state) {
    grinderState = grinderRuntime.state;
    recordEnergyActivity();
  }
#endif
}

uint32_t mixEnergyDisplaySignature(uint32_t signature, uint32_t value) {
  return (signature ^ value) * 16777619u;
}

uint32_t mixEnergyDisplayText(uint32_t signature, const char *text) {
  while (*text != '\0') {
    signature = mixEnergyDisplaySignature(signature, static_cast<uint8_t>(*text));
    text++;
  }
  return signature;
}

uint32_t energyDisplaySignature(unsigned long now) {
  uint32_t signature = 2166136261u;
  const bool bleConnected = bleHasLiveClient();
#if HDS_FEATURE_WIFI
  const bool wifiBlink = b_wifiEnabled && WiFi.getMode() == WIFI_STA &&
                         WiFi.status() != WL_CONNECTED;
#else
  const bool wifiBlink = false;
#endif
  const int percent = batteryPercent();
  const bool chargingNow = digitalRead(BATTERY_CHARGING) == LOW;
  const uint8_t batteryBucket = EnergyRuntimePolicy::batteryDisplayBucket(percent);
  const bool batteryReady = powerCadence.batterySampleSequence != 0;
  const uint8_t displayedBattery = chargingNow ? 5 : (batteryReady ? batteryBucket : 6);
  const bool tareVisible = now - t_tareStatus < 500;
  const bool shutdownWarningVisible = b_shutdownFailBle && now - t_shutdownFailBle < 3000;
  const uint32_t animationPhase =
    ((wifiBlink || (batteryReady && !chargingNow && batteryBucket == 0)) ? (now / 500) & 1 : 0) |
    ((b_ble_enabled && !bleConnected ? (now / 1000) & 1 : 0) << 1);
  signature = mixEnergyDisplaySignature(signature, static_cast<uint32_t>(lroundf(f_displayedValue * 10.0f)));
  signature = mixEnergyDisplaySignature(signature, (f_displayedValue > OVER_WEIGHT) |
                                                    ((f_displayedValue <= -1000.0f) << 1));
  signature = mixEnergyDisplaySignature(signature, stopWatch.elapsed());
  signature = mixEnergyDisplaySignature(signature, displayedBattery);
#if HDS_FEATURE_WIFI
  signature = mixEnergyDisplaySignature(signature, static_cast<uint32_t>(WiFi.status()));
  signature = mixEnergyDisplaySignature(signature, static_cast<uint32_t>(WiFi.getMode()));
#endif
#if HDS_ENABLE_GRINDER
  signature = mixEnergyDisplaySignature(signature, static_cast<uint32_t>(grinderRuntime.state));
  signature = mixEnergyDisplayText(signature, grinderRuntime.status);
#endif
  signature = mixEnergyDisplaySignature(signature, animationPhase);
  signature = mixEnergyDisplaySignature(signature, b_screenFlipped | (b_debug << 1) |
                                                    (b_about << 2) | (b_timeOnTop << 3));
  signature = mixEnergyDisplaySignature(signature, b_adc_recovery_active | (b_heartBeatIcon << 1) |
                                                    (tareVisible << 2) | (shutdownWarningVisible << 3));
  signature = mixEnergyDisplaySignature(signature, i_adc_recovery_count);
  uint32_t connectionState = bleConnected | (b_ble_enabled << 1);
#if HDS_FEATURE_WIFI
  connectionState |= b_wifiEnabled << 2;
#endif
  signature = mixEnergyDisplaySignature(signature, connectionState);
  signature = mixEnergyDisplaySignature(signature, digitalRead(BUTTON_CIRCLE) | (digitalRead(BUTTON_SQUARE) << 1));
  return signature;
}

bool energyDisplayIdleInhibited() {
  bool usbPower = b_is_charging || b_showChargingUI;
#ifdef USB_DET
  usbPower = usbPower || digitalRead(USB_DET) == LOW;
#endif
#if HDS_ENABLE_GRINDER
  const bool grinderDisplayRequired = grinderSettings.enabled &&
                                      grinderRuntime.state >= GRINDER_STATE_ARMED;
#else
  const bool grinderDisplayRequired = false;
#endif
  return usbPower || b_menu || b_calibration || b_ota ||
         b_adc_recovery_active || stopWatch.isRunning() || grinderDisplayRequired ||
         b_debug || b_about || b_shutdownFailBle ||
         (appTextScreenAvailable() && snapshotAppPrompt().active);
}

void applyEnergyDisplayMode(DisplayIdleMode requested, bool force = false) {
  if (!force && requested == energyRuntime.displayMode) return;
  energyRuntime.displayMode = requested;
  if (requested == DisplayIdleMode::Off) {
    u8g2.setPowerSave(1);
    b_u8g2Sleep = true;
    return;
  }
  u8g2.setPowerSave(0);
  u8g2.setContrast(EnergyRuntimePolicy::displayContrast(
    energyRuntime.requestedDisplayContrast, requested));
  b_u8g2Sleep = false;
  if (requested == DisplayIdleMode::Active) energyRuntime.oledFrames.invalidate();
}

void applyEnergyDisplayCommand(bool enabled) {
  applyEnergyDisplayMode(enabled ? DisplayIdleMode::Active : DisplayIdleMode::Off, true);
}

void applyEnergyLowPowerCommand() {
  u8g2.setContrast(EnergyRuntimePolicy::displayContrast(
    energyRuntime.requestedDisplayContrast, energyRuntime.displayMode));
  energyRuntime.oledFrames.invalidate();
}

bool initEnergyPowerManagement() {
  return energyPowerManagement.begin();
}

bool applyEnergyLightSleepSetting(bool enabled) {
  return energyPowerManagement.applyLightSleepSetting(enabled);
}

bool setEnergyPerformanceCritical(bool required) {
  return energyPowerManagement.setPerformanceCritical(required);
}

void serviceEnergyPowerManagement() {
  static bool failureLogged = false;
  energyPowerManagement.setSerialTransportActive(energySerialTransportActive());
  energyPowerManagement.setUsbSleepTestEnabled(
    energyPolicy.featureEnabled(EnergyFeature::UsbSleepTest));
  const unsigned long now = millis();
  const bool performanceOk = setEnergyPerformanceCritical(
    b_ota || b_pullOtaRunning || energyResponsiveButtonBoostActive(now));
  const bool serviceOk = energyPowerManagement.service(now);
  if (performanceOk && serviceOk) {
    failureLogged = false;
    return;
  }
  if (energyPolicy.featureEnabled(EnergyFeature::LightSleep)) {
    setEnergyLightSleepEnabled(false);
    clearEnergyLightSleepProfileSelection();
  }
  if (!failureLogged) {
    Serial.println("[energy] PM transition failed; Light Sleep disabled");
    failureLogged = true;
  }
}

void applyEnergyDisplayIdle(unsigned long now) {
  if (b_softSleep) return;
  const DisplayIdleMode requested = EnergyRuntimePolicy::displayMode(
    energyPolicy.featureEnabled(EnergyFeature::OledIdle), energyDisplayIdleInhibited(),
    energyRuntime.explicitDisplayOff, energyPolicy.inactiveFor(now));
  applyEnergyDisplayMode(requested);
}

void applyEnergyFeatureTransition(EnergyFeature feature, bool wasEnabled, bool isEnabled) {
  if (wasEnabled == isEnabled) return;
  if (feature == EnergyFeature::OledRedraw) {
    energyRuntime.oledFrames.invalidate();
  } else if (feature == EnergyFeature::OledIdle) {
    clearPendingEnergyActivity();
    if (isEnabled) {
      energyPolicy.begin(millis());
      applyEnergyDisplayIdle(millis());
    } else {
      applyEnergyDisplayMode(energyRuntime.explicitDisplayOff ? DisplayIdleMode::Off
                                                             : DisplayIdleMode::Active);
    }
  } else if (feature == EnergyFeature::LightSleep) {
    setEnergyLightSleepEnabled(isEnabled);
  } else if (feature == EnergyFeature::UsbSleepTest) {
    refreshEnergyIdleWakeForRuntimeState();
    serviceEnergyPowerManagement();
  }
}

void serviceEnergyHousekeeping(unsigned long now) {
  if (b_softSleep || !energyPolicy.featureEnabled(EnergyFeature::OledIdle)) return;
  if (!energyRuntime.oledIdle.shouldRun(now, 100)) return;
  processEnergyActivities(now);
  recordEnergyStateTransitions();
  applyEnergyDisplayIdle(now);
}

#endif



static void serviceMenuBleWeight() {
#if HDS_ENABLE_GRINDER
  if (grinderSettings.enabled && !grinderRuntime.menuPaused) grinderPauseForMenu();
#endif
  if (b_calibration || b_usbLinked || !bleCanNotifyCurrent()) return;
  const bool fresh = pureScale(true);
  if (!fresh || b_adc_recovery_active || b_bootTare || b_weight_quick_zero ||
      !isfinite(f_displayedValue)) return;

  static unsigned long lastMenuWeight = 0;
  const unsigned long sampleTime = millis();
  if (sampleTime - lastMenuWeight >= weightBleNotifyInterval) {
    lastMenuWeight = sampleTime;
    sendBleWeight();
  }
}

static void serviceMenuEditor() {
  if (!b_menu || b_ota) return;
  serviceMenuBleWeight();
#if HDS_ENABLE_GRINDER
  if (grinderRuntime.menuPaused) grinderRuntimeTick(f_displayedValue);
#endif
}

void loop() {
#if HDS_ENABLE_ENERGY_MENU
  const bool buttonWake = serviceEnergyLightSleepWakeRestore();
  energyRuntime.oledFrames.weighingFramePending = false;
  if (buttonWake || energyPressNeedsEarlyPoll()) {
    setEnergyPerformanceCritical(true);
    if (serviceScaleButtonInputs(true)) finishEnergyButtonWakeDebounce();
  }
#endif
  processAppPromptSession();
  if (!appTextScreenAvailable()) appPromptScrollState = {};
  static bool otaBleClientDisconnected = false;
  static bool otaTransportsStopped = false;
  processMenuInfoPageExit();
  if (!b_menu && menuInfoPageActive()) clearMenuInfoPage();
  processWsPendingCmds();
#if HDS_ENABLE_HDS_DRS
  hdsDrsGuideServiceTransfer();
  serviceDrsBle();
  hdsDrsCheckRecipeStart(millis());
  if (!hdsDrsBrewStartBusy() && !stopWatch.isRunning()) drsUi.localPour = false;
  if (drsUi.confirming && (!stopWatch.isRunning() || !b_extraction || !hdsDrsIsActive())) {
    drsUi.confirming = false;
    if (anyScaleButtonPressed()) b_buttonChordSuppressUntilRelease = true;
  }
  if (drsUi.bootMenu && (b_menu || b_calibration || b_extraction || !hdsDrsIsActive())) drsUi.bootMenu = false;
  if (drsUi.bootMenu && !b_bootTare && !b_bootFreshTarePending && !b_adc_recovery_active &&
      !b_ota && !b_softSleep && !chargingUiActive() && !anyScaleButtonPressed()) {
    drsOpenQuick();
    drsUi.untouched = true;
  }
  if (drsUi.untouched && b_menu && currentMenu == drsMenu && !anyScaleButtonPressed() &&
      (bleHasLiveClient()
#if HDS_FEATURE_WEBSOCKET
       || websocketHasClients()
#endif
      )) {
    drsUi.untouched = false;
    exitMenu();
  }
  if (!b_ota && hdsDrsIsActive()) drsRememberResult();
#endif
#if HDS_FEATURE_WEBSOCKET
  if (b_wifiEnabled && !b_ota) publishWebsocketReadings();
#endif
  if (b_ota) {
#if HDS_ENABLE_ENERGY_MENU
    cancelPressDebounce();
#endif
    if (b_softSleep) wakeScaleFromSoftSleep("OTA wake");
    fuelGaugeRequestQuiesce();
    serviceFuelGauge();
    if (!otaRuntimeIsPaused()) {
      if (!otaTransportsStopped) {
#if HDS_ENABLE_GRINDER
        grinderCancelPlugSelection();
        grinderPrepareForShutdown();
#endif
        otaBleClientDisconnected =
            blePauseForOta() || otaBleClientDisconnected;
        otaTransportsStopped = true;
#if HDS_FEATURE_WEBSOCKET
        websocket.closeAll();
#endif
      }
#if HDS_ENABLE_ENERGY_MENU
      setEnergyPerformanceCritical(true);
#endif
      if (!bleHasLiveClient() &&
          fuelGaugeQuiesceStatus() == FuelGaugeQuiesceStatus::Complete) {
        setOtaRuntimePaused(true);
      }
    } else {
      if (bleHasLiveClient()) {
        otaBleClientDisconnected =
            blePauseForOta() || otaBleClientDisconnected;
      }
#if HDS_ENABLE_ENERGY_MENU
      setEnergyPerformanceCritical(true);
#endif
    }
#if HDS_FEATURE_ELEGANT_OTA
    ElegantOTA.loop();
#if HDS_FEATURE_LITTLEFS
    processLittleFsUpload();
#endif
    processOtaDisplayUpdate();
    processElegantOtaTimeout();
#endif
    return;
  }
  if (otaTransportsStopped) {
    setOtaRuntimePaused(false);
    fuelGaugeResume();
    bleResumeAfterOta(
        otaBleClientDisconnected && !bleHasLiveClient());
#if HDS_ENABLE_GRINDER
    if (!b_menu) grinderResumeAfterCancelledShutdown();
#endif
    otaBleClientDisconnected = false;
    otaTransportsStopped = false;
    invalidateMenuFrame();
  }

  processBleStatusResponse();
  processBleVoltageResponse();
  serviceFuelGauge();
  if (powerCadence.chargeCheck.shouldRun(millis(), 200)) {
    checkBattery();
  }
#if HDS_ENABLE_ENERGY_MENU
  serviceEnergyPowerManagement();
  serviceEnergyHousekeeping(millis());
#endif

  if (b_powerOff){
    shut_down_now_nobeep();
    return;
  }

  const unsigned long now = millis();
  if (bleHasLiveClient()
      && b_requireHeartBeat
      && now - t_firstConnect > HEARTBEAT_TIMEOUT
      && now - t_heartBeat > HEARTBEAT_TIMEOUT
      && (t_lastDisconnectAttempt == 0
          || now - t_lastDisconnectAttempt >= HEARTBEAT_DISCONNECT_RETRY_INTERVAL)) {
    disconnectBLE();
  }
#ifdef HEARTBEATICON
  if (millis() - t_heartBeat < 500)
    b_heartBeatIcon = true;
  else
    b_heartBeatIcon = false;
#endif
  if (b_ota || b_is_charging || bleHasLiveClient()
#if HDS_FEATURE_WEBSOCKET
      || (b_wifiEnabled && websocketHasClients())
#endif
#if HDS_ENABLE_GRINDER
      || grinderRuntimeKeepsAwake()
#endif
  ) {
    power_off(-1);
  } else {
    power_off(15);
  }
  if (!b_ota && Serial.available()) {
    uint8_t data[32];
    const size_t len = Serial.read(data, sizeof(data));
    if (len > 0 && len <= sizeof(data)) {
      usbCallbacks.onStream(data, len);
    }
  }
  if (!b_ota) {
    usbCallbacks.poll();
  }

  serviceScaleButtonInputs(false);
#ifdef BUZZER
  buzzer.check();
#endif

  if (b_ota && b_softSleep) {
    wakeScaleFromSoftSleep("OTA wake");
  }
#if HDS_FEATURE_WIFI
  if (b_softSleep && b_wifiEnabled) {
    wifiSupervise();
  }
#endif
  if (!b_softSleep) {
#if defined(ACC_MPU6050) || defined(ACC_BMA400)
    if (b_gyroEnabled) {
#ifdef GYROFACEUP
      if (gyro_z() > 5)
        power_off_gyro(-1);
#endif
#ifdef GYROFACEDOWN
      if (gyro_z() < -5)
        power_off_gyro(-1);
#endif
      power_off_gyro(10);
    }
#endif
#if defined(DEBUG) && defined(CHECKBATTERY)
    debugData();
#endif  //DEBUG
    if (millis() - t_batteryRefresh > i_batteryRefreshTareInterval){
      updateBattery(BATTERY_PIN);
    }
#if HDS_ENABLE_GRINDER
    if (!b_menu && !b_calibration && grinderRuntime.menuPaused) grinderResumeAfterMenu();
#endif
    if (b_menu) {
      serviceMenuBleWeight();
#if HDS_FEATURE_WIFI
      if (b_wifiEnabled) {
        wifiSupervise();
      }
#endif
#if HDS_ENABLE_GRINDER
      grinderRuntimeTick(f_displayedValue);
#endif
      showMenu();
    } else if (GPIO_power_on_with == BATTERY_CHARGING && !b_calibration) {
#if HDS_ENABLE_GRINDER
      grinderRuntimeTick(f_displayedValue);
#endif
      if ((digitalRead(BATTERY_CHARGING) == LOW || usbPowerKeepsAwake()) && !b_calibration) {
        b_showChargingUI = b_chargingOLED;
        if (b_chargingOLED) {
          float perc = batteryPercent();
          chargingOLED((int)perc, f_batteryVoltage);
        }
      } else {
        b_showChargingUI = false;
        bool b_usbDisconnected = false;
#ifdef USB_DET
        b_usbDisconnected = digitalRead(USB_DET) == HIGH;
#endif
        if (b_usbDisconnected) {
          Serial.println("USB unplugged. Entering scale mode.");
          wakeFromChargingUi(BUTTON_SQUARE);
          scale.powerUp();
          if (refreshScaleDatasetAfterDiscontinuity("charging wake") &&
              tareScaleWhenAdcReady("charging wake tare")) {
            resetScaleOutputAfterAdcDiscontinuity();
          }
        } else {
          if (f_batteryVoltage > 4.1) {
            Serial.println("Charging complete.");
          } else {
            Serial.println("Charging stopped before full.");
          }
          b_powerOff = true;
          Serial.println("Going to sleep now by BatteryFull");
        }
      }
    } else {
      if (b_calibration == true) {
        rejectScaleSignal();
        calibration(i_calibration);
      } else if (b_usbLinked == true) {
      } else {
#if HDS_FEATURE_WIFI
        if (b_wifiEnabled) {
          wifiSupervise();
#if HDS_FEATURE_ELEGANT_OTA
          ElegantOTA.loop();
          processOtaDisplayUpdate();
#endif
        }
#endif

        checkScaleSignalBeforeTare();
        if (b_bootTare) {
          processBootFreshTare();
        } else if (b_tareByButton) {
          if (millis() - t_tareByButton > i_tareDelay) {
            bool tareDone = tareScaleWhenAdcReady("button tare", true);
            b_tareByButton = false;
            Serial.println(tareDone ? "Tare by button" : "Tare by button failed");
          }
        } else if (!scaleSignal.invalid && hasRemoteTareRequest()) {
          uint8_t remoteTareRequests = consumeRemoteTareRequests();
#if HDS_ENABLE_HDS_DRS
          hdsDrsPrepareManualTare();
#endif
          bool tareDone = tareScaleWhenAdcReady("remote tare", true);
          if (tareDone) {
            Serial.print("Tare by remote command");
            if (remoteTareRequests > 1) {
              Serial.print(" (");
              Serial.print(remoteTareRequests);
              Serial.print(" requests)");
            }
            Serial.println();
          } else {
            Serial.println("Tare by remote command failed");
          }
        }
#if HDS_ENABLE_GRINDER
        const uint32_t priorWeightSequence = grinderFastWeightSequence;
#endif
        pureScale();
        if (!scaleSignal.invalid) tapDetectTick();

        if (!scaleSignal.invalid && !b_adc_recovery_active) {
#if HDS_ENABLE_ENERGY_MENU
          unsigned long &t_weightTick = energyIdle.lastWeightTick;
#else
          static unsigned long t_weightTick = 0;
#endif
          static unsigned long weightTickCount = 0;
          unsigned long nowMs = millis();
          if (nowMs - t_weightTick >= WEIGHT_BASE_INTERVAL_MS) {
            t_weightTick += WEIGHT_BASE_INTERVAL_MS;
            if (nowMs - t_weightTick >= WEIGHT_BASE_INTERVAL_MS) t_weightTick = nowMs;
            weightTickCount++;
            const bool textDue =
              weightTickCount % max(1UL, weightTextNotifyInterval / WEIGHT_BASE_INTERVAL_MS) == 0;
            const bool bleDue = b_ble_enabled &&
              weightTickCount % max(1UL, weightBleNotifyInterval / WEIGHT_BASE_INTERVAL_MS) == 0;
            const bool usbDue = b_usbweight_enabled &&
              weightTickCount % max(1UL, weightUsbNotifyInterval / WEIGHT_BASE_INTERVAL_MS) == 0;
#if HDS_FEATURE_WEBSOCKET
            const bool websocketDue = b_wifiEnabled &&
#if HDS_ENABLE_HDS_DRS
              websocketHasClients() && drsWebsocketWeightDue(weightTickCount, weightWebsocketNotifyInterval);
#else
              weightTickCount % max(1UL, weightWebsocketNotifyInterval / WEIGHT_BASE_INTERVAL_MS) == 0;
#endif
#endif
            if (textDue) sendUsbTextWeight();
            if (bleDue) sendBleWeight();
            if (usbDue) sendUsbWeight();
#if HDS_FEATURE_WEBSOCKET
            if (websocketDue) sendWebsocketWeightAll(f_displayedValue, nowMs);
#endif
          }
        }

        if (b_ble_enabled && bleHasLiveClient() && bleDebugMode != DEBUG_OFF) {
          if (bleDebugMode == DEBUG_SINGLE ||
              millis() - t_lastBleDebugNotify >= BLE_DEBUG_MIN_INTERVAL) {
            t_lastBleDebugNotify = millis();
            sendAdsDebugInfoBLE();
          }
        }
#if HDS_ENABLE_ENERGY_MENU
        const bool deferOled = energyButtonQualifying();
#else
        constexpr bool deferOled = false;
#endif
        if (!deferOled) updateOled();
#if HDS_ENABLE_GRINDER
        grinderRuntimeTick(f_displayedValue, grinderFastWeightSequence != priorWeightSequence);
#endif
      }
    }
  }
  processBleDisconnectWork();
#if HDS_ENABLE_ENERGY_MENU
  waitForEnergyMainLoopWork();
#endif
}


void chargingOLED(int perc, float voltage) {
  const unsigned long now = millis();
  if (now - t_oled_refresh >= 500) {
    t_oled_refresh = now;
    invalidateEnergyOledFrame();
    u8g2.firstPage();
    do {
      drawBatteryIcon(now);
    } while (u8g2.nextPage());
  }
}


#if HDS_ENABLE_HDS_DRS
static void drawDrsOledPage(unsigned long now, const DrsRecipeOledFrame &recipe, int cueX);
#if HDS_ENABLE_ENERGY_MENU
static uint32_t drsOledSignature(uint32_t signature, unsigned long now);
#endif

static const char *updateDrsCueScroll(bool visible, unsigned long now) {
  const auto *recipe = visible ? hdsDrsSelectedRecipe() : nullptr;
  const bool first = recipe && drsRecipeStart == DrsRecipeStart::AwaitingWater;
  const bool running = recipe && b_extraction && drsGuideRunning(drsGuideRun) &&
      (drsGuideRun.phase != DrsGuidePhase::Pour || !drsGuideRun.reached);
  const uint8_t step = first ? 0 : drsGuideRun.step;
  const char *cue = (first || running) ? recipe->steps[step].cue : nullptr;
  const auto scroll = appPromptScrollUpdate(drsGuideCueScroll, cue && *cue, step, now);
  if (scroll.visible != drsGuideCueScroll.visible || scroll.generation != drsGuideCueScroll.generation) {
    drsGuideCueScroll = scroll;
    if (drsGuideCueScroll.visible) {
      u8g2.setFont(u8g2_font_6x10_tr);
      drsGuideCueScroll.textWidth = u8g2.getStrWidth(cue);
    }
  }
  return drsGuideCueScroll.visible ? cue : nullptr;
}

static int drsCueX(unsigned long now) {
  return appPromptTextX(drsGuideCueScroll, drsGuideCueScroll.textWidth, drsRecipeCueViewport(), now);
}

static bool formatDrsGuideLines(char (&action)[20], char (&detail)[20], unsigned long now) {
  detail[0] = '\0';
  const auto startPhase = hdsDrsBrewStartStatus();
  const char *label = startPhase == DrsBrewStartPhase::Taring ? "Taring..." :
    startPhase == DrsBrewStartPhase::AwaitingDrop ? "Wait for drop" :
    startPhase == DrsBrewStartPhase::TareFailed ? "Tare failed" :
    startPhase == DrsBrewStartPhase::AwaitingWater && !hdsDrsSelectedRecipe() ? "Pour to start" : nullptr;
  if (label) {
    snprintf(action, sizeof(action), "%s", label);
    snprintf(detail, sizeof(detail), "%s", startPhase == DrsBrewStartPhase::TareFailed ? "[] Retry" : "[] Cancel");
    return true;
  }
  if (drsBrewMode || drsGuideBrewChoice != drsGuideGhostChoice || !drsGuideGhost.count) return false;
  const uint32_t start = drsShotTiming.originMs + drsShotTiming.timerStartMs;
  int32_t reference;
  if (stopWatch.isRunning() && drsShotTiming.sampleValid && now - drsShotTiming.sampleMs <= HDS_DRS_FLOW_GAP_MS &&
      drsGuideGhostWeight(drsGuideGhost, drsShotTiming.sampleMs - start, reference)) {
    snprintf(action, sizeof(action), "GHOST %+.1fg", drsExtractionWeight - reference / 10.0f);
  } else {
    snprintf(action, sizeof(action), "GHOST --");
  }
  snprintf(detail, sizeof(detail), "%s", drsGuideGhost.name);
  return true;
}

static bool drsOledShowsBrewResult() {
  return drsBrewResult.valid && hdsDrsBrewStartStatus() == DrsBrewStartPhase::Idle;
}

#if HDS_ENABLE_ENERGY_MENU
static uint32_t mixDrsOledValue(uint32_t signature, float value, int precision = i_decimal_precision) {
  char text[16];
  formatFloatSafe(text, sizeof(text), value, precision);
  return mixEnergyDisplayText(signature, text);
}

static uint32_t drsOledSignature(uint32_t signature, unsigned long now) {
  signature = mixEnergyDisplaySignature(signature, b_extraction ? 2 : 1);
  signature = mixEnergyDisplaySignature(signature, drsBrewMode);
  signature = mixDrsOledValue(signature, b_extraction ? f_weight_dose : hdsDrsDefaultDose(), 1);
  if (b_extraction) {
    const bool showResult = drsOledShowsBrewResult();
    signature = mixEnergyDisplaySignature(signature, showResult);
    if (showResult) {
      signature = mixDrsOledValue(signature, drsBrewResult.weight);
      signature = mixDrsOledValue(signature, drsBrewResult.ratio);
      signature = mixDrsOledValue(signature, drsBrewResult.averageFlow, 2);
      signature = mixDrsOledValue(signature, drsBrewResult.peakFlow, 2);
      return mixEnergyDisplaySignature(signature, drsBrewResult.seconds);
    }
    signature = mixDrsOledValue(signature, drsExtractionWeight);
    signature = mixEnergyDisplaySignature(signature, stopWatch.elapsed());
    signature = mixEnergyDisplaySignature(signature, stopWatch.isRunning());
    char action[20], detail[20];
    if (formatDrsGuideLines(action, detail, now)) {
      return mixEnergyDisplayText(mixEnergyDisplayText(signature, action), detail);
    }
    signature = mixDrsOledValue(signature, f_flow_rate);
    signature = mixDrsOledValue(signature, drsBrewCapture.targetWeight, 1);
    signature = mixEnergyDisplaySignature(signature, drsEspressoCupTaredAt);
    signature = mixDrsOledValue(signature, hdsDrsBrewRatio());
    signature = mixEnergyDisplaySignature(signature, static_cast<uint32_t>(hdsDrsTargetState()));
    signature = mixEnergyDisplaySignature(signature, drsBrewMode && drsBrewCapture.hasDrink);
    return mixEnergyDisplaySignature(signature, t_extraction_first_drop);
  }
  return mixEnergyDisplaySignature(signature, static_cast<uint32_t>(hdsDrsBrewStartStatus()));
}
#endif
#endif

void updateOled() {
  const AppPromptState promptFrame = snapshotAppPrompt();
  const unsigned long frameNow = millis();
  const bool showAdc = b_adc_recovery_active &&
      (i_adc_recovery_count || !scaleSignal.hasDisplayWeight ||
       frameNow - scaleSignal.lastWeightAt >= DEFAULT_SIGNAL_TIMEOUT_MS);
  if (showAdc) scaleSignal.hasDisplayWeight = false;
#if HDS_ENABLE_HDS_DRS
  const bool drsActive = hdsDrsIsActive();
  if (drsActive && b_shutdownFailBle && frameNow - t_shutdownFailBle >= 3000) {
    b_shutdownFailBle = false;
  }
  const float stockWeight = drsActive && b_extraction && drsExtractionWeight > OVER_WEIGHT
      ? drsExtractionWeight : f_displayedValue;
  const bool showPrompt = promptFrame.active && appTextScreenAvailable() &&
      (!drsActive || stockWeight <= OVER_WEIGHT);
  const bool showDrs = drsActive && !showPrompt && !b_debug && !b_about &&
      !showAdc && stockWeight <= OVER_WEIGHT;
  const bool showStock = !showDrs && !b_debug && !showAdc;
  const bool showRecipe = showDrs && hdsDrsSelectedRecipe();
  const bool hadCue = drsGuideCueScroll.visible;
  const auto lastCueStep = drsGuideCueScroll.generation;
  const char *cue = updateDrsCueScroll(showRecipe && !drsOledShowsBrewResult(), frameNow);
  const bool cueChanged = hadCue != drsGuideCueScroll.visible || lastCueStep != drsGuideCueScroll.generation;
  const int cueX = cue ? drsCueX(frameNow) : 0;
  const bool cueMoved = cue && cueX != drsCueX(t_oled_refresh);
#else
  const float stockWeight = f_displayedValue;
  const bool showStock = !b_debug && !showAdc;
  const bool showPrompt = promptFrame.active && appTextScreenAvailable();
  constexpr bool cueChanged = false, cueMoved = false;
#endif
  const bool promptChanged = showPrompt != appPromptScrollState.visible ||
    (showPrompt && promptFrame.displayGeneration != appPromptScrollState.generation);
  if (promptChanged) {
    u8g2.setFont(u8g2_font_6x10_tr);
    const int promptWidth = showPrompt ? u8g2.getStrWidth(promptFrame.text) : 0;
    const auto scrollFrame = appPromptScrollUpdate(appPromptScrollState, showPrompt,
                                                  promptFrame.displayGeneration, frameNow);
    appPromptScrollState = {scrollFrame.visible, scrollFrame.generation,
                            scrollFrame.startedAt, promptWidth};
  }
  const int promptWidth = appPromptScrollState.textWidth;
  const int promptX = appPromptTextX(appPromptScrollState, promptWidth, LCDWidth, frameNow);
  const bool scrollMoved = showPrompt && promptX !=
    appPromptTextX(appPromptScrollState, promptWidth, LCDWidth, t_oled_refresh);
  const bool frameDue = frameNow - t_oled_refresh >= i_oled_print_interval || promptChanged || scrollMoved || cueChanged || cueMoved;
#if HDS_ENABLE_ENERGY_MENU
  if (showStock && energyRuntime.displayMode != DisplayIdleMode::Off &&
      energyPolicy.featureEnabled(EnergyFeature::LightSleep)) {
    energyRuntime.oledFrames.trackWeighingFrame(stockWeight, showPrompt ? 0 : stopWatch.elapsed(), frameDue);
  }
#endif
  if (frameDue) {
    t_oled_refresh = frameNow;
    const char *adcWarning = showAdc ? getAdcRecoveryDisplayText() : nullptr;
#if HDS_ENABLE_HDS_DRS
    const auto recipeFrame = showRecipe ? makeDrsRecipeOledFrame(frameNow, cue) : DrsRecipeOledFrame{};
#endif

#if HDS_ENABLE_ENERGY_MENU
    const bool oledRedraw = energyPolicy.featureEnabled(EnergyFeature::OledRedraw);
    if (energyRuntime.displayMode == DisplayIdleMode::Off) {
      return;
    }
    if (oledRedraw) {
      uint32_t signature = energyDisplaySignature(frameNow);
      if (adcWarning) signature = mixEnergyDisplayText(signature, adcWarning);
      signature = mixEnergyDisplaySignature(signature, showPrompt);
      if (showPrompt) {
        signature = mixEnergyDisplayText(signature, promptFrame.text);
        signature = mixEnergyDisplaySignature(signature, static_cast<uint32_t>(promptX));
      }
#if HDS_ENABLE_HDS_DRS
      signature = mixEnergyDisplaySignature(signature, showDrs | ((stockWeight > OVER_WEIGHT) << 1));
      if (showDrs) {
        signature = mixEnergyDisplaySignature(signature, digitalRead(BUTTON_CIRCLE) |
          (digitalRead(BUTTON_SQUARE) << 1) | (drsUi.confirming << 2) | (drsUi.discard << 3));
      }
      if (recipeFrame.active) {
        signature = recipeOledSignature(signature, recipeFrame);
        signature = mixEnergyDisplaySignature(signature, static_cast<uint32_t>(cueX));
      } else if (showDrs) {
        signature = drsOledSignature(signature, frameNow);
      }
#endif
      if (!energyRuntime.oledFrames.shouldRender(
            true, signature, frameNow, 1000)) {
        return;
      }
    }
#endif

    const auto weighingFrame = showStock
        ? prepareWeighingFrame(stockWeight, showPrompt ? 0 : stopWatch.elapsed(), b_timeOnTop)
        : WeighingFrame{};
#if HDS_ENABLE_HDS_DRS
    if (showDrs) u8g2.setFont(FONT_S);
    const int buttonIndicatorWidth = showDrs ? u8g2.getStrWidth(">") : 0;
#endif
    u8g2.firstPage();
    do {
      if (b_screenFlipped)
        u8g2.setDisplayRotation(U8G2_R0);
      else
        u8g2.setDisplayRotation(U8G2_R2);
      u8g2.setFontMode(1);
      u8g2.setDrawColor(1);
#if HDS_ENABLE_HDS_DRS
      if (showDrs) {
        if (drsUi.confirming) drsDrawConfirmation();
        else drawDrsOledPage(frameNow, recipeFrame, cueX);
        drawMenuButtonIndicators(buttonIndicatorWidth);
      } else
#endif
      {
        if (!b_debug) {
          if (adcWarning) {
            drawAdcRecovery(adcWarning);
          } else if (showPrompt) {
            drawWeight(weighingFrame, LCDHeight - 30);
            u8g2.setFont(u8g2_font_6x10_tr);
            u8g2.drawStr(promptX, LCDHeight - 16, promptFrame.text);
          } else {
            drawWeight(weighingFrame);
            drawTime(weighingFrame);
          }
        }
        u8g2.setDrawColor(2);

        drawBattery(frameNow);
        if (!showPrompt) drawButton();
        drawBle(frameNow);
        drawHeartBeat();
#if HDS_ENABLE_GRINDER
        drawGrinder();
#endif
        drawTare();
      }
      drawShutdownFail();
      drawAbout();
      drawDebug();

    } while (u8g2.nextPage());
  }
}

#if HDS_ENABLE_HDS_DRS
void drawDrsTimerText(char *text, size_t size) {
  const unsigned long elapsed = stopWatch.elapsed();
  if (drsBrewMode) {
    const unsigned long seconds = elapsed < 999 ? elapsed : 999;
    snprintf(text, size, "%02lus", seconds);
    return;
  }
  unsigned long minutes = elapsed / 60;
  unsigned long seconds = elapsed % 60;
  if (minutes > 99) {
    minutes = 99;
    seconds = 59;
  }
  snprintf(text, size, "%02lu:%02lu", minutes, seconds);
}

void drawDrsBattery(unsigned long now, int top) {
  if (digitalRead(BATTERY_CHARGING) == LOW) {
    u8g2.drawXBM(121, top, 7, 12, image_battery_charging);
    return;
  }
  if (powerCadence.batterySampleSequence == 0) return;
  switch (EnergyRuntimePolicy::batteryDisplayBucket(batteryPercent())) {
    case 0:
      if ((now / 500) & 1) u8g2.drawXBM(121, top, 7, 12, image_battery_0);
      break;
    case 1: u8g2.drawXBM(121, top, 7, 12, image_battery_1); break;
    case 2: u8g2.drawXBM(121, top, 7, 12, image_battery_2); break;
    case 3: u8g2.drawXBM(121, top, 7, 12, image_battery_3); break;
    default: u8g2.drawXBM(121, top, 7, 12, image_battery_4); break;
  }
}

void drawDrsBle(unsigned long now, int top) {
  if (!b_ble_enabled) return;
  if (bleHasLiveClient() || ((now / 1000) & 1)) {
    u8g2.drawXBM(109, top, 5, 13, image_ble_enabled);
  }
}

void drawDrsWifi(unsigned long now, int baseline) {
#if HDS_FEATURE_WIFI
  if (!b_wifiEnabled) return;
  const bool connecting = WiFi.getMode() == WIFI_STA && WiFi.status() != WL_CONNECTED;
  if (connecting && !((now / 500) & 1)) return;
  u8g2.setFont(u8g2_font_open_iconic_www_1x_t);
  const int glyph = WiFi.getMode() == WIFI_STA ? 0x004F : 0x0051;
  u8g2.drawGlyph(drsStatusLeft, baseline, glyph);
#endif
}

static void drawDrsStatusIcons(unsigned long now, int centerY) {
  drawDrsBattery(now, centerY - 12 / 2);
  drawDrsBle(now, centerY - 13 / 2);
  drawDrsWifi(now, centerY + 8 / 2);
}

static void drawDrsHeader(unsigned long now, const char *label, int cueX = 0) {
  u8g2.setFont(u8g2_font_6x10_tr);
  u8g2.setClipWindow(drsRecipeOledMargin, 0, drsRecipeOledMargin + drsRecipeCueViewport(), 16);
  u8g2.drawStr(drsRecipeOledMargin + (cueX < 0 ? cueX : 0), 11, label);
  u8g2.setMaxClipWindow();
  drawDrsStatusIcons(now, 7);
}

static void drawDrsTarget() {
  const auto target = hdsDrsTargetState();
  u8g2.setFont(u8g2_font_6x10_tr);
  if (target == DrsTargetState::None) {
    if (drsBrewMode && stopWatch.isRunning() && drsBrewCapture.targetWeight > 0) {
      char goal[12];
      snprintf(goal, sizeof(goal), "%.1fg", drsBrewCapture.targetWeight);
      if (u8g2.getStrWidth(goal) <= 36) u8g2.drawStr(92 - u8g2.getStrWidth(goal), 11, goal);
    }
    return;
  }
  const bool reached = target == DrsTargetState::Reached;
  if (reached) {
    u8g2.drawBox(64, 1, 28, 12);
    u8g2.setDrawColor(0);
  } else u8g2.drawFrame(64, 1, 28, 12);
  u8g2.drawStr(66, 11, reached ? "GOAL" : "NEAR");
  u8g2.setDrawColor(1);
}

static void drawDrsDose(float dose, const char *right) {
  char text[20];
  snprintf(text, sizeof(text), "Dose %.1fg", dose);
  drawDrsDetails(59, text, right, text + 5);
}

void drawDrsPurePage(unsigned long now) {
  char action[20], detail[20], weight[20];
  const bool arming = hdsDrsBrewStartStatus() != DrsBrewStartPhase::Idle && formatDrsGuideLines(action, detail, now);
  drawDrsHeader(now, arming ? action : drsBrewMode ? "ESPRESSO" : "POUR OVER");
  snprintf(weight, sizeof(weight), "%.*fg", i_decimal_precision, b_extraction ? drsExtractionWeight : f_displayedValue);
  u8g2.setFont(FONT_L);
  if (u8g2.getStrWidth(weight) > drsOledContentWidth()) u8g2.setFont(FONT_EXTRACTION);
  u8g2.drawStr((LCDWidth - u8g2.getStrWidth(weight)) / 2, 41, weight);
  drawDrsDose(b_extraction ? f_weight_dose : hdsDrsDefaultDose(), arming ? detail : "[] Start");
  drawTare();
}

static void drawDrsExtractionPage(unsigned long now) {
  if (hdsDrsBrewStartStatus() != DrsBrewStartPhase::Idle) {
    drawDrsPurePage(now);
    return;
  }
  char weight[20], timer[8], left[20], right[20];
  const bool ghost = formatDrsGuideLines(left, right, now);
  char goal[16];
  if (drsUi.localPour && !drsBrewMode && !ghost && stopWatch.isRunning()) {
    snprintf(goal, sizeof(goal), "GOAL %.1fg", f_weight_dose * drsUi.pourRatio / 10.0f);
    drawDrsHeader(now, goal);
  } else drawDrsHeader(now, drsBrewMode ? "ESPRESSO" : "POUR OVER");
  drawDrsTarget();
  snprintf(weight, sizeof(weight), "%.*fg", i_decimal_precision, drsExtractionWeight);
  drawDrsTimerText(timer, sizeof(timer));
  drawDrsReading(weight, timer);
  if (ghost) {
    drawDrsDetails(45, left, "", "");
    drawDrsDetails(59, right, "", "");
  } else {
    const bool drop = drsBrewMode && drsBrewCapture.hasDrink;
    const float ratio = hdsDrsBrewRatio();
    left[0] = '\0';
    if ((!drsBrewMode || drop) && ratio > 0) snprintf(left, sizeof(left), "1:%.*f", i_decimal_precision, ratio);
    snprintf(right, sizeof(right), "%.*fg/s", i_decimal_precision, f_flow_rate);
    if (strlen(left) + strlen(right) > 19) snprintf(right, sizeof(right), "%.1fg/s", f_flow_rate);
    drawDrsDetails(45, left, right, "");
    right[0] = '\0';
    if (drop) {
      const unsigned long seconds = (t_extraction_first_drop - drsEspressoCupTaredAt) / 1000;
      snprintf(right, sizeof(right), "Drop %02lus", seconds > 999 ? 999 : seconds);
    } else if (stopWatch.isRunning()) snprintf(right, sizeof(right), "[] Stop");
    drawDrsDose(f_weight_dose, right);
  }
  drawTare();
}

static void drawDrsBrewResult(unsigned long now) {
  const auto &result = drsBrewResult;
  const unsigned long seconds = result.seconds;
  char weight[20], timer[16], ratio[20], flow[20];
  drawDrsHeader(now, "BREW COMPLETE");
  snprintf(weight, sizeof(weight), "%.*fg", i_decimal_precision, result.weight);
  if (seconds < 60) snprintf(timer, sizeof(timer), "%lus", seconds);
  else snprintf(timer, sizeof(timer), "%lu:%02lu", seconds / 60, seconds % 60);
  drawDrsReading(weight, timer);
  snprintf(ratio, sizeof(ratio), "1:%.*f", i_decimal_precision, result.ratio);
  snprintf(flow, sizeof(flow), "Avg %.2fg/s", result.averageFlow);
  if (strlen(flow) + strlen(ratio) > 19) snprintf(flow, sizeof(flow), "Avg %.1fg/s", result.averageFlow);
  drawDrsDetails(45, ratio, flow, "");
  snprintf(flow, sizeof(flow), "Max %.2fg/s", result.peakFlow);
  drawDrsDose(f_weight_dose, flow);
}

static void drawDrsOledPage(unsigned long now, const DrsRecipeOledFrame &recipe, int cueX) {
  if (recipe.active) {
    drawDrsHeader(now, recipe.cue, cueX);
    drawDrsRecipeOled(recipe);
  } else if (b_extraction && drsOledShowsBrewResult()) {
    drawDrsBrewResult(now);
  } else if (b_extraction) {
    drawDrsExtractionPage(now);
  } else {
    drawDrsPurePage(now);
  }
}
#endif

void drawShutdownFail() {
  if (b_shutdownFailBle && millis() - t_shutdownFailBle < 3000 && millis() - t_menuExitTime > 1000) {
    u8g2.setFont(FONT_S);
    u8g2.setDrawColor(0);
    u8g2.drawBox(0, 0, 128, 64);
    u8g2.setDrawColor(1);
    u8g2.drawStr(AC((char *)"Power off with app"), AM() - 25, (char *)"Power off with app");
    u8g2.drawStr(AC((char *)"(Or tap [] now"), AM(), (char *)"(Or tap [] now");
    u8g2.drawStr(AC((char *)"to force off)"), AM() + 25, (char *)"to force off)");
  }
  if (b_shutdownFailBle && millis() - t_shutdownFailBle >= 3000) {
    b_shutdownFailBle = false;
  }
}

void drawAdcRecovery(const char *line1) {
  u8g2.setFont(FONT_S);
  const char* line2 = "CHECK SCALE";
  u8g2.drawStr(AC(line1), AM() - 12, line1);
  u8g2.drawStr(AC(line2), AM() + 12, line2);
}

const char* getAdcRecoveryDisplayText() {
  if (scaleRangeFaultActive()) return "ADC RANGE";
  return i_adc_recovery_count >= ADC_ERROR_RECOVERY_COUNT ? "ADC ERROR" : "ADC RECOVER";
}

void drawButton() {
  if (digitalRead(BUTTON_CIRCLE) == LOW) {
    if (b_screenFlipped)
      u8g2.drawXBM(113, 0, 15, 16, image_circle);
    else
      u8g2.drawXBM(0, 0, 15, 16, image_circle);
  }
  if (digitalRead(BUTTON_SQUARE) == LOW)
    if (b_screenFlipped)
      u8g2.drawXBM(0, 0, 14, 16, image_square);
    else
      u8g2.drawXBM(114, 0, 14, 16, image_square);
}

void drawBle(unsigned long now) {
  if (b_ble_enabled) {
    if (bleHasLiveClient()) {
      u8g2.drawXBM(3, 51, 5, 13, image_ble_enabled);
    } else if ((now / 1000) & 1) {
      u8g2.drawXBM(3, 51, 5, 13, image_ble_enabled);
    }
  }
}

void drawHeartBeat(){
  if (b_heartBeatIcon)
    u8g2.drawXBM(30, 51, 13, 13, image_heart_13x13);
}

#if HDS_ENABLE_GRINDER
void drawGrinder() {
  if (!grinderSettings.enabled) {
    return;
  }
  char text[28];
  grinderShortStatus(text, sizeof(text));
  u8g2.setFont(u8g2_font_5x8_tr);
  u8g2.drawStr(46, 64, text);
}
#endif

void drawBatteryIcon(unsigned long now) {
  if (digitalRead(BATTERY_CHARGING) == LOW) {
    u8g2.drawXBM(121, 51, 7, 12, image_battery_charging);
  } else if (powerCadence.batterySampleSequence != 0) {
    const int i_batteryPercent = batteryPercent();
    switch (EnergyRuntimePolicy::batteryDisplayBucket(i_batteryPercent)) {
      case 0:
        if ((now / 500) & 1) u8g2.drawXBM(121, 52, 7, 12, image_battery_0);
        break;
      case 1:
        u8g2.drawXBM(121, 52, 7, 12, image_battery_1);
        break;
      case 2:
        u8g2.drawXBM(121, 52, 7, 12, image_battery_2);
        break;
      case 3:
        u8g2.drawXBM(121, 52, 7, 12, image_battery_3);
        break;
      default:
        u8g2.drawXBM(121, 52, 7, 12, image_battery_4);
        break;
    }
  }
}

void drawBattery(unsigned long now) {
#if defined(V7_4) || defined(V7_5) || defined(V8_0) || defined(V8_1)
  b_is_charging = digitalRead(USB_DET) == LOW;
#else
  b_is_charging = digitalRead(BATTERY_CHARGING) == LOW;
#endif
  drawBatteryIcon(now);

#if HDS_FEATURE_WIFI
  if (b_wifiEnabled) {
    bool connecting = WiFi.getMode() == WIFI_STA && WiFi.status() != WL_CONNECTED;
    if (!connecting || ((now / 500) & 1)) {
      u8g2.setFont(u8g2_font_open_iconic_www_1x_t);
      int glyph = WiFi.getMode() == WIFI_STA ? 0x004F : 0x0051;
      u8g2.drawGlyph(10, 64, glyph);
    }
  }
#endif
}

void drawAbout() {
  if (b_about) {
    u8g2.setFont(FONT_M);
    if (AC(FIRMWARE_VER) < 0 || AC(PCB_VER) < 0)
      u8g2.setFont(FONT_S);
    if (u8g2.getUTF8Width(FIRMWARE_VER) > LCDWidth ||
        u8g2.getUTF8Width(PCB_VER) > LCDWidth)
      u8g2.setFont(u8g2_font_5x7_tr);
    u8g2.setDrawColor(0);
    u8g2.drawBox(0, 0, LCDWidth, LCDHeight);
    u8g2.setDrawColor(1);
    u8g2.drawStr(AC(FIRMWARE_VER), AM() - 12, FIRMWARE_VER);
    u8g2.drawStr(AC(PCB_VER), AM() + 12, PCB_VER);
    if (digitalRead(BUTTON_SQUARE) == LOW)
      b_about = false;
  }
}

void drawDebug() {
  if (b_debug) {
    char bleText[20];
    if (b_ble_enabled) {
      if (bleHasLiveClient()) {
        snprintf(bleText, sizeof(bleText), "BLE connected");
      } else {
        snprintf(bleText, sizeof(bleText), "BLE enabled");
      }
    } else {
      snprintf(bleText, sizeof(bleText), "BLE disabled");
    }

    char chargingText[20];
    if (digitalRead(BATTERY_CHARGING) == LOW)
      snprintf(chargingText, sizeof(chargingText), "Charging");
    else
      snprintf(chargingText, sizeof(chargingText), "Not charging");

    char batteryText[10];
    int perc = batteryPercent();
    snprintf(batteryText, sizeof(batteryText), "%d%%", (perc > 100) ? 100 : perc);

    char voltageText[10];
    if (perc > 100) {
      strcat(batteryText, "+");
    }
    snprintf(voltageText, sizeof(voltageText), "%.1fV", f_batteryVoltage);

    char gpioText[10];
    snprintf(gpioText, sizeof(gpioText), "GPIO:%d", i_wakeupPin);

#if defined(ACC_MPU6050) || defined(ACC_BMA400)
    char gyroText[10];
    snprintf(gyroText, sizeof(gyroText), "Gyro:%.1f", gyro_z());
#endif

    char weightText[10];
    snprintf(weightText, sizeof(weightText), "%.1fg", f_displayedValue);

    u8g2.setFont(u8g2_font_6x13_tr);
    int lineHeight = 12;
    u8g2.drawStr(-54, lineHeight, LINE1);
    u8g2.drawStr(0, lineHeight * 2, (char *)trim(gpioText));
#if defined(ACC_MPU6050) || defined(ACC_BMA400)
    u8g2.drawStr(0, lineHeight * 3, (char *)trim(gyroText));
#endif
    u8g2.drawStr(0, lineHeight * 4, (char *)trim(chargingText));
    u8g2.drawStr(14, lineHeight * 5, (char *)trim(bleText));

    u8g2.drawStr(55, lineHeight, (char *)trim(batteryText));
    u8g2.drawStr(55, lineHeight * 2, (char *)trim(voltageText));

    u8g2.drawStr(AR((char *)trim(weightText)), lineHeight, (char *)trim(weightText));
    u8g2.drawStr(AR(sec2sec(stopWatch.elapsed())), lineHeight * 2, sec2sec(stopWatch.elapsed()));

  }
}

void drawTare() {
  if (millis() - t_tareStatus < 500) {
    u8g2.drawBox(30, 62, 128 - 30 * 2, 2);
  }
}

void drawDriftCompensationInfo() {
  char factorText[20];
  u8g2.setFont(u8g2_font_6x13_tr);

  snprintf(factorText, sizeof(factorText), "TUI:%lums", TRACKING_UPDATE_INTERVAL);
  u8g2.drawStr(0, 13, (char *)trim(factorText));
  snprintf(factorText, sizeof(factorText), "TT:%.2f", TRACKING_THRESHOLD);
  u8g2.drawStr(AR((char *)trim(factorText)), 13, (char *)trim(factorText));

  snprintf(factorText, sizeof(factorText), "%.3f", f_maxDriftCompensation);
  u8g2.drawStr(0, 26, (char *)"MDC");
  u8g2.drawStr(0, 39, (char *)trim(factorText));

  snprintf(factorText, sizeof(factorText), "TDC:%.2f", f_driftCompensation * -1);
  u8g2.drawStr(AR((char *)trim(factorText)), 26, (char *)trim(factorText));

  snprintf(factorText, sizeof(factorText), "RAW:%.2f", f_current_raw_value);
  u8g2.drawStr(12, 64, (char *)trim(factorText));
  snprintf(factorText, sizeof(factorText), "%.2f", f_displayedValue);
  u8g2.drawStr(80, 64, (char *)trim(factorText));
}
