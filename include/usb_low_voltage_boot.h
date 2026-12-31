#ifndef USB_LOW_VOLTAGE_BOOT_H
#define USB_LOW_VOLTAGE_BOOT_H

#include "usb_low_voltage_policy.h"

#if defined(ESP32) && defined(USB_DET)

static void usbLowVoltageHoldLow(gpio_num_t pin) {
  gpio_hold_dis(pin);
  pinMode(pin, OUTPUT);
  digitalWrite(pin, LOW);
  gpio_hold_en(pin);
}

static void usbLowVoltageSleep(bool allowCharge) {
  usbLowVoltageKnownGauge = true;
  const bool usbPresent = usbPowerKeepsAwake();
  const bool plugged = usbPresent || digitalRead(BATTERY_CHARGING) == LOW;
  if (!usbPresent || !allowCharge) fuelGaugeSleep();
  else gpio_hold_en(static_cast<gpio_num_t>(CHRG_CTRL));
#ifdef ADS1232ADC
  wowRtc.armed = 0;
#endif
  esp_sleep_disable_wakeup_source(ESP_SLEEP_WAKEUP_ALL);
  const bool pinsReady = configureWakePinsForDeepSleep();
  uint64_t wakeMask = 0;
  if (pinsReady) {
    if (rtc_gpio_get_level(static_cast<gpio_num_t>(BUTTON_CIRCLE)) == HIGH) wakeMask |= BUTTON_PIN_BITMASK(BUTTON_CIRCLE);
    if (rtc_gpio_get_level(static_cast<gpio_num_t>(BUTTON_SQUARE)) == HIGH) wakeMask |= BUTTON_PIN_BITMASK(BUTTON_SQUARE);
    if (!plugged && rtc_gpio_get_level(static_cast<gpio_num_t>(USB_DET)) == HIGH) wakeMask |= BUTTON_PIN_BITMASK(USB_DET);
    if (!plugged && rtc_gpio_get_level(static_cast<gpio_num_t>(BATTERY_CHARGING)) == HIGH) wakeMask |= BUTTON_PIN_BITMASK(BATTERY_CHARGING);
  }
  const bool extReady = wakeMask != 0 && esp_sleep_enable_ext1_wakeup_io(wakeMask, ESP_EXT1_WAKEUP_ANY_LOW) == ESP_OK;
  usbLowVoltageRetryArmed = plugged || !extReady || (wakeMask & BUTTON_PIN_BITMASK(USB_DET)) == 0;
  if (usbLowVoltageRetryArmed && esp_sleep_enable_timer_wakeup(UsbLowVoltagePolicy::retryIntervalUs) != ESP_OK) {
    Serial.println("[boot] low-voltage timer setup failed");
    fuelGaugeSleep();
  }
  Wire.end();
  const gpio_num_t lowPins[] = {static_cast<gpio_num_t>(OLED_SDIN), static_cast<gpio_num_t>(OLED_SCLK),
      static_cast<gpio_num_t>(OLED_DC), static_cast<gpio_num_t>(OLED_RST), static_cast<gpio_num_t>(OLED_CS),
      static_cast<gpio_num_t>(SCALE_SCLK), static_cast<gpio_num_t>(SCALE_PDWN),
      static_cast<gpio_num_t>(SCALE2_SCLK), static_cast<gpio_num_t>(SCALE2_PDWN),
      static_cast<gpio_num_t>(I2C_SCL), static_cast<gpio_num_t>(I2C_SDA), static_cast<gpio_num_t>(PWR_CTRL)};
  for (const auto pin : lowPins) usbLowVoltageHoldLow(pin);
  for (const auto pin : {static_cast<gpio_num_t>(SCALE_DOUT), static_cast<gpio_num_t>(SCALE2_DOUT)}) {
    gpio_hold_dis(pin);
    pinMode(pin, INPUT);
    gpio_hold_en(pin);
  }
  gpio_deep_sleep_hold_en();
  Serial.println("[boot] USB low voltage, OLED remains off");
  Serial.flush();
  esp_deep_sleep_start();
  while (true) delay(1000);
}

static bool usbLowVoltageBootGuard(bool knownGauge, bool canConfigure, uint16_t batteryCapacity, bool adoptCapacity) {
  fuelGaugeStartDetection(batteryCapacity, adoptCapacity);
  while (!fuelGaugePollDetection()) delay(1);
  if (!b_hasFuelGauge) {
    if (knownGauge) {
      gpio_set_level(static_cast<gpio_num_t>(CHRG_CTRL), HIGH);
      pinMode(CHRG_CTRL, OUTPUT);
      digitalWrite(CHRG_CTRL, HIGH);
      gpio_hold_dis(static_cast<gpio_num_t>(CHRG_CTRL));
      gpio_hold_en(static_cast<gpio_num_t>(CHRG_CTRL));
      usbLowVoltageSleep(false);
    }
    return true;
  }
  if (!usbPowerKeepsAwake()) usbLowVoltageSleep(false);
  uint16_t voltageMv = 0;
  const bool valid = fuelGaugeReadStartupVoltage(voltageMv);
  if (!UsbLowVoltagePolicy::shouldSleep(true, valid, voltageMv)) {
    GPIO_power_on_with = BATTERY_CHARGING;
    b_is_charging = true;
    b_ble_enabled = false;
    return true;
  }
  digitalWrite(PWR_CTRL, LOW);
  Serial.printf("[boot] USB gauge voltage=%u mV (valid=%d)\n", voltageMv, valid);
  if (canConfigure && valid && usbPowerKeepsAwake()) {
    fuelGaugeAllowConfiguration();
    const unsigned long start = millis();
    while (usbPowerKeepsAwake() && millis() - start < 12000) {
      serviceFuelGauge();
      if (fuelGaugeRuntime.ready && fuelGaugeReading().valid && !fuelGaugeBusy()) break;
      delay(1);
    }
  }
  const bool permit = UsbLowVoltagePolicy::allowHeldCharging(usbPowerKeepsAwake(),
      fuelGaugeRuntime.ready && !fuelGaugeBusy() && !fuelGaugeRuntime.configurationPending &&
      !fuelGaugeRuntime.resealPending && !fuelGaugeRuntime.sealRequired && !fuelGaugeRuntime.recoveryPending,
      fuelGaugeReading().valid, fuelGaugeRuntime.chargeEnabled);
  if (!permit && fuelGaugeBusy()) quiesceFuelGaugeForShutdown();
  usbLowVoltageSleep(permit);
  return false;
}

#endif
#endif
