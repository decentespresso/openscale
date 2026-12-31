#ifndef POWER_H
#define POWER_H
#include <Arduino.h>
#include "declare.h"
#include "parameter.h"
#include "display.h"
#if defined(ACC_MPU6050) || defined(ACC_BMA400)
#include "gyro.h"
#endif
#include "espnow.h"
#include "fuel_gauge.h"
#include "storage.h"

#ifdef ESP32
#include "driver/rtc_io.h"
#endif

#ifdef ADS1115ADC
#include <Adafruit_ADS1X15.h>
#include "battery_ads1115.h"
#endif

#define BUTTON_PIN_BITMASK(GPIO) (1ULL << GPIO)  // 2 ^ GPIO_NUMBER in hex

#define PIN_BITMASK (BUTTON_PIN_BITMASK((gpio_num_t)BUTTON_SQUARE) | BUTTON_PIN_BITMASK((gpio_num_t)BUTTON_CIRCLE) | BUTTON_PIN_BITMASK((gpio_num_t)BATTERY_CHARGING))

void sendBlePowerOff(int i_reason);
#if HDS_FEATURE_WEBSOCKET
void sendWebsocketPowerOff(int i_reason);
#endif
void bleShutdown();
void enterUsbStandby();
#if HDS_FEATURE_WIFI
void stopWifi();
#endif
#if HDS_FEATURE_WEBSERVER
void stopWebServer();
#elif HDS_FEATURE_WIFI
static void stopWifiConfigServer();
#endif
#if HDS_ENABLE_GRINDER
void beforeDeepSleepFlush();
void grinderPrepareForShutdown();
void grinderResumeAfterCancelledShutdown();
#endif

const int windowSize = 1000;
float batteryLevels[windowSize];
int readIndex = 0;
const float showFullBatteryAboveVoltage = 4.1;
const float showEmptyBatteryBelowVoltage = 3.4;

#if defined(V7_2)
const float dividerRatio = (100.0 + 33.0) / 100.0;
#else  //7_5 and else
const float dividerRatio = (100.0 + 100.0) / 100.0;
#endif

const float adcResolution = 4095.0;

const float referenceVoltage = 3.3;

const float lowBatteryThreshold = 3.2;

int batteryPercent() {
  portENTER_CRITICAL(&batteryStateMux);
  const int percent = batteryPercentCached;
  portEXIT_CRITICAL(&batteryStateMux);
  return percent;
}

void (*resetFunc)(void) = 0;

void serviceFuelGauge();

bool fuelGaugeStoreReseal(bool required) {
  return storagePutBool(KEY_BAT_RESEAL, required) &&
         storageGetBool(KEY_BAT_RESEAL, !required) == required;
}

bool fuelGaugeStoreCapacity(uint16_t capacity) {
  return storagePutInt(KEY_BAT_CAPACITY, capacity) &&
         storageGetInt(KEY_BAT_CAPACITY, 0) == capacity;
}

bool quiesceFuelGaugeForShutdown() {
  fuelGaugeRequestQuiesce();
  const unsigned long startedAt = millis();
  while (fuelGaugeQuiesceStatus() == FuelGaugeQuiesceStatus::Pending &&
         millis() - startedAt < 8000) {
    serviceFuelGauge();
    delay(1);
  }
  const bool complete = fuelGaugeQuiesceStatus() == FuelGaugeQuiesceStatus::Complete;
  if (!complete) Serial.println("fuelGauge: cleanup failed; charging disabled");
  return complete;
}

bool usbPowerKeepsAwake() {
#ifdef USB_DET
  return digitalRead(USB_DET) == LOW;
#else
  return false;
#endif
}

void cancelScaleShutdown() {
  b_powerOff = false;
#if HDS_ENABLE_GRINDER
  if (!b_menu && !b_calibration && !chargingUiActive()) {
    grinderResumeAfterCancelledShutdown();
  }
#endif
}

bool cancelUsbPoweredShutdown() {
  if (!usbPowerKeepsAwake()) return false;
  cancelScaleShutdown();
  return true;
}

bool prepareScaleShutdown() {
  if (cancelUsbPoweredShutdown()) return false;
#if HDS_ENABLE_GRINDER
  grinderPrepareForShutdown();
#endif
  return true;
}

