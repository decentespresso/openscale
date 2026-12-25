import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

from firmware_host import section


ROOT = Path(__file__).resolve().parents[1]

HARNESS = r"""
#include <algorithm>
#include <cassert>
#include <cmath>
#include <cstdint>
#include <climits>
#include <cstdio>
#include <string>
#include <vector>
#include "calibration_validation.h"
using std::max;
using std::isfinite;
#define ADS1232ADC
#define RTC_DATA_ATTR
#define USB_DET 8
constexpr int LOW = 0, HIGH = 1, INPUT = 0, OUTPUT = 1, ESP_OK = 0;
constexpr int BUTTON_CIRCLE = 1, BUTTON_SQUARE = 2, BATTERY_CHARGING = 10;
constexpr int SCALE_DOUT = 11, SCALE_SCLK = 12, SCALE_PDWN = 13, SCALE_A0 = -1, PWR_CTRL = 3;
constexpr unsigned long DEFAULT_SIGNAL_TIMEOUT_MS = 300;
constexpr int ESP_SLEEP_WAKEUP_TIMER = 1, ESP_SLEEP_WAKEUP_EXT1 = 2, ESP_EXT1_WAKEUP_ANY_LOW = 0;
constexpr uint64_t PIN_BITMASK = (1ULL << 1) | (1ULL << 2) | (1ULL << 10);
uint64_t deepSleepWakeMask() { return PIN_BITMASK | (1ULL << USB_DET); }
constexpr float lowBatteryThreshold = 3.2f;
using gpio_num_t = int;
int i_wow_interval = 1, i_lowBatteryCount = 0, GPIO_power_on_with = -1;
float f_calibration_value = 10, f_batteryVoltage = 4;
unsigned long nowMs = 0, cpuMhz = 240, readyAt = 500, pressAt = ULONG_MAX;
unsigned long pressDuration = 500;
int pressPin = BUTTON_CIRCLE, wakeCause = ESP_SLEEP_WAKEUP_TIMER;
int liveAdcs = 0, endedAdcs = 0, begunAdcs = 0;
bool badSample = false, sampleAvailable = true, ext1 = false, pressOnRearm = false, stuckLow = false;
bool rtcInputsReady = false, failExt1 = false, failTimer = false;
int failRtcAt = 0, rtcSetupCalls = 0;
uint64_t timerUs = 0;
bool holds[64] = {};
int levels[64] = {};
int32_t sampleRaw = 1000;
std::vector<int32_t> sampleSequence;
unsigned int samplesRead = 0;
unsigned int invalidSampleAt = 0;
int32_t lastSampleRaw = 1000;
struct DebugInfo {
  int validSamples = 1;
  int32_t smoothedValue = 1000;
  int32_t rawValue = 1000;
  bool dataOutOfRange = false;
  bool signalTimeout = false;
  int samplesInUse = 64;
  unsigned long lastConversionTimestamp = 0;
};
struct Scale { DebugInfo info; DebugInfo getDebugInfo() { return info; } } scale;
void stopScalePeripheralsForSleep() {}
unsigned long millis() { return nowMs; }
void delay(unsigned long ms) { nowMs += ms; }
unsigned long getCpuFrequencyMhz() { return cpuMhz; }
bool setCpuFrequencyMhz(unsigned long mhz) {
#ifdef CONFIG_PM_ENABLE
  assert(false && "WoW must not change the clock outside ESP-IDF PM");
#endif
  cpuMhz = mhz;
  return true;
}
int esp_sleep_get_wakeup_cause() { return wakeCause; }
int rtc_gpio_get_level(int pin) {
  if (!rtcInputsReady) return LOW;
  return pin == pressPin && nowMs >= pressAt && nowMs - pressAt < pressDuration ? LOW : HIGH;
}
int digitalRead(int pin) { assert(pin == SCALE_DOUT); return stuckLow || (sampleAvailable && nowMs >= readyAt) ? LOW : HIGH; }
using ADS1232DebugInfo = DebugInfo;
#include "scale_sample.h"
void pinMode(int, int) {}
void digitalWrite(int pin, int value) { levels[pin] = value; }
void gpio_hold_en(int pin) { holds[pin] = true; }
void gpio_hold_dis(int pin) { holds[pin] = false; }
void gpio_deep_sleep_hold_en() {}
void gpio_deep_sleep_hold_dis() {}
bool configureWakePinsForDeepSleep() {
  rtcInputsReady = ++rtcSetupCalls != failRtcAt;
  return rtcInputsReady;
}
int esp_sleep_enable_ext1_wakeup_io(uint64_t mask, int) {
  assert(mask == deepSleepWakeMask());
  if (failExt1) return -1;
  ext1 = true;
  if (pressOnRearm) pressAt = nowMs;
  return ESP_OK;
}
int esp_sleep_disable_ext1_wakeup_io(uint64_t mask) {
  assert(mask == deepSleepWakeMask() && ext1);
  ext1 = false;
  return ESP_OK;
}
int esp_sleep_enable_timer_wakeup(uint64_t us) {
  if (failTimer) return -1;
  timerUs = us;
  return ESP_OK;
}
void esp_sleep_disable_wakeup_source(int cause) { assert(cause == ESP_SLEEP_WAKEUP_TIMER); timerUs = 0; }
struct Sleep {};
void esp_deep_sleep_start() { throw Sleep{}; }
struct ADS1232_ADC {
  bool poweredDown = false;
  ADS1232_ADC(int, int, int, int) { liveAdcs++; }
  void begin() { begunAdcs++; }
  bool update() {
    lastSampleRaw = samplesRead < sampleSequence.size() ? sampleSequence[samplesRead] : sampleRaw;
    samplesRead++;
    readyAt = nowMs + 100;
    return true;
  }
  DebugInfo getDebugInfo() {
    return {1, 1000, lastSampleRaw, badSample || samplesRead == invalidSampleAt, false, 64, nowMs};
  }
  void powerDown() { poweredDown = true; }
  void end() { assert(poweredDown); liveAdcs--; endedAdcs++; }
};
"""

