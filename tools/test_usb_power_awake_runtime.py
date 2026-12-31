import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

from test_usb_text_actions_contract import block_after


ROOT = Path(__file__).resolve().parents[1]

HARNESS = r'''
#include <array>
#include <cassert>
#include <cmath>
#include <cstdint>
#include <limits>
#include <string>
#include <vector>
#define ESP32
#if defined(TEST_ENERGY)
#define HDS_ENABLE_ENERGY_MENU 1
#else
#define HDS_ENABLE_ENERGY_MENU 0
#endif
#if defined(TEST_GRINDER)
#define HDS_ENABLE_GRINDER 1
#else
#define HDS_ENABLE_GRINDER 0
#endif
#define HDS_FEATURE_WIFI 0
#define HDS_FEATURE_WEBSERVER 0
#define HDS_FEATURE_WEBSOCKET 1
#ifdef TEST_USB_DETECT
#define USB_DET 8
#endif
#define BUTTON_PIN_BITMASK(pin) (1ULL << (pin))
@PIN_MASK@
constexpr int LOW = 0, HIGH = 1, INPUT = 0, OUTPUT = 1, INPUT_PULLUP = 2, ESP_OK = 0;
constexpr int BUTTON_CIRCLE = 1, BUTTON_SQUARE = 2, BATTERY_CHARGING = 10;
constexpr int OLED_SDIN = 7, OLED_SCLK = 15, OLED_DC = 16, OLED_RST = 17, OLED_CS = 18;
constexpr int SCALE_SCLK = 12, SCALE_PDWN = 13, SCALE_DOUT = 11;
constexpr int SCALE2_SCLK = 48, SCALE2_PDWN = 9, SCALE2_DOUT = 47;
constexpr int I2C_SDA = 5, I2C_SCL = 4, ACC_PWR_CTRL = 14, PWR_CTRL = 3;
constexpr int RTC_GPIO_MODE_INPUT_ONLY = 0, ESP_EXT1_WAKEUP_ANY_LOW = 0;
constexpr int U8G2_R0 = 0, U8G2_R2 = 2, FONT_M = 0;
#define GRINDER_MENU_CHORD_HOLD_MS 500
enum esp_sleep_wakeup_cause_t {
  ESP_SLEEP_WAKEUP_UNDEFINED, ESP_SLEEP_WAKEUP_EXT0, ESP_SLEEP_WAKEUP_EXT1,
  ESP_SLEEP_WAKEUP_TIMER, ESP_SLEEP_WAKEUP_TOUCHPAD, ESP_SLEEP_WAKEUP_ULP
};
using gpio_num_t = int;
bool b_powerOff = false, b_screenFlipped = false;
bool b_softSleep = false, b_u8g2Sleep = false, b_chargingOLED = true;
bool b_shutdownFailBle = false, b_showChargingUI = false, b_is_charging = false;
bool b_menu = false, b_calibration = false, b_ble_enabled = true;
bool b_buttonChordSuppressUntilRelease = false, b_grinderMenuDirectEntry = false;
bool usbWakeChordPending = false;
unsigned long usbWakePressedAt = 0;
bool handleMenuChord();
struct { bool active = false; } circle_press_data, square_press_data;
struct { bool enabled = false; } grinderSettings;
enum { GRINDER_STATE_CONNECTED, GRINDER_STATE_ARMED, GRINDER_STATE_GRINDING,
       GRINDER_STATE_STOPPING, GRINDER_STATE_ERROR };
struct {
  int state = GRINDER_STATE_CONNECTED;
  bool relayOn = false;
  struct { bool active = false; } recovery;
} grinderRuntime;
bool grinderPaused = false, explicitDisplayOff = false;
bool oledPowerSave = true, offPowerSave = true, attachUsbOnNextDelay = false;
int oledContrast = 0, oledDirection = -1, oledRotation = -1;
int offContrast = 0, offDirection = -1, offRotation = -1, offFrames = 0;
int grinderShutdownCalls = 0, driverStops = 0, gaugeResumes = 0, holds = 0;
bool failExt1 = false, failLightSleepDisable = false, failIdleWakeDisable = false;
int failRtcPin = -1;
bool attachUsbAtFinalRailHold = false;
unsigned long offShownAt = 0;
void grinderPauseForMenu() { grinderPaused = grinderSettings.enabled; }
void grinderResumeAfterMenu() { grinderPaused = false; }
void grinderResumeAfterCancelledShutdown() { grinderResumeAfterMenu(); }
void grinderPrepareForShutdown() {
  ++grinderShutdownCalls;
  grinderPaused = true;
  grinderRuntime.relayOn = false;
  grinderRuntime.recovery.active = false;
}
void beforeDeepSleepFlush() {}
struct { bool wakeInterruptsAttached = false; } energyIdle;
bool applyEnergyLightSleepSetting(bool enabled) { return enabled || !failLightSleepDisable; }
bool setEnergyIdleWakeEnabled(bool enabled) {
  energyIdle.wakeInterruptsAttached = enabled;
  return enabled || !failIdleWakeDisable;
}
bool setEnergyLightSleepEnabled(bool enabled) { return setEnergyIdleWakeEnabled(enabled); }
void esp_sleep_disable_wakeup_source(int) {}
void requestEnergyDisplay(bool enabled) { explicitDisplayOff = !enabled; }
void applyEnergyDisplayCommand(bool enabled) { b_u8g2Sleep = oledPowerSave = !enabled; }
bool wakeScaleFromSoftSleep(const char*) { b_softSleep = false; return true; }
void ble_init() {}
void invalidateMenuFrame() {}
struct Menu {};
const Menu mainItem{}, grinderItem{};
const Menu *mainMenu[] = { &mainItem }, *grinderMenu[] = { &grinderItem };
const Menu **currentMenu = mainMenu, *currentSelection = &mainItem;
int currentMenuSize = 1, currentIndex = 0;
template<typename T, unsigned N> int getMenuSize(T (&)[N]) { return N; }
unsigned long clockMs = 1000, menuChordPressedAt = 0;
unsigned long millis() { return clockMs; }
int effects = 0, i_wakeupPin = -1, GPIO_power_on_with = -1, i_wow_interval = 0;
bool chargingUiActive() { @CHARGING_UI@ }
void resetReleasedScaleButtons() {}
unsigned long t_batteryRefresh = 1;
uint64_t GPIO_reason = 0, wakeStatus = 0, armedMask = 0;
esp_sleep_wakeup_cause_t wakeCause = ESP_SLEEP_WAKEUP_EXT1;
std::array<int, 64> levels;
std::vector<int> configured, released;
int digitalRead(int pin) { return levels[pin]; }
int rtc_gpio_get_level(int pin) { return levels[pin]; }
int rtc_gpio_hold_dis(int) { return ESP_OK; }
int rtc_gpio_init(int pin) { configured.push_back(pin); return pin == failRtcPin ? -1 : ESP_OK; }
int rtc_gpio_set_direction(int, int) { return ESP_OK; }
int rtc_gpio_pullup_en(int) { return ESP_OK; }
int rtc_gpio_pulldown_dis(int) { return ESP_OK; }
void rtc_gpio_deinit(int pin) { released.push_back(pin); }
void gpio_hold_en(int pin) {
  ++effects; ++holds;
#ifdef USB_DET
  if (pin == PWR_CTRL && attachUsbAtFinalRailHold) {
    levels[USB_DET] = LOW;
    attachUsbAtFinalRailHold = false;
  }
#else
  (void)pin;
#endif
}
void gpio_deep_sleep_hold_en() { ++effects; }
void pinMode(int, int) { ++effects; }
void digitalWrite(int, int) { ++effects; }
void delay(int amount) {
  ++effects;
  clockMs += amount;
  if (attachUsbOnNextDelay) {
    levels[8] = LOW;
    attachUsbOnNextDelay = false;
  }
}
void bleShutdown() { ++driverStops; ++effects; }
void sendBlePowerOff(int) { ++effects; }
void sendWebsocketPowerOff(int) { ++effects; }
void wowCaptureBaselineForSleep() { ++effects; }
void wowResumeSleepSession() { ++effects; }
void wowArmSleepTimer() { ++effects; }
void fuelGaugeSleep() { ++driverStops; ++effects; }
bool batterySleepReady = false, batteryChargeReleased = false;
bool fuelGaugeBatterySleepReady() { return batterySleepReady; }
void fuelGaugeReleaseChargeForBatterySleep(bool verified, bool externalAbsent) {
  batteryChargeReleased = verified && externalAbsent;
}
enum class FuelGaugeQuiesceStatus { Running, Pending, Complete, Failed };
bool gaugeStarted = false, gaugeCleanupFails = false, quiescing = false;
unsigned long gaugeCleanupDuration = 0, gaugeCleanupStartedAt = 0;
int gaugeServices = 0;
void fuelGaugeRequestQuiesce() { quiescing = true; gaugeCleanupStartedAt = millis(); }
void fuelGaugeResume() { quiescing = false; ++gaugeResumes; }
FuelGaugeQuiesceStatus fuelGaugeQuiesceStatus() {
  if (!quiescing) return FuelGaugeQuiesceStatus::Running;
  if (!gaugeStarted) return FuelGaugeQuiesceStatus::Complete;
  if (millis() - gaugeCleanupStartedAt < gaugeCleanupDuration) return FuelGaugeQuiesceStatus::Pending;
  return gaugeCleanupFails ? FuelGaugeQuiesceStatus::Failed : FuelGaugeQuiesceStatus::Complete;
}
void serviceFuelGauge() { ++gaugeServices; }
bool fuelGaugeLegacyHardware() { return false; }
void refreshOLED(char* text, int) {
  assert(!HDS_ENABLE_GRINDER || grinderShutdownCalls > 0);
  ++effects;
  if (std::string(text) != "Off") return;
  ++offFrames;
  offShownAt = millis();
  offPowerSave = oledPowerSave;
  offContrast = oledContrast;
  offDirection = oledDirection;
  offRotation = oledRotation;
}
std::string String(int value) { return std::to_string(value); }
struct {
  template<class T> void print(T) { ++effects; }
  template<class T> void println(T) { ++effects; }
  template<class... T> void printf(const char*, T...) { ++effects; }
  void flush() { ++effects; }
} Serial;
struct {
  void setPowerSave(int value) { ++driverStops; ++effects; oledPowerSave = value; }
  void setContrast(int value) { ++effects; oledContrast = value; }
  void setFontDirection(int value) { ++effects; oledDirection = value; }
  void setDisplayRotation(int value) { ++effects; oledRotation = value; }
} u8g2;
struct { void powerDown() { ++driverStops; ++effects; } } scale;
esp_sleep_wakeup_cause_t esp_sleep_get_wakeup_cause() { return wakeCause; }
uint64_t esp_sleep_get_ext1_wakeup_status() { return wakeStatus; }
int esp_sleep_enable_ext1_wakeup_io(uint64_t mask, int) {
  if (failExt1) return -1;
  armedMask = mask;
  return ESP_OK;
}
struct Sleep {};
void esp_deep_sleep_start() { throw Sleep{}; }
void enterUsbStandby();
@FUNCTIONS@
@STANDBY_FUNCTIONS@

void testStandbyOffScreen() {
  for (bool display : {false, true}) {
    for (bool flipped : {false, true}) {
      for (bool asleep : {false, true}) {
        levels.fill(HIGH);
        levels[8] = LOW;
        b_menu = b_calibration = b_softSleep = false;
        b_chargingOLED = display;
        b_screenFlipped = flipped;
        b_u8g2Sleep = oledPowerSave = asleep;
        oledContrast = offFrames = gaugeServices = 0;
        clockMs = std::numeric_limits<unsigned long>::max() - 500;
        enterUsbStandby();
        assert(offFrames == 1 && !offPowerSave && offContrast == 255);
        assert(offDirection == 0 && offRotation == (flipped ? U8G2_R0 : U8G2_R2));
        assert(millis() - offShownAt >= 1000 && millis() - offShownAt < 1020);
        assert(gaugeServices >= 50);
        assert(oledPowerSave == !display && b_u8g2Sleep == !display);
      }
    }
  }
}

void testLateUsbCancellation() {
#ifdef USB_DET
  for (bool failed : {false, true}) {
    levels.fill(HIGH);
    b_menu = b_calibration = b_showChargingUI = false;
    GPIO_power_on_with = BUTTON_CIRCLE;
    b_powerOff = gaugeStarted = attachUsbOnNextDelay = true;
    gaugeCleanupDuration = failed ? 12000 : 3500;
    gaugeCleanupFails = failed;
    quiescing = false;
    gaugeResumes = driverStops = holds = 0;
    bool slept = false;
    try { esp32_sleep(); } catch (const Sleep&) { slept = true; }
    assert(!slept && !b_powerOff && !grinderPaused && !quiescing);
    assert(gaugeResumes == 1 && driverStops == 0 && holds == 0);
    gaugeStarted = gaugeCleanupFails = false;
  }
  for (const auto shutdown : {shut_down_now, shut_down_now_nobeep}) {
    levels.fill(HIGH);
    b_menu = b_calibration = false;
    b_powerOff = true;
    GPIO_power_on_with = BUTTON_CIRCLE;
    grinderPaused = false;
    attachUsbOnNextDelay = true;
    bool slept = false;
    try { shutdown(); } catch (const Sleep&) { slept = true; }
    assert(!slept && !b_powerOff && !grinderPaused);
    assert(GPIO_power_on_with == BUTTON_CIRCLE);
  }
  b_menu = true;
  grinderPaused = true;
  assert(cancelUsbPoweredShutdown() && grinderPaused);
  b_menu = false;
#endif
}

void testBatteryChargeReleaseScope() {
#ifdef USB_DET
  for (int test = 0; test < 5; ++test) {
    levels.fill(HIGH);
    b_menu = b_calibration = b_showChargingUI = false;
    GPIO_power_on_with = BUTTON_CIRCLE;
    batterySleepReady = test != 1;
    batteryChargeReleased = false;
    gaugeStarted = true;
    gaugeCleanupDuration = 0;
    gaugeCleanupFails = test == 2;
    quiescing = false;
    if (test == 3) levels[BATTERY_CHARGING] = LOW;
    attachUsbAtFinalRailHold = test == 4;
    bool slept = false;
    try { esp32_sleep(); } catch (const Sleep&) { slept = true; }
    assert(slept && batteryChargeReleased == (test == 0));
    assert(armedMask & BUTTON_PIN_BITMASK(USB_DET));
    assert(armedMask & BUTTON_PIN_BITMASK(BATTERY_CHARGING));
  }
  batterySleepReady = batteryChargeReleased = false;
  gaugeStarted = gaugeCleanupFails = false;
  levels.fill(HIGH);
#endif
}

void testSleepPreparation() {
  levels.fill(HIGH);
  driverStops = holds = 0;
  quiescing = false;
  bool slept = false;
  try { esp32_sleep(true); } catch (const Sleep&) { slept = true; }
  assert(slept && holds > 0 && driverStops == 0 && !quiescing);
  for (int fault = 0; fault < (HDS_ENABLE_ENERGY_MENU ? 4 : 2); ++fault) {
    for (bool alreadyPaused : {false, true}) {
      levels.fill(HIGH);
      b_menu = b_calibration = b_showChargingUI = false;
      GPIO_power_on_with = BUTTON_CIRCLE;
      b_powerOff = true;
      quiescing = alreadyPaused;
      gaugeResumes = driverStops = holds = 0;
      failExt1 = fault == 0;
      failRtcPin = fault == 1 ? BATTERY_CHARGING : -1;
      failLightSleepDisable = fault == 2;
      failIdleWakeDisable = fault == 3;
      energyIdle.wakeInterruptsAttached = true;
      armedMask = 0;
      released.clear();
      slept = false;
      try { esp32_sleep(); } catch (const Sleep&) { slept = true; }
      assert(!slept && !b_powerOff && !grinderPaused && armedMask == 0);
      assert(!driverStops && !holds && quiescing == alreadyPaused);
      assert(gaugeResumes == !alreadyPaused && energyIdle.wakeInterruptsAttached);
      if (failRtcPin >= 0) assert(!released.empty());
    }
  }
  failExt1 = failLightSleepDisable = failIdleWakeDisable = quiescing = false;
  failRtcPin = -1;
}

void testStandbyAndMenu() {
#if HDS_ENABLE_GRINDER
  for (int state : {GRINDER_STATE_CONNECTED, GRINDER_STATE_ARMED, GRINDER_STATE_GRINDING,
                    GRINDER_STATE_STOPPING, GRINDER_STATE_ERROR}) {
    for (bool relayOn : {false, true}) {
      for (bool recovery : {false, true}) {
        grinderSettings.enabled = true;
        grinderRuntime.state = state;
        grinderRuntime.relayOn = relayOn;
        grinderRuntime.recovery.active = recovery;
        GPIO_power_on_with = BUTTON_CIRCLE;
        b_showChargingUI = false;
        b_powerOff = true;
        const int callsBefore = grinderShutdownCalls;
        enterUsbStandby();
        assert(!b_powerOff && GPIO_power_on_with == BATTERY_CHARGING);
        assert(grinderShutdownCalls == callsBefore + 1 && grinderPaused);
      }
    }
  }
  grinderRuntime.state = GRINDER_STATE_CONNECTED;
  grinderRuntime.relayOn = grinderRuntime.recovery.active = false;
#endif
  testStandbyOffScreen();
  for (bool chargingDisplay : {false, true}) {
    levels.fill(HIGH);
    levels[8] = LOW;
    b_chargingOLED = chargingDisplay;
    b_softSleep = b_powerOff = b_shutdownFailBle = true;
    circle_press_data.active = square_press_data.active = true;
    grinderSettings.enabled = true;
    enterUsbStandby();
    assert(!b_powerOff && !b_softSleep && !b_shutdownFailBle);
    assert(GPIO_power_on_with == BATTERY_CHARGING);
    assert(b_showChargingUI == chargingDisplay && b_u8g2Sleep != chargingDisplay);
    assert(!circle_press_data.active && !square_press_data.active);
#if HDS_ENABLE_GRINDER
    assert(grinderPaused);
#endif
    wakeFromChargingUi(BUTTON_CIRCLE);
    assert(GPIO_power_on_with == BUTTON_CIRCLE && !b_showChargingUI);
    assert(!b_u8g2Sleep && !grinderPaused);
    levels[BUTTON_CIRCLE] = LOW;
    assert(buttonChecksSuppressedUntilRelease());
    levels[BUTTON_CIRCLE] = HIGH;
    assert(buttonChecksSuppressedUntilRelease());
    assert(!b_buttonChordSuppressUntilRelease && !buttonChecksSuppressedUntilRelease());
#if HDS_ENABLE_ENERGY_MENU
    assert(!explicitDisplayOff);
#endif
  }
  for (bool grinderEnabled : {false, true}) {
    for (bool standby : {false, true}) {
      levels.fill(HIGH);
      levels[8] = LOW;
      b_menu = b_calibration = false;
      grinderSettings.enabled = grinderEnabled;
      GPIO_power_on_with = standby ? BATTERY_CHARGING : BUTTON_CIRCLE;
      levels[BUTTON_CIRCLE] = levels[BUTTON_SQUARE] = LOW;
      menuChordPressedAt = 0;
      clockMs = std::numeric_limits<unsigned long>::max() - 100;
      const bool available = usbPowerKeepsAwake() || (HDS_ENABLE_GRINDER && grinderEnabled && !standby);
      assert(handleMenuChord() == available);
      if (!available) continue;
      clockMs += 499;
      assert(handleMenuChord() && !b_menu);
      clockMs += 1;
      assert(handleMenuChord() && b_menu && b_buttonChordSuppressUntilRelease);
      assert(currentIndex == 0 && currentSelection == currentMenu[0]);
      const bool grinderMenu = HDS_ENABLE_GRINDER && grinderEnabled && !standby;
      assert(currentMenu == (grinderMenu ? ::grinderMenu : mainMenu));
      assert(!circle_press_data.active && !square_press_data.active);
      assert(!handleMenuChord());
    }
  }
  levels[8] = LOW;
  b_menu = false;
  b_calibration = true;
  assert(!handleMenuChord());
  b_calibration = false;
  b_menu = true;
  assert(!handleMenuChord());
}

int main() {
  for (const bool fail : {false, true}) {
    levels.fill(HIGH);
    gaugeStarted = true;
    gaugeCleanupFails = fail;
    gaugeCleanupDuration = fail ? 12000 : 3500;
    gaugeServices = 0;
    const unsigned long startedAt = millis();
    bool slept = false;
    try { shut_down_low_battery(3.0f); } catch (const Sleep&) { slept = true; }
    assert(slept && gaugeServices > 0);
    assert(millis() - startedAt == 1000 + (fail ? 8000 : 3500));
  }
  gaugeStarted = false;
  gaugeServices = 0;
  const unsigned long beforeAbort = millis();
  try { shut_down_now_accidentTouch(); } catch (const Sleep&) {}
  assert(gaugeServices == 0 && millis() == beforeAbort);
  const auto lowBatteryShutdown = []() { shut_down_low_battery(3.0f); };
  const auto sleep = []() { esp32_sleep(); };
  for (const auto shutdown : {+sleep, shut_down_now, shut_down_now_nobeep,
                              shut_down_now_accidentTouch, +lowBatteryShutdown}) {
    for (int usb : {LOW, HIGH}) {
      levels.fill(HIGH);
      levels[8] = usb;
      effects = 0;
      grinderShutdownCalls = 0;
      b_powerOff = true;
      GPIO_power_on_with = BUTTON_CIRCLE;
      bool slept = false;
      try { shutdown(); } catch (const Sleep&) { slept = true; }
#ifdef USB_DET
      if (usb == LOW) {
        if (shutdown == shut_down_now_nobeep) {
          assert(!slept && !b_powerOff && GPIO_power_on_with == BATTERY_CHARGING);
          assert(b_showChargingUI && !b_u8g2Sleep);
          continue;
        }
        assert(!slept && !b_powerOff && effects == 0);
        continue;
      }
#endif
      assert(slept && effects > 0 && armedMask == deepSleepWakeMask());
    }
  }
  configured.clear();
  released.clear();
  configureWakePinsForDeepSleep();
  releaseWakePinsFromRtcMode();
  assert(configured == released);
  assert(configured == std::vector<int>({BUTTON_CIRCLE, BUTTON_SQUARE, BATTERY_CHARGING
#ifdef USB_DET
      , USB_DET
#endif
  }));
  assert(deepSleepWakeMask() == (PIN_BITMASK
#ifdef USB_DET
      | BUTTON_PIN_BITMASK(USB_DET)
#endif
  ));
  for (uint64_t mask = 0; mask < 16; ++mask) {
    wakeStatus = ((mask & 1) ? BUTTON_PIN_BITMASK(BUTTON_SQUARE) : 0) |
                 ((mask & 2) ? BUTTON_PIN_BITMASK(BUTTON_CIRCLE) : 0) |
                 ((mask & 4) ? BUTTON_PIN_BITMASK(BATTERY_CHARGING) : 0);
#ifdef USB_DET
    wakeStatus |= (mask & 8) ? BUTTON_PIN_BITMASK(USB_DET) : 0;
#endif
    GPIO_power_on_with = -1;
    print_wakeup_reason();
    if (!wakeStatus) {
      assert(GPIO_power_on_with == -1 && i_wakeupPin == -1);
      continue;
    }
    const int expected = mask & 1 ? BUTTON_SQUARE : mask & 2 ? BUTTON_CIRCLE : BATTERY_CHARGING;
    assert(GPIO_power_on_with == expected);
    assert(i_wakeupPin == ((mask & 7) ? expected : 8));
  }
  testSleepPreparation();
  testBatteryChargeReleaseScope();
  testStandbyAndMenu();
  testLateUsbCancellation();
}
'''