void reset() {
#ifdef ESP32
#if HDS_ENABLE_GRINDER
  grinderPrepareForShutdown();
#endif
  quiesceFuelGaugeForShutdown();
  fuelGaugeSleep();
  bleShutdown();
#if HDS_FEATURE_WEBSERVER
  stopWebServer();
#elif HDS_FEATURE_WIFI
  stopWifiConfigServer();
#endif
#if HDS_FEATURE_WIFI
  stopWifi();
#endif
  ESP.restart();
#endif  // ESP32
#ifdef AVR
  resetFunc();
#endif  // AVR
#if defined(ARDUINO_ARCH_RP2040) || defined(ARDUINO_ARCH_MBED_RP2040)
  NVIC_SystemReset();
#endif  // defined(ARDUINO_ARCH_RP2040) || defined(ARDUINO_ARCH_MBED_RP2040)
}

#ifdef ADS1115ADC
void ADS_init() {
  Wire.beginTransmission(ADS1X15_ADDRESS);
  if (Wire.endTransmission() != 0) Serial.println("ADS1115 unavailable");
}
#endif

#ifdef ESP32

int i_wakeupPin = -1;
bool configureWakePinForDeepSleep(gpio_num_t pin) {
  return rtc_gpio_hold_dis(pin) == ESP_OK &&
         rtc_gpio_init(pin) == ESP_OK &&
         rtc_gpio_set_direction(pin, RTC_GPIO_MODE_INPUT_ONLY) == ESP_OK &&
         rtc_gpio_pullup_en(pin) == ESP_OK &&
         rtc_gpio_pulldown_dis(pin) == ESP_OK;
}

bool configureWakePinsForDeepSleep() {
  if (!configureWakePinForDeepSleep((gpio_num_t)BUTTON_CIRCLE) ||
      !configureWakePinForDeepSleep((gpio_num_t)BUTTON_SQUARE) ||
      !configureWakePinForDeepSleep((gpio_num_t)BATTERY_CHARGING)) return false;
#ifdef USB_DET
  return configureWakePinForDeepSleep((gpio_num_t)USB_DET);
#else
  return true;
#endif
}

void releaseWakePinsFromRtcMode() {
  rtc_gpio_deinit((gpio_num_t)BUTTON_CIRCLE);
  rtc_gpio_deinit((gpio_num_t)BUTTON_SQUARE);
  rtc_gpio_deinit((gpio_num_t)BATTERY_CHARGING);
#ifdef USB_DET
  rtc_gpio_deinit((gpio_num_t)USB_DET);
#endif
}

uint64_t deepSleepWakeMask() {
#ifdef USB_DET
  return PIN_BITMASK | BUTTON_PIN_BITMASK(USB_DET);
#else
  return PIN_BITMASK;
#endif
}

#include "wake_on_weight.h"

void print_wakeup_reason() {
  esp_sleep_wakeup_cause_t wakeup_reason;

  wakeup_reason = esp_sleep_get_wakeup_cause();

  switch (wakeup_reason) {
    case ESP_SLEEP_WAKEUP_EXT0: Serial.println("Wakeup caused by external signal using RTC_IO"); break;
    case ESP_SLEEP_WAKEUP_EXT1: Serial.println("Wakeup caused by external signal using RTC_CNTL"); break;
    case ESP_SLEEP_WAKEUP_TIMER: Serial.println("Wakeup caused by timer"); break;
    case ESP_SLEEP_WAKEUP_TOUCHPAD: Serial.println("Wakeup caused by touchpad"); break;
    case ESP_SLEEP_WAKEUP_ULP: Serial.println("Wakeup caused by ULP program"); break;
    default: Serial.printf("Wakeup was not caused by deep sleep: %d\n", wakeup_reason); break;
  }

  if (wakeup_reason == ESP_SLEEP_WAKEUP_EXT1) {
    GPIO_reason = esp_sleep_get_ext1_wakeup_status();

    Serial.print("Raw bitmask value returned: ");
    Serial.println(GPIO_reason);

    if (GPIO_reason & BUTTON_PIN_BITMASK(BUTTON_SQUARE)) {
      i_wakeupPin = BUTTON_SQUARE;
    } else if (GPIO_reason & BUTTON_PIN_BITMASK(BUTTON_CIRCLE)) {
      i_wakeupPin = BUTTON_CIRCLE;
    } else if (GPIO_reason & BUTTON_PIN_BITMASK(BATTERY_CHARGING)) {
      i_wakeupPin = BATTERY_CHARGING;
#ifdef USB_DET
    } else if (GPIO_reason & BUTTON_PIN_BITMASK(USB_DET)) {
      i_wakeupPin = USB_DET;
      GPIO_power_on_with = BATTERY_CHARGING;
      Serial.println("USB attached");
      return;
#endif
    } else {
      i_wakeupPin = -1;
    }
    GPIO_power_on_with = i_wakeupPin;
    Serial.print("Wake GPIO: ");
    Serial.println(i_wakeupPin);
  }
}

