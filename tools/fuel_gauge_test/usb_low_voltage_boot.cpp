#include "fuel_gauge.h"
#include "config.h"
#include <Wire.h>
#include "driver/gpio.h"

volatile bool b_hasFuelGauge = false;
volatile bool b_batteryProtect = true;
FuelGaugeRuntime fuelGaugeRuntime;
bool fuelGaugeStoreReseal(bool) { return true; }
bool fuelGaugeStoreCapacity(uint16_t) { return true; }
int GPIO_power_on_with = BATTERY_CHARGING;
bool b_is_charging = false;
bool b_ble_enabled = true;
bool usbLowVoltageRetryArmed = false;
bool usbLowVoltageKnownGauge = false;
struct { int armed = 1; } wowRtc;
constexpr int ESP_OK = 0, ESP_SLEEP_WAKEUP_ALL = 0, ESP_EXT1_WAKEUP_ANY_LOW = 0;
uint64_t extMask = 0, timerUs = 0;
bool deepHold = false;
struct Slept {};
#define BUTTON_PIN_BITMASK(pin) (1ULL << (pin))
bool usbPowerKeepsAwake() { return digitalRead(USB_DET) == LOW; }
void gpio_deep_sleep_hold_en() { deepHold = true; }
bool configureWakePinsForDeepSleep() { return true; }
int rtc_gpio_get_level(int pin) { return digitalRead(pin); }
int esp_sleep_disable_wakeup_source(int) { extMask = timerUs = 0; return ESP_OK; }
int esp_sleep_enable_ext1_wakeup_io(uint64_t mask, int) { extMask = mask; return ESP_OK; }
int esp_sleep_enable_timer_wakeup(uint64_t interval) { timerUs = interval; return ESP_OK; }
void esp_deep_sleep_start() { throw Slept{}; }
void serviceFuelGauge() { fuelGaugeLoop(); }
bool quiesceFuelGaugeForShutdown() {
  fuelGaugeRequestQuiesce();
  const auto start = millis();
  while (fuelGaugeQuiesceStatus() == FuelGaugeQuiesceStatus::Pending && millis() - start < 8000) {
    serviceFuelGauge(); delay(1);
  }
  return fuelGaugeQuiesceStatus() == FuelGaugeQuiesceStatus::Complete;
}
#include "usb_low_voltage_boot.h"