def main():
    power = (ROOT / "include/power.h").read_text(encoding="utf-8")
    signatures = [
        "bool quiesceFuelGaugeForShutdown()",
        "bool usbPowerKeepsAwake()", "void cancelScaleShutdown()", "bool cancelUsbPoweredShutdown()",
        "bool prepareScaleShutdown()",
        "bool configureWakePinForDeepSleep(gpio_num_t pin)",
        "bool configureWakePinsForDeepSleep()", "void releaseWakePinsFromRtcMode()",
        "uint64_t deepSleepWakeMask()", "void print_wakeup_reason()",
        "void stopScalePeripheralsForSleep()",
        "void esp32_sleep(bool resumeWowSession = false)", "void shut_down_now()",
        "void shut_down_low_battery(float voltage)", "void shut_down_now_nobeep()",
        "void shut_down_now_accidentTouch()",
    ]
    functions = "\n".join(f"{signature} {{ {block_after(power, signature)} }}" for signature in signatures)
    source = HARNESS.replace("@FUNCTIONS@", functions).replace(
        "@PIN_MASK@", re.search(r"^#define PIN_BITMASK .*", power, re.MULTILINE)[0]
    )
    hds = (ROOT / "src/hds.ino").read_text(encoding="utf-8")
    source = source.replace("@CHARGING_UI@", block_after(
        (ROOT / "include/parameter.h").read_text(encoding="utf-8"), "inline bool chargingUiActive()"))
    standby = ["bool anyScaleButtonPressed()", "bool buttonChecksSuppressedUntilRelease()",
               "void enterUsbStandby()", "void wakeFromChargingUi(uint8_t buttonPin)", "bool handleMenuChord()"]
    source = source.replace("@STANDBY_FUNCTIONS@", "\n".join(
        f"{signature} {{ {block_after(hds, signature + ' {')} }}" for signature in standby))
    loop = block_after(hds, "void loop() {")
    assert loop.index("serviceFuelGauge();") < loop.index("if (b_powerOff)")
    charging = block_after(loop, "else if (GPIO_power_on_with == BATTERY_CHARGING")
    assert "grinderRuntimeTick(f_displayedValue);" in charging
    compiler = os.environ.get("CXX") or shutil.which("g++") or shutil.which("clang++")
    assert compiler, "A C++ compiler is required"
    with tempfile.TemporaryDirectory(prefix="usb-awake-") as directory:
        cpp = Path(directory) / "runtime.cpp"
        binary = Path(directory) / ("runtime.exe" if os.name == "nt" else "runtime")
        cpp.write_text(source, encoding="utf-8")
        for flags in ([], ["-DTEST_USB_DETECT"], ["-DTEST_USB_DETECT", "-DTEST_ENERGY"],
                      ["-DTEST_USB_DETECT", "-DTEST_GRINDER"],
                      ["-DTEST_USB_DETECT", "-DTEST_GRINDER", "-DTEST_ENERGY"]):
            subprocess.run([compiler, "-std=c++17", "-Wall", "-Wextra", "-Werror", *flags,
                            str(cpp), "-o", str(binary)], check=True)
            subprocess.run([str(binary)], check=True)
    print("USB manual standby, charging/menu wake, automatic shutdown guards, and wake mask checks passed")


if __name__ == "__main__":
    main()