void stopScalePeripheralsForSleep() {
  fuelGaugeSleep();
#if HDS_ENABLE_GRINDER
  beforeDeepSleepFlush();
#endif
  bleShutdown();
#if HDS_FEATURE_WEBSERVER
  stopWebServer();
#elif HDS_FEATURE_WIFI
  stopWifiConfigServer();
#endif
#if HDS_FEATURE_WIFI
  stopWifi();
#endif
  u8g2.setPowerSave(1);
#ifdef ACC_MPU6050
  if (b_gyroEnabled) {
    mpu.enableCycle(false);
    mpu.enableSleep(true);
  }
#endif
}

void esp32_sleep(bool resumeWowSession = false) {
  bool resumeGauge = false;
#if defined(USB_DET) && !defined(ESP32C3)
  bool releaseChargeForBatterySleep = false;
#endif
  if (resumeWowSession) {
    if (usbPowerKeepsAwake()) return;
  } else {
    if (!prepareScaleShutdown()) return;
    resumeGauge = fuelGaugeQuiesceStatus() == FuelGaugeQuiesceStatus::Running;
#if defined(USB_DET) && !defined(ESP32C3)
    const bool gaugeReadyBeforeQuiesce = fuelGaugeBatterySleepReady();
    const bool gaugeClean = quiesceFuelGaugeForShutdown();
    releaseChargeForBatterySleep = gaugeReadyBeforeQuiesce && gaugeClean;
#else
    quiesceFuelGaugeForShutdown();
#endif
    if (cancelUsbPoweredShutdown()) {
      if (resumeGauge) fuelGaugeResume();
      return;
    }
  }

  bool wakeReady = true;
#if HDS_ENABLE_ENERGY_MENU
  const bool restoreLightSleep = energyIdle.wakeInterruptsAttached;
  const bool lightSleepDisabled = applyEnergyLightSleepSetting(false);
  wakeReady = setEnergyIdleWakeEnabled(false) && (!restoreLightSleep || lightSleepDisabled);
  esp_sleep_disable_wakeup_source(ESP_SLEEP_WAKEUP_TIMER);
#endif
#ifdef ESP32C3
  wakeReady = wakeReady && esp_deep_sleep_enable_gpio_wakeup(
      1ULL << GPIO_NUM_BUTTON_POWER, ESP_GPIO_WAKEUP_GPIO_LOW) == ESP_OK;
#else
  wakeReady = wakeReady && configureWakePinsForDeepSleep() &&
              esp_sleep_enable_ext1_wakeup_io(deepSleepWakeMask(), ESP_EXT1_WAKEUP_ANY_LOW) == ESP_OK;
#endif
  if (!wakeReady) {
#ifndef ESP32C3
    releaseWakePinsFromRtcMode();
    pinMode(BUTTON_CIRCLE, INPUT_PULLUP);
    pinMode(BUTTON_SQUARE, INPUT_PULLUP);
    pinMode(BATTERY_CHARGING, INPUT_PULLUP);
#ifdef USB_DET
    pinMode(USB_DET, INPUT_PULLUP);
#endif
#endif
#if HDS_ENABLE_ENERGY_MENU
    if (restoreLightSleep) setEnergyLightSleepEnabled(true);
#endif
    if (resumeGauge) fuelGaugeResume();
    if (!resumeWowSession) cancelScaleShutdown();
    Serial.println("[sleep] wake setup failed; staying awake");
    return;
  }

  if (resumeWowSession) {
    wowResumeSleepSession();
  } else {
    stopScalePeripheralsForSleep();
    wowCaptureBaselineForSleep();
  }
  wowArmSleepTimer();
  if (!resumeWowSession) scale.powerDown();

  pinMode(OLED_SDIN, OUTPUT);  digitalWrite(OLED_SDIN, LOW);
  pinMode(OLED_SCLK, OUTPUT);  digitalWrite(OLED_SCLK, LOW);
  pinMode(OLED_DC, OUTPUT);    digitalWrite(OLED_DC, LOW);
  pinMode(OLED_RST, OUTPUT);   digitalWrite(OLED_RST, LOW);
  pinMode(OLED_CS, OUTPUT);    digitalWrite(OLED_CS, LOW);
  gpio_hold_en((gpio_num_t)OLED_SDIN);
  gpio_hold_en((gpio_num_t)OLED_SCLK);
  gpio_hold_en((gpio_num_t)OLED_DC);
  gpio_hold_en((gpio_num_t)OLED_RST);
  gpio_hold_en((gpio_num_t)OLED_CS);

  pinMode(SCALE_SCLK, OUTPUT); digitalWrite(SCALE_SCLK, LOW);
  pinMode(SCALE_PDWN, OUTPUT); digitalWrite(SCALE_PDWN, LOW);
  pinMode(SCALE_DOUT, INPUT);
  gpio_hold_en((gpio_num_t)SCALE_SCLK);
  gpio_hold_en((gpio_num_t)SCALE_PDWN);
  gpio_hold_en((gpio_num_t)SCALE_DOUT);

  pinMode(SCALE2_SCLK, OUTPUT); digitalWrite(SCALE2_SCLK, LOW);
  pinMode(SCALE2_PDWN, OUTPUT); digitalWrite(SCALE2_PDWN, LOW);
  pinMode(SCALE2_DOUT, INPUT);
  gpio_hold_en((gpio_num_t)SCALE2_SCLK);
  gpio_hold_en((gpio_num_t)SCALE2_PDWN);
  gpio_hold_en((gpio_num_t)SCALE2_DOUT);

  pinMode(I2C_SCL, OUTPUT); digitalWrite(I2C_SCL, LOW);
  pinMode(I2C_SDA, OUTPUT); digitalWrite(I2C_SDA, LOW);
  gpio_hold_en((gpio_num_t)I2C_SCL);
  gpio_hold_en((gpio_num_t)I2C_SDA);

  if (fuelGaugeLegacyHardware()) {
    digitalWrite(ACC_PWR_CTRL, LOW);
    gpio_hold_en((gpio_num_t)ACC_PWR_CTRL);
  }
  digitalWrite(PWR_CTRL, LOW);
  gpio_hold_en((gpio_num_t)PWR_CTRL);
#if defined(USB_DET) && !defined(ESP32C3)
  fuelGaugeReleaseChargeForBatterySleep(releaseChargeForBatterySleep,
      rtc_gpio_get_level((gpio_num_t)USB_DET) == HIGH &&
      rtc_gpio_get_level((gpio_num_t)BATTERY_CHARGING) == HIGH);
#endif
  gpio_deep_sleep_hold_en();
  Serial.printf("[sleep] wow=%d circle=%d square=%d charge=%d\n", i_wow_interval,
                rtc_gpio_get_level((gpio_num_t)BUTTON_CIRCLE),
                rtc_gpio_get_level((gpio_num_t)BUTTON_SQUARE),
                rtc_gpio_get_level((gpio_num_t)BATTERY_CHARGING));
  Serial.flush();
  esp_deep_sleep_start();
}
#endif  //ESP32