CHECKS = r"""
char menuWakeOnWeightLabel[24];
std::string actionMessage, actionMessage2;
int t_actionMessageDelay = 0, menuNotifications = 0, settingsWrites = 0;
int storedInterval = -1;
const int KEY_WOW_INTERVAL = 1;
int storageGetInt(int, int) { return storedInterval; }
void loadInterval() {
LOAD_INTERVAL
}
bool storageWorks = true;
bool storagePutInt(int, int value) {
  settingsWrites++;
  if (storageWorks) storedInterval = value;
  return storageWorks;
}
void menuActionMessageChanged() { menuNotifications++; }
MENU_FUNCTIONS

void resetBoot() {
  nowMs = 0; cpuMhz = 240; timerUs = 0; ext1 = false;
  rtcInputsReady = false;
  failRtcAt = rtcSetupCalls = 0;
  failExt1 = failTimer = false;
  GPIO_power_on_with = -1; wowButtonWake = false; wowTimerArmedThisBoot = false;
  liveAdcs = 0; endedAdcs = 0; begunAdcs = 0;
  pressAt = ULONG_MAX; pressOnRearm = false; pressPin = BUTTON_CIRCLE;
  readyAt = 500; sampleAvailable = true; badSample = false; sampleRaw = 1000;
  samplesRead = 0; invalidSampleAt = 0; sampleSequence.clear(); stuckLow = false;
  wowWakeDiagnostics = {};
  wakeCause = ESP_SLEEP_WAKEUP_TIMER;
  for (int pin = 0; pin < 64; pin++) { holds[pin] = true; levels[pin] = LOW; }
}
bool tick() {
  try { wowMicroWakeOrContinue(); }
  catch (const Sleep &) {
    assert(liveAdcs == 0 && begunAdcs == endedAdcs && ext1);
    for (int pin : {SCALE_SCLK, SCALE_PDWN, SCALE_DOUT, PWR_CTRL}) assert(holds[pin]);
    assert(levels[PWR_CTRL] == LOW);
    return false;
  }
  assert(liveAdcs == 0 && begunAdcs == endedAdcs && cpuMhz == 240);
  return true;
}
void arm() { wowCaptureBaselineForSleep(); assert(wowRtc.armed); }
void checkRejectedButtonWake() {
  for (int interval = 1; interval <= 3; interval++) {
    resetBoot();
    i_wow_interval = interval;
    arm();
    const WowRtcState saved = wowRtc;
    resetBoot();
    wakeCause = ESP_SLEEP_WAKEUP_EXT1;
    f_calibration_value = CALIBRATION_VALUE_DEFAULT;
    f_batteryVoltage = 0;
    scale.info.validSamples = 0;
    prepareSleep(true);
    assert(wowRtc.armed && timerUs == saved.intervalUs);
    assert(wowRtc.magic == saved.magic && wowRtc.baselineRaw == saved.baselineRaw);
    assert(wowRtc.thresholdRaw == saved.thresholdRaw && begunAdcs == 0);
    resetBoot();
    sampleRaw = saved.baselineRaw + saved.thresholdRaw + 1;
    assert(tick() && !wowRtc.armed);
    f_calibration_value = 10;
    f_batteryVoltage = 4;
    scale.info = {};
  }
  i_wow_interval = 1;
  for (int invalid = 0; invalid < 5; invalid++) {
    resetBoot(); arm(); resetBoot();
    if (invalid == 0) i_wow_interval = 0;
    if (invalid == 1) i_wow_interval = 4;
    if (invalid == 2) wowRtc.magic = 0;
    if (invalid == 3) wowRtc.intervalUs = wowIntervalUs[2];
    if (invalid == 4) wowRtc.armed = 0;
    prepareSleep(true);
    assert(!wowRtc.armed && timerUs == 0);
    i_wow_interval = 1;
  }
  resetBoot(); arm(); resetBoot();
  f_calibration_value = CALIBRATION_VALUE_DEFAULT;
  prepareSleep(false);
  assert(!wowRtc.armed && timerUs == 0);
  f_calibration_value = 10;
}
int main() {
  static_assert(sizeof(WowRtcState) == 20);
  checkRejectedButtonWake();
  for (int fault = 0; fault < 5; ++fault) {
    resetBoot(); arm();
    if (fault == 0) wowRtc.intervalUs = 0;
    if (fault == 1) wowRtc.intervalUs = 1;
    if (fault == 2) wowRtc.armed = 2;
    if (fault == 3) wowRtc.thresholdRaw = -1;
    if (fault == 4) wowRtc.thresholdRaw = INT32_MAX;
    assert(tick() && !wowRtc.armed && !timerUs && !begunAdcs);
  }
  resetBoot(); arm(); failRtcAt = 1;
  assert(tick() && !wowRtc.armed && !begunAdcs && GPIO_power_on_with == -1);
  resetBoot(); arm(); failRtcAt = 2;
  assert(tick() && !wowRtc.armed && !timerUs && !ext1);
  resetBoot(); arm(); failExt1 = true;
  assert(tick() && !wowRtc.armed && !timerUs && !ext1);
  resetBoot(); arm(); failTimer = true;
  wowArmSleepTimer();
  assert(!wowRtc.armed && !wowTimerArmedThisBoot && !timerUs);
  resetBoot(); arm(); failTimer = true;
  assert(!tick() && !wowRtc.armed && !timerUs && ext1);
  for (bool outOfRange : {false, true}) {
    for (bool timeout : {false, true}) {
      resetBoot(); arm();
      scale.info.dataOutOfRange = outOfRange;
      scale.info.signalTimeout = timeout;
      wowCaptureBaselineForSleep();
      assert(bool(wowRtc.armed) == (!outOfRange && !timeout));
      scale.info = {};
      arm();
    }
  }
  for (bool missing : {false, true}) {
    for (int pin : {BUTTON_CIRCLE, BUTTON_SQUARE, BATTERY_CHARGING, USB_DET}) {
      for (unsigned long start = 0; start <= (missing ? 998UL : 700UL); start += 2) {
        resetBoot(); arm(); pressAt = start; pressPin = pin; sampleAvailable = !missing;
        assert(tick());
        assert(GPIO_power_on_with == (pin == USB_DET ? BATTERY_CHARGING : pin) && !wowRtc.armed);
        assert(wowButtonWake == (pin == BUTTON_CIRCLE || pin == BUTTON_SQUARE));
        assert(nowMs <= start + 2);
      }
    }
  }
  resetBoot(); arm(); pressOnRearm = true;
  assert(tick() && wowButtonWake && !wowRtc.armed && !ext1);
  resetBoot(); arm(); pressOnRearm = true; badSample = true;
  assert(tick() && wowButtonWake && timerUs == 0);
  resetBoot(); arm(); sampleRaw = 0; stuckLow = true;
  assert(!tick() && wowRtc.armed && timerUs == 2000000 && samplesRead == 2);
  resetBoot(); arm(); sampleRaw = 0;
  assert(tick() && !wowRtc.armed && samplesRead == 3);
  for (int32_t raw : {499, 1501, INT32_MIN, INT32_MAX}) {
    resetBoot(); arm(); sampleRaw = raw;
    assert(tick() && !wowRtc.armed && GPIO_power_on_with == -1);
  }
  for (int32_t raw : {500, 1000, 1500}) {
    resetBoot(); arm(); sampleRaw = raw;
    assert(!tick() && wowRtc.armed && timerUs == 2000000);
  }
  for (const auto &sequence : std::vector<std::vector<int32_t>>{
      {100000, 1000, 1000}, {1000, 100000, 1000}, {1000, 1000, 100000},
      {1000, 2000, 0}, {1000, 0, 2000}}) {
    resetBoot(); arm(); sampleSequence = sequence;
    assert(!tick() && wowRtc.armed && samplesRead == 3);
    assert(wowWakeDiagnostics.samplesRead == 3);
    for (unsigned int index = 0; index < 3; index++) {
      assert(wowWakeDiagnostics.raw[index] == sequence[index]);
    }
    assert(wowRtc.baselineRaw == 1000);
  }
  for (const auto &sequence : std::vector<std::vector<int32_t>>{
      {100000, 1600, 1700}, {-100000, 400, 300}}) {
    resetBoot(); arm(); sampleSequence = sequence;
    assert(tick() && !wowRtc.armed && samplesRead == 3);
  }
  resetBoot(); arm(); readyAt = 950;
  assert(!tick() && wowRtc.armed && samplesRead == 1 && nowMs == 1000);
  for (unsigned int invalidAt : {2U, 3U}) {
    resetBoot(); arm(); sampleRaw = 2000; invalidSampleAt = invalidAt;
    assert(!tick() && wowRtc.armed && timerUs == 2000000);
  }
  resetBoot(); arm(); invalidSampleAt = 1;
  assert(!tick() && wowRtc.armed && timerUs == 2000000);
  for (float factor : {100.0f, -100.0f}) {
    f_calibration_value = factor;
    for (int32_t change : {-5000, -4999, -1000, 0, 1000, 4999, 5000}) {
      resetBoot(); arm(); sampleRaw = 1000 + change;
      assert(wowRtc.thresholdRaw == 5000);
      assert(!tick() && wowRtc.armed);
    }
    for (int32_t change : {-5001, 5001}) {
      resetBoot(); arm(); sampleRaw = 1000 + change;
      assert(tick() && !wowRtc.armed);
    }
  }
  f_calibration_value = 10;
  for (bool missing : {false, true}) {
    resetBoot(); arm();
    for (int failure = 1; failure <= 1000; failure++) {
      resetBoot(); sampleAvailable = !missing; badSample = !missing;
      assert(!tick());
      assert(wowRtc.armed && timerUs == 2000000);
      assert(wowRtc.baselineRaw == 1000);
    }
    resetBoot(); sampleRaw = 1501;
    assert(tick() && !wowRtc.armed);
  }
  for (int interval = 1; interval <= 3; interval++) {
    resetBoot(); i_wow_interval = interval; arm();
    for (int count = 1; count <= 70000; count++) {
      resetBoot(); assert(!tick());
      assert(wowRtc.armed);
      assert(timerUs == wowIntervalUs[interval]);
    }
    resetBoot(); sampleRaw = 1501;
    assert(tick() && !wowRtc.armed);
  }
  for (int interval : {-1, 0, 4, 100}) {
    resetBoot(); i_wow_interval = interval; wowCaptureBaselineForSleep();
    wowArmSleepTimer(); assert(!wowRtc.armed && timerUs == 0 && tick());
  }
  i_wow_interval = 1;
  resetBoot(); arm(); wowArmSleepTimer(); assert(timerUs == 2000000);
  i_wow_interval = 0; wowCaptureBaselineForSleep(); wowArmSleepTimer();
  assert(!wowRtc.armed && timerUs == 0);
  i_wow_interval = 1;
  for (float calibration : {CALIBRATION_VALUE_DEFAULT, 0.0f, 0.1f, NAN, INFINITY, 1e30f}) {
    f_calibration_value = calibration; wowCaptureBaselineForSleep(); assert(!wowRtc.armed);
  }
  f_calibration_value = -10;
  resetBoot(); arm(); assert(wowRtc.thresholdRaw == 500);
  f_batteryVoltage = 3.1f; wowCaptureBaselineForSleep(); assert(!wowRtc.armed);
  f_batteryVoltage = 4; i_lowBatteryCount = 1;
  wowCaptureBaselineForSleep(); assert(!wowRtc.armed);
  i_lowBatteryCount = 0;
  resetBoot(); arm(); wakeCause = ESP_SLEEP_WAKEUP_EXT1;
  assert(tick() && begunAdcs == 0 && !wowButtonWake);
  resetBoot(); arm(); wowRtc.magic = 0;
  assert(tick() && begunAdcs == 0);
  for (float calibration : {CALIBRATION_VALUE_DEFAULT, 0.0f, NAN, INFINITY, 1e30f}) {
    f_calibration_value = calibration;
    i_wow_interval = 0;
    settingsWrites = 0;
    const int before = menuNotifications;
    cycleWakeOnWeight();
    assert(i_wow_interval == 0 && settingsWrites == 0);
    assert(actionMessage2 == "Please calibrate" && menuNotifications == before + 1);
    assert(t_actionMessageDelay == 2000);
    for (int interval : {1, 2, 3}) {
      i_wow_interval = interval;
      cycleWakeOnWeight();
      assert(i_wow_interval == 0 && storedInterval == 0 && actionMessage2 == "Off");
    }
  }
  f_calibration_value = 10;
  for (int interval : {INT_MIN, -2, -1, 0, 1, 2, 3, 4, INT_MAX}) {
    storedInterval = interval;
    loadInterval();
    assert(i_wow_interval == (interval >= 0 && interval < 4 ? interval : 0));
    cycleWakeOnWeight();
    assert(storedInterval == (interval >= 0 && interval < 4 ? (interval + 1) % 4 : 1));
  }
  i_wow_interval = 0;
  for (int expected : {1, 2, 3, 0}) {
    cycleWakeOnWeight();
    assert(i_wow_interval == expected && storedInterval == expected);
  }
  storageWorks = false;
  cycleWakeOnWeight();
  assert(i_wow_interval == 0 && actionMessage == "Save Failed");
  std::puts("WoW runtime checks passed: button sweep, charging, cleanup, failures, recovery, unlimited standby, gates");
}
"""