static void reset() {
  fakeMicros = 0; fakeMillisBase = 0;
  pinModes.fill(-1); pinLevels.fill(HIGH); pinHolds.fill(false); pinWrites.clear();
  pinMode(PWR_CTRL, OUTPUT); digitalWrite(PWR_CTRL, HIGH);
  pinMode(OLED_RST, OUTPUT); digitalWrite(OLED_RST, LOW);
  pinLevels[USB_DET] = LOW; pinLevels[BATTERY_CHARGING] = LOW;
  GPIO_power_on_with = BATTERY_CHARGING;
  b_hasFuelGauge = false; b_batteryProtect = true; fuelGaugeRuntime = FuelGaugeRuntime{};
  b_is_charging = false; b_ble_enabled = true; usbLowVoltageRetryArmed = false; usbLowVoltageKnownGauge = false;
  wowRtc.armed = 1; extMask = timerUs = 0; deepHold = false; Wire = FakeWire{};
}
static bool run(bool retry, bool configure) {
  try { assert(usbLowVoltageBootGuard(retry, configure, 700, false)); }
  catch (const Slept &) { return true; }
  return false;
}
static void checkSleep(bool expectCharge) {
  assert(deepHold && pinHolds[PWR_CTRL] && pinLevels[PWR_CTRL] == LOW);
  assert(pinHolds[OLED_RST] && pinLevels[OLED_RST] == LOW);
  assert(pinHolds[CHRG_CTRL] && pinLevels[CHRG_CTRL] == (expectCharge ? LOW : HIGH));
  if (pinLevels[USB_DET] == LOW || pinLevels[BATTERY_CHARGING] == LOW)
    assert((extMask & (BUTTON_PIN_BITMASK(USB_DET) | BUTTON_PIN_BITMASK(BATTERY_CHARGING))) == 0);
  assert(wowRtc.armed == 0 && usbLowVoltageKnownGauge);
}
int main() {
  reset(); Wire.present = false;
  assert(!run(false, true));
  assert(!b_hasFuelGauge && fuelGaugeLegacyHardware());
  assert(pinModes[CHRG_CTRL] == -1 && pinModes[GPOUT] == -1 && !deepHold);
  reset(); Wire.words[0x04] = 3301;
  assert(!run(false, true));
  assert(b_hasFuelGauge && b_is_charging && !b_ble_enabled);
  assert(!deepHold && Wire.commands.empty());
  for (uint16_t voltage : {uint16_t(3299), uint16_t(3300)}) {
    reset(); Wire.words[0x04] = voltage;
    assert(run(false, false)); checkSleep(false);
    assert(usbLowVoltageRetryArmed && timerUs == UsbLowVoltagePolicy::retryIntervalUs);
    assert((extMask & BUTTON_PIN_BITMASK(USB_DET)) == 0 && Wire.commands.empty());
  }
  reset(); pinLevels[USB_DET] = LOW; pinLevels[BATTERY_CHARGING] = HIGH; Wire.words[0x04] = 3299;
  assert(run(false, false)); checkSleep(false);
  assert((extMask & (BUTTON_PIN_BITMASK(USB_DET) | BUTTON_PIN_BITMASK(BATTERY_CHARGING))) == 0);
  reset(); pinLevels[USB_DET] = HIGH; pinLevels[BATTERY_CHARGING] = LOW; Wire.words[0x04] = 3299;
  assert(run(false, false)); checkSleep(false);
  assert((extMask & BUTTON_PIN_BITMASK(BATTERY_CHARGING)) == 0);
  assert(timerUs == UsbLowVoltagePolicy::retryIntervalUs);
  reset(); Wire.words[0x04] = 3299;
  assert(run(false, false)); checkSleep(false);
  assert(usbLowVoltageRetryArmed && timerUs == UsbLowVoltagePolicy::retryIntervalUs);
  const bool knownGauge = usbLowVoltageKnownGauge;
  reset(); Wire.words[0x04] = 3300;
  assert(run(knownGauge, false)); checkSleep(false);
  assert(usbLowVoltageRetryArmed && timerUs == UsbLowVoltagePolicy::retryIntervalUs);
  reset(); Wire.words[0x04] = 3301;
  assert(!run(knownGauge, false));
  assert(b_hasFuelGauge && b_is_charging && !b_ble_enabled && !deepHold);
  assert(Wire.commands.empty());
  reset(); Wire.words[0x04] = 3200;
  assert(run(false, true)); checkSleep(true);
  assert(fuelGaugeRuntime.ready && fuelGaugeReading().valid);
  reset(); Wire.words[0x04] = 3200; Wire.words[0x1c] = 90;
  assert(run(false, true)); checkSleep(false);
  reset(); Wire.words[0x04] = 3200; Wire.shortReg = 0x04;
  assert(run(false, true)); checkSleep(false);
  assert(Wire.commands.empty());
  reset(); pinLevels[USB_DET] = HIGH; pinLevels[BATTERY_CHARGING] = HIGH;
  assert(run(true, true)); checkSleep(false);
  assert(extMask & BUTTON_PIN_BITMASK(USB_DET));
  assert(extMask & BUTTON_PIN_BITMASK(BATTERY_CHARGING));
  assert(timerUs == 0 && !usbLowVoltageRetryArmed);
  reset(); pinLevels[BUTTON_CIRCLE] = LOW; pinLevels[BUTTON_SQUARE] = LOW; Wire.words[0x04] = 3200;
  assert(run(false, false)); checkSleep(false);
  assert(extMask == 0 && timerUs == UsbLowVoltagePolicy::retryIntervalUs);
  reset(); Wire.present = false;
  assert(run(true, true)); checkSleep(false);
  assert(timerUs == UsbLowVoltagePolicy::retryIntervalUs);
}