void shut_down_now() {
  if (!prepareScaleShutdown()) return;
  Serial.println("power off");
#ifdef BUZZER
  buzzer.beep(1, BUZZER_DURATION);
#endif
  u8g2.setFontDirection(0);
  if (b_screenFlipped)
    u8g2.setDisplayRotation(U8G2_R0);
  else
    u8g2.setDisplayRotation(U8G2_R2);
  refreshOLED((char*)"Off", FONT_M);
#ifdef ESPNOW
  if (b_espnow) {
    b_power_off = 1;
    updateEspnow(1);
  }
#endif
#ifdef BUZZER
  buzzer.off();
#endif
  delay(1000);
  esp32_sleep();
}


void shut_down_low_battery(float voltage) {
  if (!prepareScaleShutdown()) return;
  if (t_batteryRefresh > 0){
    Serial.print("Low battery, voltage:");
    Serial.println(voltage);
    refreshOLED((char*)"Low battery", FONT_M);
#ifdef ESPNOW
    if (b_espnow) {
      b_power_off = 1;
      updateEspnow(1);
    }
#endif
    sendBlePowerOff(3);
#if HDS_FEATURE_WEBSOCKET
    sendWebsocketPowerOff(3);
#endif
#ifdef BUZZER
    buzzer.off();
#endif
    delay(1000);
    esp32_sleep();
  }
}

