from pathlib import Path
import shutil
import subprocess
import tempfile

from test_energy_stage0_contract import body, FIRMWARE, ROOT


def main():
    source = r'''
#include <cassert>
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <string>
#include "app_prompt_state.h"
#include "app_prompt_scroll.h"
#include "energy_policy.h"
#include "energy_runtime_policy.h"
#ifndef HDS_ENABLE_ENERGY_MENU
#define HDS_ENABLE_ENERGY_MENU 1
#endif
#define HDS_FEATURE_WIFI 1
#define USB_DET 4
constexpr int LOW = 0, HIGH = 1, BATTERY_CHARGING = 3;
constexpr int BUTTON_CIRCLE = 1, BUTTON_SQUARE = 2;
constexpr int WIFI_STA = 1, WL_CONNECTED = 3, U8G2_R0 = 0, U8G2_R2 = 2;
constexpr int LCDWidth = 128, LCDHeight = 64;
constexpr uint8_t u8g2_font_6x10_tr[] = {0};
constexpr float OVER_WEIGHT = 5000;
float f_batteryVoltage = 3.8, showEmptyBatteryBelowVoltage = 3.3;
float showFullBatteryAboveVoltage = 4.2, f_displayedValue = 0;
bool connected = false, b_ble_enabled = true, b_wifiEnabled = true;
bool b_shutdownFailBle = false, b_screenFlipped = false, b_debug = false;
bool b_about = false, b_timeOnTop = false, b_adc_recovery_active = false;
bool b_heartBeatIcon = false;
bool b_menu = false, b_calibration = false, b_softSleep = false;
bool b_ota = false, b_u8g2Sleep = false;
int GPIO_power_on_with = -1;
AppPromptState promptState;
AppPromptScrollState appPromptScrollState;
AppPromptState snapshotAppPrompt() { return promptState; }
struct { uint32_t batterySampleSequence = 1; } powerCadence;
int batteryPercent() { return 50; }
unsigned long now = 0, t_tareStatus = 0, t_shutdownFailBle = 0;
unsigned long t_oled_refresh = 0, i_oled_print_interval = 100;
int i_adc_recovery_count = 0;
constexpr int ADC_ERROR_RECOVERY_COUNT = 2;
constexpr unsigned long DEFAULT_SIGNAL_TIMEOUT_MS = 300;
struct { unsigned long lastWeightAt; bool hasDisplayWeight; } scaleSignal;
int recoveryFrames = 0, pressensorCells = 0;
const char *recoveryText = "";
bool checkScale = false;
int weightFrames = 0;
float shownWeight = 0;
bool saturated = false;
bool scaleRangeFaultActive() { return saturated; }
const char *getAdcRecoveryDisplayText();
enum { PRESSENSOR_SHOT_IDLE, PRESSENSOR_SHOT_RUNNING, PRESSENSOR_SHOT_DONE };
struct { float liveBar = 9, flowEma = 1, peakBar = 9; int state = PRESSENSOR_SHOT_RUNNING; } pressensorShot;
bool pressensorStreaming() { return true; }
uint32_t pressensorShotElapsedMs() { return 1000; }
const char *pressensorStatusText() { return "armed"; }
const unsigned char image_ble_enabled[] = {1};
EnergyPolicy energyPolicy;
struct { DisplayIdleMode displayMode = DisplayIdleMode::Active; OledFrameGate oledFrames; } energyRuntime;
struct { unsigned long elapsed() { return 0; } } stopWatch;
struct { int getMode() { return WIFI_STA; } int status() { return WL_CONNECTED; } } WiFi;
struct {
  bool icon = false;
  unsigned frames = 0;
  unsigned bitmapCalls = 0;
  bool frameOpen = false;
  int promptX = 0;
  unsigned widthReads = 0;
  std::string promptText;
  void firstPage() {
    assert(!frameOpen);
    frameOpen = true; icon = false; bitmapCalls = 0; promptText.clear(); frames++;
    checkScale = false;
    recoveryText = "";
  }
  bool nextPage() { frameOpen = false; return false; }
  void setDisplayRotation(int) {}
  void setFont(const uint8_t *) {}
  void setFontMode(int) {}
  void setDrawColor(int) {}
  int getStrWidth(const char *text) { widthReads++; return static_cast<int>(std::strlen(text)) * 6; }
  void drawStr(int x, int y, const char *text) {
    if (y == 20) {
      recoveryText = text;
      recoveryFrames++;
      return;
    }
    if (y == 44) {
      assert(!std::strcmp(text, "CHECK SCALE"));
      checkScale = true;
      return;
    }
    assert(y == LCDHeight - 16);
    promptX = x;
    promptText = text;
  }
  void drawXBM(int, int, int, int, const unsigned char *image) { bitmapCalls++; icon = image == image_ble_enabled; }
  void drawVLine(int, int, int) {}
  void drawFrame(int, int, int, int) {}
  void drawBox(int, int, int, int) {}
  void drawDisc(int, int, int) {}
  void drawCircle(int, int, int) {}
} u8g2;
unsigned long millis() { return now; }
int digitalRead(int) { return HIGH; }
bool bleHasLiveClient() { return connected; }
long map(long x, long inMin, long inMax, long outMin, long outMax) {
  return (x - inMin) * (outMax - outMin) / (inMax - inMin) + outMin;
}
#define FONT_S u8g2_font_6x10_tr
#define AC(s) ((LCDWidth - u8g2.getStrWidth(s)) / 2)
#define AM() (LCDHeight / 2)
void drawPressensorCell(int, int, const char *, const char *) { pressensorCells++; }
void drawPressensorSmall(int, int, const char *) {}
using WeighingFrame = float;
WeighingFrame prepareWeighingFrame(float weight, unsigned long, bool) { return weight; }
void drawWeight(WeighingFrame weight, int = -1) { ++weightFrames; shownWeight = weight; }
void drawTime(WeighingFrame) {}
void drawBattery(unsigned long) {}
void drawButton() {}
void drawHeartBeat() {}
void drawTare() {}
void drawShutdownFail() {}
void drawAbout() {}
void drawDebug() {}
'''
    for signature in (
        "uint32_t mixEnergyDisplaySignature(uint32_t signature, uint32_t value)",
        "uint32_t mixEnergyDisplayText(uint32_t signature, const char *text)",
        "uint32_t energyDisplaySignature(unsigned long now)",
        "bool appTextScreenAvailable()",
        "void drawBle(unsigned long now)",
        "const char* getAdcRecoveryDisplayText()",
        "void drawAdcRecovery(const char *line1)",
        "void updateOled()",
    ):
        source += signature + " {" + body(FIRMWARE, signature) + "}\n"
    for index, name in enumerate(("main.patch", "legacy-main.patch", "v3.1.15.patch",
                                  "v3.1.14-preview.3.patch")):
        patch = (ROOT / "plugins/pressensor/patches" / name).read_text(encoding="utf-8")
        added = "\n".join(line[1:] for line in patch.splitlines()
                          if line.startswith("+") and not line.startswith("+++"))
        source += f"void updatePressensorOled{index}() {{" + body(added, "void updatePressensorOled()") + "}\n"
    source += r'''
void testPromptRedraw(bool redraw) {
  const bool gatedRedraw = HDS_ENABLE_ENERGY_MENU && redraw;
  energyRuntime.oledFrames.invalidate();
  energyPolicy.settings.select(EnergyFeature::OledRedraw, redraw);
  b_ble_enabled = connected = true;
  b_wifiEnabled = false;
  promptState = {};
  appPromptScrollState = {};
  promptState.active = true;
  promptState.displayGeneration = 1;
  std::strcpy(promptState.text, "Gin");
  now = 100000;
  t_oled_refresh = now - i_oled_print_interval;
  updateOled();
  assert(u8g2.promptText == "Gin" && u8g2.promptX == 55);
  unsigned previousFrames = u8g2.frames;
  now += 19;
  updateOled();
  assert(u8g2.frames == previousFrames);
  now += 81;
  std::strcpy(promptState.text, "Rum");
  ++promptState.displayGeneration;
  updateOled();
  assert(u8g2.frames == previousFrames + 1 && u8g2.promptText == "Rum");
  std::strcpy(promptState.text, "Carpano Antica Sweet Vermouth: 31g");
  ++promptState.displayGeneration;
  now += 100;
  updateOled();
  assert(u8g2.promptX == 0 && u8g2.promptText == promptState.text);
  const unsigned long scrollStart = now;
  const unsigned scrollFrames = u8g2.frames;
  const unsigned widthReads = u8g2.widthReads;
  int previousX = 0;
  for (unsigned long elapsed = 1; elapsed <= 3462; ++elapsed) {
    now = scrollStart + elapsed;
    previousFrames = u8g2.frames;
    const unsigned long previousRefresh = t_oled_refresh;
    updateOled();
    const int expectedX = appPromptTextX(appPromptScrollState, 204, LCDWidth, now);
    assert(u8g2.promptX == expectedX);
    if (expectedX != previousX) {
      assert(u8g2.frames == previousFrames + 1);
      if (elapsed != 3462) assert(expectedX == previousX - 1);
    } else if (now - previousRefresh < i_oled_print_interval) {
      assert(u8g2.frames == previousFrames);
    }
    if (elapsed == 900) assert(u8g2.frames == scrollFrames + (gatedRedraw ? 0 : 9));
    assert(u8g2.widthReads == widthReads);
    previousX = expectedX;
  }
  b_menu = true;
  now += 100;
  updateOled();
  assert(u8g2.promptText.empty() && !appPromptScrollState.visible);
  b_menu = false;
  now += 100;
  updateOled();
  assert(u8g2.promptText == promptState.text && u8g2.promptX == 0);
  promptState.active = false;
  now += 100;
  updateOled();
  assert(u8g2.promptText.empty());
}

void testWeighingDeadline(bool redraw, bool moving, unsigned long period) {
  energyPolicy.settings.select(EnergyFeature::OledRedraw, redraw);
  energyPolicy.settings.select(EnergyFeature::LightSleep, true);
  energyRuntime.oledFrames.invalidate();
  b_ble_enabled = b_wifiEnabled = connected = false;
  f_displayedValue = 0;
  now = 10000;
  t_oled_refresh = now - i_oled_print_interval;
  updateOled();
  const unsigned frames = u8g2.frames;
  unsigned long nextData = now + period;
  unsigned long first = 0, passes = 0;
  while (now < 20000) {
    const unsigned long due = t_oled_refresh + i_oled_print_interval;
    now = energyRuntime.oledFrames.weighingFramePending ? std::min(nextData, due) : nextData;
    if (now > 20000) break;
    ++passes;
    assert(passes <= 210);
    if (now == nextData) {
      f_displayedValue = moving ? f_displayedValue + 0.5f : 12.3f;
      nextData += period;
    }
    updateOled();
    if (!first && u8g2.frames > frames) first = now - 10000;
  }
  assert(first == std::max(period, 100UL));
  if (moving && period == 95) assert(u8g2.frames - frames == 100);
  if (!moving) assert(passes <= 10000 / period + 1);
}

void testTransientAdc(bool redraw) {
  energyRuntime.oledFrames.invalidate();
  energyPolicy.settings.select(EnergyFeature::OledRedraw, redraw);
  connected = true;
  b_adc_recovery_active = false;
  i_adc_recovery_count = 0;
  now = ~0UL - 150;
  scaleSignal = {now, true};
  f_displayedValue = 99.9f;
  t_oled_refresh = now - 100;
  updateOled();
  assert(shownWeight == 99.9f);
  for (int rejected : {1, 4}) {
    saturated = b_adc_recovery_active = true;
    const float prior = shownWeight;
    const int heldFrom = weightFrames;
    for (int n = 1; n <= rejected; ++n) {
      now += 100;
      updateOled();
      assert(weightFrames > heldFrom && shownWeight == prior);
      assert(!std::strcmp(recoveryText, n < 3 ? "" : "ADC RANGE"));
      assert(checkScale == (n >= 3));
    }
    now += 100;
    saturated = b_adc_recovery_active = false;
    scaleSignal.lastWeightAt = now;
    scaleSignal.hasDisplayWeight = true;
    f_displayedValue += 1.0f;
    const int before = weightFrames;
    updateOled();
    assert(weightFrames == before + 1 && !checkScale && !*recoveryText);
    assert(shownWeight == f_displayedValue);
  }
  scaleSignal.hasDisplayWeight = false;
  saturated = b_adc_recovery_active = true;
  now += 100;
  updateOled();
  assert(checkScale && !std::strcmp(recoveryText, "ADC RANGE"));
  saturated = b_adc_recovery_active = false;
  f_displayedValue = 0;
}

int main() {
  for (bool redraw : {false, true}) testTransientAdc(redraw);
  for (auto render : {updatePressensorOled0, updatePressensorOled1,
                      updatePressensorOled2, updatePressensorOled3}) {
    for (bool redraw : {false, true}) {
      energyPolicy.settings.select(EnergyFeature::OledRedraw, redraw);
      energyRuntime.oledFrames.invalidate();
      b_adc_recovery_active = false;
      now += 1000;
      const int cells = pressensorCells;
      render();
      assert(pressensorCells > cells);
      for (int count : {1, 2}) {
        b_adc_recovery_active = true;
        i_adc_recovery_count = count;
        now += 100;
        const auto frames = u8g2.frames;
        const int cellsBefore = pressensorCells, recoveryBefore = recoveryFrames;
        render();
        assert(u8g2.frames == frames + 1 && recoveryFrames == recoveryBefore + 1);
        assert(checkScale);
        assert(pressensorCells == cellsBefore && !u8g2.frameOpen);
        assert(std::strcmp(recoveryText, count == 1 ? "ADC RECOVER" : "ADC ERROR") == 0);
        saturated = true;
        now += 100;
        render();
        assert(recoveryFrames == recoveryBefore + 2 && !std::strcmp(recoveryText, "ADC RANGE"));
        saturated = false;
      }
      b_adc_recovery_active = false;
      now += 100;
      const int cellsBefore = pressensorCells;
      render();
      assert(pressensorCells > cellsBefore);
    }
  }
  for (bool redraw : {false, true}) {
    for (unsigned cadence : {100, 200}) {
      for (unsigned phase = 0; phase < 2000; phase += 137) {
        energyRuntime.oledFrames.invalidate();
        energyPolicy.settings.select(EnergyFeature::OledRedraw, redraw);
        b_ble_enabled = true;
        connected = true;
        now = 10000 + phase;
        t_oled_refresh = now - cadence;
        updateOled();
        assert(u8g2.icon);
        const unsigned previousFrames = u8g2.frames;
        connected = false;
        now += cadence;
        updateOled();
        assert(u8g2.frames == previousFrames + 1);
        for (unsigned elapsed = 0; elapsed < 6000; elapsed += cadence) {
          assert(u8g2.icon == bool((now / 1000) & 1));
          now += cadence;
          updateOled();
        }
        connected = true;
        now += cadence;
        updateOled();
        assert(u8g2.icon);
        b_ble_enabled = false;
        now += cadence;
        updateOled();
        assert(!u8g2.icon && u8g2.bitmapCalls == 0);
      }
    }
  }
  for (bool redraw : {false, true}) testPromptRedraw(redraw);
#if HDS_ENABLE_ENERGY_MENU
  for (bool redraw : {false, true}) {
    for (bool moving : {false, true}) {
      for (unsigned long period : {95UL, 100UL, 105UL}) testWeighingDeadline(redraw, moving, period);
    }
  }
#endif
}
'''
    compiler = shutil.which("g++")
    assert compiler, "g++ is required"
    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory)
        cpp, binary = path / "redraw.cpp", path / "redraw.exe"
        cpp.write_text(source, encoding="utf-8")
        for energy_menu in (0, 1):
            subprocess.run([
                compiler, "-std=c++17", "-include", "initializer_list",
                f"-DHDS_ENABLE_ENERGY_MENU={energy_menu}",
                "-I" + str(ROOT / "include"), str(cpp), "-o", str(binary),
            ], check=True)
            subprocess.run([str(binary)], check=True)
    print("BLE, App Text scrolling, and all Pressensor ADC recovery render paths passed")


if __name__ == "__main__":
    main()