def main():
    compiler = os.environ.get("CXX") or shutil.which("g++") or shutil.which("clang++")
    if not compiler:
        raise SystemExit("A C++ compiler is required (g++, clang++, or CXX).")
    parameter = (ROOT / "include/parameter.h").read_text(encoding="utf-8")
    state = parameter[parameter.index("struct WowRtcState {"):]
    state = state[:state.index("#endif")]
    wow = (ROOT / "include/wake_on_weight.h").read_text(encoding="utf-8")
    power = (ROOT / "include/power.h").read_text(encoding="utf-8")
    sleep = power[power.index("void esp32_sleep("):power.index("void shut_down_now()")]
    timer = "wowArmSleepTimer();"
    preparation = sleep[sleep.rindex("if (resumeWowSession)", 0, sleep.index("wowResumeSleepSession();")):
                        sleep.index(timer) + len(timer)]
    prepare_sleep = "void prepareSleep(bool resumeWowSession) {\n(void)resumeWowSession;\n" + preparation + "}\n"
    menu = (ROOT / "include/menu.h").read_text(encoding="utf-8")
    menuFunctions = menu[menu.index("void updateWakeOnWeightLabel() {"):]
    menuFunctions = menuFunctions[:menuFunctions.index("#endif")]
    source = HARNESS + state + re.sub(r"^#include[^\n]*", "", wow, flags=re.MULTILINE) + prepare_sleep + CHECKS.replace("MENU_FUNCTIONS", menuFunctions)
    source = source.replace("LOAD_INTERVAL", section("src/hds.ino", "i_wow_interval = storageGetInt",
                                                       "if (!bootRollbackReason) Serial.println"))
    with tempfile.TemporaryDirectory(prefix="wow-test-") as directory:
        cpp = Path(directory) / "wow.cpp"
        binary = Path(directory) / "wow-test.exe"
        cpp.write_text(source, encoding="utf-8")
        for flags in ([], ["-DCONFIG_PM_ENABLE=1"]):
            subprocess.run([compiler, "-std=c++17", "-Wall", "-Wextra", "-Werror", *flags, "-I", str(ROOT / "include"), str(cpp), "-o", str(binary)], check=True)
            subprocess.run([str(binary)], check=True)


if __name__ == "__main__":
    main()