void shut_down_now_nobeep() {
  if (usbPowerKeepsAwake()) {
    enterUsbStandby();
    return;
  }
  if (!prepareScaleShutdown()) return;
  Serial.println("power off no beep");
  u8g2.setFontDirection(0);
  if (b_screenFlipped)
    u8g2.setDisplayRotation(U8G2_R0);
  else
    u8g2.setDisplayRotation(U8G2_R2);
  refreshOLED((char*)"Off", FONT_M);
#ifdef ESPNOW
  if (b_espnow) {
    b_power_off = 1;
    updateEspnow(1);
  }
#endif
#ifdef BUZZER
  buzzer.off();
#endif
  delay(1000);
  esp32_sleep();
}

void shut_down_now_accidentTouch() {
  if (!prepareScaleShutdown()) return;
  Serial.println("accdient on, power off...");
#ifdef ESPNOW
  if (b_espnow) {
    b_power_off = 1;
    updateEspnow(1);
  }
#endif
  esp32_sleep();
}

void updateBattery(int batteryPin){
  if (b_hasFuelGauge) {
    const FuelGaugeReading reading = fuelGaugeReading();
    if (!reading.valid || reading.sequence == powerCadence.fuelGaugeSampleSequence) return;
    f_batteryVoltage = reading.voltageMv / 1000.0f;
    powerCadence.fuelGaugeSampleSequence = reading.sequence;
  } else if (!fuelGaugeLegacyHardware()) {
    return;
  } else {
#ifdef ADS1115ADC
    (void)batteryPin;
    if (!readBatteryVoltage(f_batteryVoltage)) {
      t_batteryRefresh = millis() - (i_batteryRefreshTareInterval - 1000UL);
      if (usbPowerKeepsAwake()) {
        powerCadence.batteryReadFailures = 0;
      } else if (++powerCadence.batteryReadFailures >= 30) {
        powerCadence.batteryReadFailures = 0;
        Serial.println("Battery voltage unavailable, powering off");
        shut_down_now_nobeep();
      }
      return;
    }
    powerCadence.batteryReadFailures = 0;
#else
    int adcValue = analogRead(batteryPin);
    float voltageAtPin = (adcValue / adcResolution) * referenceVoltage;
    float batteryVoltage = voltageAtPin * dividerRatio;
    float correctedVoltage = batteryVoltage * f_batteryCalibrationFactor;
    f_batteryVoltage = correctedVoltage;
#endif
  }
  const int percent = b_hasFuelGauge
      ? static_cast<int>(fuelGaugeSocPercent())
      : constrain(static_cast<int>(map(f_batteryVoltage * 1000,
          showEmptyBatteryBelowVoltage * 1000,
          showFullBatteryAboveVoltage * 1000, 0, 100)), 0, 100);
  portENTER_CRITICAL(&batteryStateMux);
  batteryPercentCached = percent;
  portEXIT_CRITICAL(&batteryStateMux);
  t_batteryRefresh = millis();
  powerCadence.batterySampleSequence++;
}

void serviceFuelGauge() {
  fuelGaugeLoop();
  if (!b_hasFuelGauge) return;
  updateBattery(BATTERY_PIN);
  if (fuelGaugeRuntime.capacityPersistPending &&
      storagePutInt(KEY_BAT_CAPACITY, fuelGaugeRuntime.desiredCapacity) &&
      storagePutBool(KEY_BAT_CAPACITY_SET, true)) {
    fuelGaugeRuntime.capacityPersistPending = false;
  }
}

float getUsbVoltage(int usbPin) {
  int adcValue = analogRead(usbPin);
  float voltageAtPin = (adcValue / adcResolution) * referenceVoltage;
  float usbVoltage = voltageAtPin * 2.0;
  return usbVoltage;
}

bool processNewBatterySample() {
  if (!powerCadence.batterySamples.shouldEvaluate(powerCadence.batterySampleSequence)) {
    return false;
  }
  if (b_is_charging || f_batteryVoltage > lowBatteryThreshold) {
    i_lowBatteryCount = 0;
  } else if (f_batteryVoltage < lowBatteryThreshold) {
    i_lowBatteryCount++;
    i_lowBatteryCountTotal++;
    if (!EnergyRuntimePolicy::lowBatteryConfirmed(i_lowBatteryCount) &&
        i_batteryRefreshTareInterval > 1000) {
      t_batteryRefresh = millis() - (i_batteryRefreshTareInterval - 1000);
    }
  }
  const bool confirmed = EnergyRuntimePolicy::lowBatteryConfirmed(i_lowBatteryCount);
  if (confirmed) {
    shut_down_low_battery(f_batteryVoltage);
  }
  return confirmed;
}

void resetAutoOffTimer(unsigned long now) {
  t_power_off = now;
  autoOffWeightActivity.reset(now, f_displayedValue);
}

void evaluateAutoOff(double seconds, bool showCountdown) {
  const unsigned long now = millis();
  if (autoOffWeightActivity.update(now, f_displayedValue)) {
    t_power_off = now;
  }
  if (!powerCadence.autoOff.shouldRun(now, 1000)) return;
  const double timeLeft = seconds - (now - t_power_off) / 1000;
  if (showCountdown) {
    Serial.print(timeLeft);
    Serial.println(" seconds to power off");
  }
  if (timeLeft <= 0 && b_autoSleep) {
    shut_down_now();
  }
}

void power_off(int min) {
  serviceFuelGauge();
  if (processNewBatterySample()) return;
  if (min == -1) {
    resetAutoOffTimer(millis());
  } else if (min > 0 && !b_is_charging) {
    evaluateAutoOff(min * 60.0, true);
  }
}

#if defined(ACC_MPU6050) || defined(ACC_BMA400)
void power_off_gyro(int sec) {
  if (b_is_charging || b_softSleep) {
    t_power_off_gyro = 0;
    return;
  }
  const unsigned long now = millis();
  if (sec == -1 || t_power_off_gyro == 0) {
    t_power_off_gyro = now;
    return;
  }
  if (sec > 0 && now - t_power_off_gyro >= sec * 1000UL) {
    sendBlePowerOff(4);
#if HDS_FEATURE_WEBSOCKET
    sendWebsocketPowerOff(4);
#endif
    shut_down_now();
  }
}
#endif

void power_off(double sec) {
  serviceFuelGauge();
  if (processNewBatterySample()) return;
  if (sec == -1) {
    resetAutoOffTimer(millis());
  } else if (sec > 0 && !b_is_charging) {
    evaluateAutoOff(sec, false);
  }
}

#ifdef CHECKBATTERY
float readCheckBatteryVoltage(int pin) {
  return analogRead(pin) * f_vref / (pow(2, ADC_BIT) - 1) * f_divider_factor;
}

float get_usb_voltage() {
  Serial.print("get_usb_voltage");
  Serial.println(readCheckBatteryVoltage(USB_PIN));
  return readCheckBatteryVoltage(USB_PIN);
}

float get_bat_voltage() {
  if (b_hasFuelGauge) return fuelGaugeVoltageV();
  if (!fuelGaugeLegacyHardware()) return 0;
#ifdef ADS1115ADC
  return f_batteryVoltage;
#else
  Serial.print("get_bat_voltage");
  Serial.println(readCheckBatteryVoltage(BATTERY_PIN));
  return readCheckBatteryVoltage(BATTERY_PIN);
#endif
}

#endif  //CHECKBATTERY

void checkBattery() {
  const int perc = batteryPercent();
#if defined(V7_4) || defined(V7_5) || defined(V8_0) || defined(V8_1)
  if (digitalRead(USB_DET) == LOW) {
#else
  if (digitalRead(BATTERY_CHARGING) == LOW) {
#endif
    b_is_charging = true;
    c_battery = (char*)"6";
  } else {
    b_is_charging = false;
    if (perc <= 5) {
      c_battery = (char*)"0";
    } else if (perc > 5 && perc <= 20) {
      c_battery = (char*)"1";
    } else if (perc > 20 && perc <= 40) {
      c_battery = (char*)"2";
    } else if (perc > 40 && perc <= 60) {
      c_battery = (char*)"3";
    } else if (perc > 60 && perc <= 80) {
      c_battery = (char*)"4";
    } else if (perc > 80) {
      c_battery = (char*)"5";
    }
  }
#if defined(ACC_MPU6050) || defined(ACC_BMA400)
  if (b_is_charging || b_softSleep) t_power_off_gyro = 0;
#endif
}
#endif
