from pathlib import Path
import re
import shutil
import subprocess
import tempfile

from test_energy_stage0_contract import body, FIRMWARE, ROOT


def main():
    local_timer = body(FIRMWARE, "void scaleTimer()")
    assert "hdsDrsBrewStartBusy() || stopWatch.isRunning()" in local_timer
    assert "hdsDrsRequestBrewStart()" in local_timer
    assert "usbCallbacks.toggleTimer = scaleTimerLegacy;" in FIRMWARE
    assert "drsSquareAction(true)" in body(FIRMWARE, "void buttonSquare_LongPressed()")
    source = r'''
#include <algorithm>
#include <cassert>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <string>
#include <vector>
#include "app_prompt_state.h"
#include "app_prompt_scroll.h"
#include "energy_policy.h"
#include "energy_runtime_policy.h"
#include "hds_drs_guide_transfer_types.h"
#include "hds_drs_controls.h"
DrsControls drsUi{};
constexpr int BUTTON_CIRCLE = 4, BUTTON_SQUARE = 5;
void drsDrawConfirmation() {}

#define HDS_ENABLE_HDS_DRS 1
#define HDS_ENABLE_ENERGY_MENU 1
#define HDS_FEATURE_WIFI 1
constexpr int LCDWidth = 128, LCDHeight = 64, OVER_WEIGHT = 1500;
constexpr int FONT_S = 0, FONT_L = 1, FONT_EXTRACTION = 2, u8g2_font_6x10_tr = 3;
constexpr int u8g2_font_open_iconic_www_1x_t = 4;
constexpr int WIFI_STA = 1, WIFI_AP = 2, WL_CONNECTED = 3;
constexpr int U8G2_R0 = 0, U8G2_R2 = 2, BATTERY_CHARGING = 3, LOW = 0;
constexpr unsigned char image_battery_0[1] = {}, image_battery_1[1] = {}, image_battery_2[1] = {};
constexpr unsigned char image_battery_3[1] = {}, image_battery_4[1] = {};
constexpr unsigned char image_battery_charging[1] = {}, image_ble_enabled[1] = {};
unsigned long now = 5000, t_oled_refresh = 0, i_oled_print_interval = 100;
unsigned long t_shutdownFailBle = 0, t_menuExitTime = 0;
unsigned long t_extraction_first_drop = 0, drsEspressoCupTaredAt = 0;
unsigned long t_tareStatus = 0, drsRecipeStartAt = 0;
bool b_extraction = false, b_debug = false, b_about = false, b_adc_recovery_active = false;
constexpr unsigned long DEFAULT_SIGNAL_TIMEOUT_MS = 300;
struct { unsigned long lastWeightAt; bool hasDisplayWeight; } scaleSignal;
int i_adc_recovery_count = 0;
bool b_menu = false, b_calibration = false, b_ota = false, b_softSleep = false, b_bootTare = false;
bool b_shutdownFailBle = false, b_ble_enabled = false, b_timeOnTop = false;
bool drsEspressoAwaitingDrop = false;
bool b_u8g2Sleep = false;
int GPIO_power_on_with = 0;
bool b_wifiEnabled = false, batteryCharging = false;
struct {
  int mode = WIFI_STA;
  int getMode() const { return mode; }
  int status() const { return WL_CONNECTED; }
} WiFi;
bool b_screenFlipped = false;
int drsBrewMode = 0, i_decimal_precision = 1;
constexpr unsigned long HDS_DRS_FLOW_GAP_MS = 350;
bool b_ready_to_brew = false;
char menuDrsBrewLabel[24] = "Brew: Free";
std::string actionMessage, actionMessage2;
unsigned long t_actionMessageDelay = 0;
DrsGuideRecipe drsGuideCustomRecipe{};
const DrsGuideRecipe *drsGuideActiveRecipe = nullptr;
uint8_t drsGuideBrewChoice = 0;
DrsGuideGhost drsGuideGhost{};
DrsGuideRun drsGuideRun{};
float f_displayedValue = 12.0f, drsExtractionWeight = 0.0f, f_weight_dose = 18.0f, f_flow_rate = 0.0f;
void hdsDrsClearProfile() {}
struct { bool hasDrink = false; float targetWeight = 0; } drsBrewCapture;
float hdsDrsDefaultDose() { return f_weight_dose; }
struct {
  bool running = false;
  unsigned long seconds = 0;
  bool isRunning() { return running; }
  unsigned long elapsed() { return seconds; }
} stopWatch;
struct { unsigned batterySampleSequence = 0; } powerCadence;
EnergyPolicy energyPolicy;
struct { DisplayIdleMode displayMode = DisplayIdleMode::Active; OledFrameGate oledFrames; } energyRuntime;
AppPromptState promptState;
AppPromptScrollState appPromptScrollState;
AppPromptScrollState drsGuideCueScroll;
struct {
  struct Bounds { int x, y, width, height; };
  std::vector<std::string> text;
  std::vector<Bounds> textBounds;
  std::vector<Bounds> statusIcons;
  std::vector<Bounds> boxes;
  std::vector<int> baselines, fonts;
  Bounds badge{};
  Bounds tareMark{};
  unsigned frames = 0;
  bool open = false;
  int font = FONT_S;
  int badgeShape = 0;
  int lastTextEnd = 0, lastTextCenter = 0, wifiGlyph = 0;
  void firstPage() {
    assert(!open); open = true; text.clear(); textBounds.clear(); statusIcons.clear();
    boxes.clear(); baselines.clear(); fonts.clear();
    tareMark = {}; badgeShape = wifiGlyph = 0; ++frames;
  }
  bool nextPage() { assert(open); open = false; return false; }
  void setDisplayRotation(int) {}
  void setDrawColor(int) {}
  void setFontMode(int) {}
  void setClipWindow(int, int, int, int) {}
  void setMaxClipWindow() {}
  void setFont(int value) { font = value; }
  int getStrWidth(const char *s) { return (font == FONT_EXTRACTION ? 12 : 6) * std::strlen(s); }
  int getUTF8Width(const char *s) { return getStrWidth(s); }
  int getMaxCharHeight() { return font == FONT_EXTRACTION ? 21 : 10; }
  int getAscent() { return font == FONT_EXTRACTION ? 14 : 7; }
  void drawStr(int x, int y, const char *s) {
    assert(open);
    if (!b_shutdownFailBle && (y == 32 || y == 45 || y == 59)) {
      assert(x >= 4 && x + getStrWidth(s) <= LCDWidth - 4);
      if (!baselines.empty() && baselines.back() == y) assert(x >= lastTextEnd + 4);
    }
    const int center = y - (getAscent() + 1) / 2;
    if (std::strcmp(s, "NEAR") == 0 || std::strcmp(s, "GOAL") == 0) {
      assert(center == lastTextCenter && center == badge.y + badge.height / 2);
      assert(badge.x >= lastTextEnd + 4 && x > badge.x && x + getStrWidth(s) < badge.x + badge.width);
    }
    lastTextEnd = x + getStrWidth(s);
    lastTextCenter = center;
    text.emplace_back(s);
    textBounds.push_back({x, y - getAscent(), getStrWidth(s), getMaxCharHeight()});
    baselines.push_back(y);
    fonts.push_back(font);
  }
  void drawXBM(int x, int y, int width, int height, const unsigned char *) {
    assert(open); statusIcons.push_back({x, y, width, height});
  }
  void drawGlyph(int x, int baseline, int glyph) {
    assert(open && font == u8g2_font_open_iconic_www_1x_t);
    statusIcons.push_back({x, baseline - 8, 8, 8}); wifiGlyph = glyph;
  }
  void drawFrame(int x, int y, int width, int height) { badge = {x, y, width, height}; badgeShape = 1; }
  void drawBox(int x, int y, int width, int height) {
    boxes.push_back({x, y, width, height});
    if (x == 0 && width == LCDWidth) { text.clear(); textBounds.clear(); baselines.clear(); fonts.clear(); }
    else if (x == 30 && y == 62) tareMark = {x, y, width, height};
    else if (y == 1 && x + width <= 94) { badge = {x, y, width, height}; badgeShape = 2; }
  }
  size_t assertTextAt(const char *s, int baseline) const {
    for (size_t i = 0; i < text.size(); ++i) {
      if (text[i] == s && baselines[i] == baseline) return i;
    }
    std::fprintf(stderr, "Expected %s at y=%d. Drew:", s, baseline);
    for (size_t i = 0; i < text.size(); ++i) std::fprintf(stderr, " [%s at %d]", text[i].c_str(), baselines[i]);
    std::fprintf(stderr, "\n");
    assert(false);
    return 0;
  }
  void assertRecipeBar(float progress, const char *step) const {
    assertStatusIcons(7);
    std::vector<Bounds> bar;
    for (const auto &box : boxes) if (box.y >= 48 && box.y < 61) bar.push_back(box);
    if (step) {
      const auto i = assertTextAt(step, 61);
      assert(fonts[i] == u8g2_font_6x10_tr);
      assert(textBounds[i].x + textBounds[i].width <= LCDWidth);
      for (const auto &box : bar) assert(box.x + box.width + 3 <= textBounds[i].x);
    } else {
      assert(std::find(baselines.begin(), baselines.end(), 61) == baselines.end());
    }
    if (progress < 0 || progress >= 1) { assert(bar.empty()); return; }
    const auto track = std::find_if(bar.begin(), bar.end(), [](const auto &box) { return box.height == 1; });
    assert(track != bar.end() && track->width >= 80);
    assert(track->x >= 0 && track->y + track->height <= LCDHeight);
    const int expected = static_cast<int>(std::round(progress * track->width));
    const auto fill = std::find_if(bar.begin(), bar.end(), [&](const auto &box) {
      return box.x == track->x && box.height > 1;
    });
    assert((fill != bar.end()) == (expected != 0));
    if (expected) assert(std::abs(fill->width - expected) <= 1);
    assert(std::any_of(bar.begin(), bar.end(), [&](const auto &box) {
      return box.x == track->x + track->width - 1 && box.width == 1 && box.height > 1;
    }));
  }
  void assertStatusIcons(int centerY) const {
    assert(statusIcons.size() == 3);
    const auto &battery = statusIcons[0], &ble = statusIcons[1], &wifi = statusIcons[2];
    for (const auto &icon : statusIcons) {
      assert(icon.y >= 0 && icon.y + icon.height <= LCDHeight);
      assert(icon.y + icon.height / 2 == centerY);
    }
    assert(battery.x + battery.width <= LCDWidth && ble.x + ble.width <= battery.x);
    assert(wifi.x + wifi.width <= ble.x);
    if (badgeShape) assert(badge.x + badge.width <= wifi.x && badge.y + badge.height / 2 == centerY);
  }
  bool has(const char *s) { return std::find(text.begin(), text.end(), s) != text.end(); }
} u8g2;

unsigned long millis() { return now; }
int AC(const char *) { return 0; }
int AM() { return LCDHeight / 2; }
int digitalRead(int) { return batteryCharging ? LOW : 1; }
int batteryPercent() { return 100; }
bool bleHasLiveClient() { return b_ble_enabled; }
bool chargingUiActive() { return false; }
bool drsEnabled = true;
bool hdsDrsIsActive() { return drsEnabled; }
float hdsDrsBrewRatio() { return drsExtractionWeight / f_weight_dose; }
enum class DrsTargetState { None, Near, Reached };
DrsTargetState targetState = DrsTargetState::None;
DrsTargetState hdsDrsTargetState() { return targetState; }
AppPromptState snapshotAppPrompt() { return promptState; }
uint32_t energyDisplaySignature(unsigned long) {
  return static_cast<uint32_t>(f_displayedValue * 10) + (b_shutdownFailBle ? 1 : 0) +
         (b_adc_recovery_active ? 2 : 0);
}
using WeighingFrame = float;
WeighingFrame prepareWeighingFrame(float value, unsigned long, bool) { return value; }
void drawWeight(float value, int = -1) { u8g2.drawStr(0, 0, value > OVER_WEIGHT ? "Over Weight" : "Stock"); }
const char *getAdcRecoveryDisplayText() { return "ADC RANGE"; }
void drawAdcRecovery(const char *message) { u8g2.drawStr(0, 0, message); }
void drawTime(float) {}
void drawBattery(unsigned long) {}
void drawButton() {}
void drawBle(unsigned long) {}
void drawHeartBeat() {}
void drawTare();
void drawAbout() {}
void drawDebug() {}
void drawShutdownFail();
void menuActionMessageChanged() {}
void hdsDrsRefreshSnapshots() {}
bool hdsDrsGuideSelectBrew(uint8_t choice) {
  if (b_extraction) return false;
  drsGuideBrewChoice = choice;
  return true;
}
'''
    parameters = (ROOT / "include" / "parameter.h").read_text(encoding="utf-8")
    for enum in ("DrsRecipeStart", "DrsBrewStartPhase", "DrsGuideDisplayPhase", "DrsGuidePaceState"):
        source += re.search(rf"enum class {enum}[^{{]+\{{[^}}]+\}};", parameters)[0] + "\n"
    source += "DrsRecipeStart drsRecipeStart = DrsRecipeStart::Idle;\n"
    source += re.search(r"struct DrsGuideSnapshot \{[^}]+\};", parameters)[0] + "\n"
    source += re.search(r"struct DrsShotTiming \{[^}]+\};", parameters)[0] + "\nDrsShotTiming drsShotTiming{};\n"
    source += re.search(r"struct DrsBrewResult \{[^}]+\};", parameters)[0] + "\nDrsBrewResult drsBrewResult{};\n"
    display = (ROOT / "include" / "display.h").read_text(encoding="utf-8")
    formatter = "static inline void formatFloatSafe(char* buffer, size_t len, float value, int precision)"
    source += formatter + " {" + body(display, formatter) + "}\n"
    drs = (ROOT / "include" / "hds_drs.h").read_text(encoding="utf-8") + "\n" + (
        ROOT / "include" / "hds_drs_brew_start.h").read_text(encoding="utf-8")
    source += re.search(r"constexpr unsigned long HDS_DRS_RECIPE_TARE_TIMEOUT_MS = \d+;", drs)[0] + "\n"
    source += re.search(r"constexpr float HDS_DRS_POUR_STABLE_G = [^;]+;", drs)[0] + "\n"
    for signature in (
        "inline const DrsGuideRecipe *hdsDrsSelectedRecipe()",
        "inline bool hdsDrsRecipeStartPending()",
        "inline bool hdsDrsRecipeArming()",
        "inline DrsBrewStartPhase hdsDrsBrewStartStatus()",
        "inline bool hdsDrsRecipeTareReady()",
        "inline DrsGuideSnapshot hdsDrsGuideStatus(unsigned long now)",
        "inline void hdsDrsFailRecipeStart()",
        "inline void hdsDrsCheckRecipeStart(unsigned long now)",
    ):
        source += signature + " {" + body(drs, signature) + "}\n"
    guide = (ROOT / "include" / "hds_drs_guide_transfer.h").read_text(encoding="utf-8")
    source += re.search(r"^constexpr DrsGuideRecipe drsGuidePresets\[.*?^\};", guide, re.M | re.S)[0] + "\n"
    recipe_for_choice = "inline const DrsGuideRecipe *hdsDrsGuideRecipeForChoice(uint8_t choice)"
    source += recipe_for_choice + " {" + body(guide, recipe_for_choice) + "}\n"
    menu = (ROOT / "include" / "menu.h").read_text(encoding="utf-8")
    assert "menuDrsEspressoStart" not in menu
    controls = (ROOT / "include" / "hds_drs_standalone.h").read_text(encoding="utf-8")
    source += "inline bool drsStoppedEarly() {" + body(controls, "inline bool drsStoppedEarly()") + "}\n"
    indicators = "void drawMenuButtonIndicators(int width)"
    source += indicators + " {" + body(menu, indicators) + "}\n"
    for signature in (
        "uint32_t mixEnergyDisplaySignature(uint32_t signature, uint32_t value)",
        "uint32_t mixEnergyDisplayText(uint32_t signature, const char *text)",
        "void drawDrsTimerText(char *text, size_t size)",
    ):
        source += signature + " {" + body(FIRMWARE, signature) + "}\n"
    source += '#include "hds_drs_recipe_oled.h"\n'
    source += "static void drawDrsOledPage(unsigned long now, const DrsRecipeOledFrame &recipe, int cueX);\n"
    for signature in (
        "bool appTextScreenAvailable()",
        "static const char *updateDrsCueScroll(bool visible, unsigned long now)",
        "static int drsCueX(unsigned long now)",
        "static bool formatDrsGuideLines(char (&action)[20], char (&detail)[20], unsigned long now)",
        "static bool drsOledShowsBrewResult()",
        "static uint32_t mixDrsOledValue(uint32_t signature, float value, int precision = i_decimal_precision)",
    ):
        source += signature + " {" + body(FIRMWARE, signature) + "}\n"
    signature = re.search(r"^static uint32_t drsOledSignature\([^;{}]+\)(?=\s+\{)", FIRMWARE, re.M)[0]
    source += signature + " {" + body(FIRMWARE, signature) + "}\n"
    for signature in (
        "void updateOled()",
        "bool externalPowerBatteryIconActive()",
        "void drawDrsBattery(unsigned long now, int top)",
        "void drawDrsBle(unsigned long now, int top)",
        "void drawDrsWifi(unsigned long now, int baseline)",
        "static void drawDrsStatusIcons(unsigned long now, int centerY)",
        "static void drawDrsHeader(unsigned long now, const char *label, int cueX = 0)",
        "static void drawDrsTarget()",
        "static void drawDrsDose(float dose, const char *right)",
        "void drawDrsPurePage(unsigned long now)",
        "static void drawDrsExtractionPage(unsigned long now)",
        "static void drawDrsBrewResult(unsigned long now)",
        "void drawTare()",
        "static void drawDrsOledPage(unsigned long now, const DrsRecipeOledFrame &recipe, int cueX)",
        "void drawShutdownFail()",
    ):
        source += signature + " {" + body(FIRMWARE, signature) + "}\n"
    source += r'''
void expectGuide(const char *action, const char *detail) {
  u8g2.firstPage();
  drawDrsExtractionPage(now);
  assert(!u8g2.nextPage());
  u8g2.assertTextAt(action, 11);
  u8g2.assertTextAt(detail, 59);
  assert(u8g2.text.size() == 4 && u8g2.fonts[1] == FONT_L);
  u8g2.assertStatusIcons(7);
}

void expectRecipe(const char *cue, const char *step, float progress, const char *weight = nullptr,
                  const char *detail = nullptr, const char *timer = nullptr) {
  u8g2.firstPage();
  const auto recipe = makeDrsRecipeOledFrame(now, nullptr);
  drawDrsOledPage(now, recipe, 0);
  assert(!u8g2.nextPage());
  if (cue) assert(u8g2.fonts[u8g2.assertTextAt(cue, 11)] == u8g2_font_6x10_tr);
  if (weight) u8g2.assertTextAt(weight, 32);
  if (timer) u8g2.assertTextAt(timer, 32);
  if (detail) assert(u8g2.fonts[u8g2.assertTextAt(detail, 45)] == u8g2_font_6x10_tr);
  u8g2.assertRecipeBar(progress, step);
}

void recipeAt(uint32_t startedAt, uint32_t elapsed) {
  now = startedAt + elapsed;
  stopWatch.seconds = elapsed / 1000;
  drsGuideTick(drsGuideRun, *drsGuideActiveRecipe, now);
}
void expectRecipeAt(uint32_t start, uint32_t elapsed, const char *cue, const char *step, float progress,
                    const char *weight = nullptr, const char *detail = nullptr, const char *timer = nullptr) {
  recipeAt(start, elapsed);
  expectRecipe(cue, step, progress, weight, detail, timer);
}
void checkTimedGuide() {
  const auto &recipe = *drsGuideActiveRecipe;
  const uint32_t startedAt = now;
  assert(drsGuideBegin(drsGuideRun, recipe, startedAt));
  stopWatch.running = true;
  struct StepFrame { uint32_t endMs; uint16_t targetDg; };
  constexpr StepFrame frames[] = {
    {10000, 500}, {45000, 0}, {60000, 1000}, {70000, 0}, {80000, 1500},
    {90000, 0}, {100000, 2000}, {110000, 0}, {120000, 2500},
  };
  assert(recipe.count == sizeof(frames) / sizeof(frames[0]));
  uint32_t startMs = 0;
  uint16_t previousTarget = 0;
  drsExtractionWeight = 0.0f;
  for (unsigned index = 0; index < recipe.count; ++index) {
    const auto &frame = frames[index];
    char step[10];
    std::snprintf(step, sizeof(step), "%u/11", index + 2);
    recipeAt(startedAt, startMs);
    const uint16_t target = frame.targetDg ? frame.targetDg : previousTarget;
    const auto guide = hdsDrsGuideStatus(now);
    assert(guide.step == index + 1 && guide.targetDg == target);
    expectRecipe(nullptr, step, frame.targetDg ? 0 : 1);
    if (target == 2500) {
      drsExtractionWeight = 212;
      expectRecipeAt(startedAt, 112000, "POUR 8s", "10/11", 12 / 50.0f, "212.0g", nullptr, "01:52");
    }
    if (frame.targetDg) {
      drsExtractionWeight = target / 10.0f;
      drsGuideSample(drsGuideRun, recipe, startedAt + frame.endMs - 1, target);
    }
    recipeAt(startedAt, frame.endMs - 1);
    if (!frame.targetDg) assert(hdsDrsGuideStatus(now).paceDg == -1);
    expectRecipe(nullptr, step, 1);
    previousTarget = target;
    startMs = frame.endMs;
  }
  expectRecipeAt(startedAt, 120000, "LET DRAIN", "11/11", -1, "250.0g");
  drsExtractionWeight = 249.8f;
  expectRecipeAt(startedAt, 179000, "LET DRAIN", "11/11", -1, "249.8g");

  stopWatch.running = false;
  stopWatch.seconds = 180;
  drsBrewResult = {250.0f, 16.7f, 1.67f, 5.0f, 180, true};
  now = startedAt + 180000;
  assert(hdsDrsGuideStatus(now).phase == DrsGuideDisplayPhase::Finished);
  updateOled();
  u8g2.assertTextAt("BREW COMPLETE", 11);
  u8g2.assertTextAt("250.0g", 32);
  u8g2.assertTextAt("Ratio 1:16.7", 45);
  u8g2.assertRecipeBar(-1, "[] Dose");

  const unsigned heldFrame = u8g2.frames;
  now += 100;
  drsRecipeStartAt = now;
  drsRecipeStart = DrsRecipeStart::Requested;
  updateOled();
  assert(u8g2.frames == heldFrame + 1 && !u8g2.has("250.0g") && drsBrewResult.valid);
  assert(u8g2.has("Taring...") && u8g2.has("[] Cancel"));
  drsRecipeStart = DrsRecipeStart::AwaitingTare;
  now += 5000;
  hdsDrsCheckRecipeStart(now);
  updateOled();
  assert(u8g2.frames == heldFrame + 2 && !u8g2.has("250.0g") && drsBrewResult.valid);
  assert(u8g2.has("Tare failed") && u8g2.has("[] Retry"));
  drsRecipeStart = DrsRecipeStart::Idle;
  now += 100;
  updateOled();
  assert(u8g2.frames == heldFrame + 3 && u8g2.has("250.0g") && u8g2.has("BREW COMPLETE"));

  drsBrewResult = {};
  drsGuideReset(drsGuideRun);
  b_ready_to_brew = false;
  stopWatch.seconds = 0;
}

void checkWeightGuide() {
  const DrsGuideRecipe recipe = {"Weight target", 160, 4, DrsGuideTiming::Weight,
    {{500, 0, 0, ""}, {0, 30, 0, ""}, {1500, 0, 0, ""}, {0, 2, 0, ""}}};
  drsGuideActiveRecipe = &recipe;
  const uint32_t startedAt = now;
  assert(drsGuideBegin(drsGuideRun, recipe, startedAt));
  stopWatch.running = true;
  drsExtractionWeight = 0.0f;
  expectRecipeAt(startedAt, 0, "POUR", "2/6", 0, "0.0g", "Goal 50.0g", "00:00");
  assert(hdsDrsGuideStatus(now).paceDg == -1);
  drsGuideSample(drsGuideRun, recipe, startedAt + 9999, 499);
  drsExtractionWeight = 49.9f;
  expectRecipeAt(startedAt, 9999, "POUR", "2/6", 499 / 500.0f, "49.9g", "Goal 50.0g", "00:09");
  drsGuideSample(drsGuideRun, recipe, startedAt + 10000, 500);
  drsExtractionWeight = 50;
  expectRecipeAt(startedAt, 10000, "WAIT 30s", "3/6", 1, "50.0g", "Goal 50.0g", "00:10");
  expectRecipeAt(startedAt, 39999, "WAIT 1s", "3/6", 1);
  expectRecipeAt(startedAt, 40000, "POUR", "4/6", 0, "50.0g", "Goal 150.0g", "00:40");
  drsExtractionWeight = 100;
  expectRecipeAt(startedAt, 40500, "POUR", "4/6", 0.5f, "100.0g", "Goal 150.0g");
  drsGuideSample(drsGuideRun, recipe, startedAt + 41000, 1500);
  drsExtractionWeight = 150;
  expectRecipeAt(startedAt, 41000, "WAIT 2s", "5/6", 1, "150.0g");
  expectRecipeAt(startedAt, 43000, "LET DRAIN", "6/6", -1, "150.0g", nullptr, "00:43");

  b_extraction = false;
  stopWatch.running = false;
  drsGuideReset(drsGuideRun);
  now += 100;
  updateOled();
  assert(u8g2.has("ADD COFFEE") && !u8g2.has("LET DRAIN"));
  u8g2.assertRecipeBar(f_displayedValue / 16.0f, "1/6");
  b_extraction = true;
  stopWatch.seconds = 0;
  drsGuideActiveRecipe = hdsDrsGuideRecipeForChoice(drsGuideBrewChoice);
}

void checkGuidePace() {
  const DrsGuideRecipe recipe = {"Pace test", 160, 3, DrsGuideTiming::Time,
    {{500, 10, 10, ""}, {0, 3, 0, ""}, {1000, 10, 10, ""}}};
  drsGuideActiveRecipe = &recipe;
  const uint32_t startedAt = now;
  drsShotTiming.originMs = startedAt;
  drsShotTiming.timerStarted = true;
  stopWatch.running = true;
  struct PaceFrame { int32_t weightDg; const char *detail; DrsGuidePaceState state; };
  constexpr PaceFrame frames[] = {
    {179, "LOW", DrsGuidePaceState::Below}, {180, "OK", DrsGuidePaceState::InRange},
    {200, "OK", DrsGuidePaceState::InRange}, {220, "OK", DrsGuidePaceState::InRange},
    {221, "HIGH", DrsGuidePaceState::Above},
  };
  for (const auto &frame : frames) {
    assert(drsGuideBegin(drsGuideRun, recipe, startedAt));
    drsShotTiming.sampleMs = startedAt + 4000;
    drsShotTiming.sampleValid = true;
    drsExtractionWeight = frame.weightDg / 10.0f;
    drsGuideSample(drsGuideRun, recipe, drsShotTiming.sampleMs, frame.weightDg);
    expectRecipeAt(startedAt, 4000, "POUR 6s", "2/5", frame.weightDg / 500.0f, nullptr, nullptr, "00:04");
    assert(std::any_of(u8g2.text.begin(), u8g2.text.end(), [&](const auto &line) {
      return line.find(frame.detail) != std::string::npos;
    }));
    const auto guide = hdsDrsGuideStatus(now);
    assert(guide.paceDg == 200 && guide.paceState == frame.state);
  }
  drsShotTiming.sampleMs = startedAt + 3649;
  expectRecipeAt(startedAt, 4000, "POUR 6s", "2/5", 221 / 500.0f);
  assert(hdsDrsGuideStatus(now).paceState == DrsGuidePaceState::None);
  drsGuideSample(drsGuideRun, recipe, startedAt + 9000, 480);
  drsShotTiming.sampleMs = startedAt + 10000;
  drsExtractionWeight = 48;
  expectRecipeAt(startedAt, 10000, "WAIT 3s", "3/5", 48 / 50.0f, "48.0g");
  auto wait = hdsDrsGuideStatus(now);
  assert(wait.targetDg == 500 && wait.nextDg == 1000 && wait.missedAny && wait.remainingMs == 3000);
  assert(wait.paceDg == -1 && wait.paceState == DrsGuidePaceState::None);
  drsGuideSample(drsGuideRun, recipe, startedAt + 11000, 500);
  drsExtractionWeight = 50;
  expectRecipeAt(startedAt, 11000, "WAIT 2s", "3/5", 1, "50.0g");
  assert(hdsDrsGuideStatus(now).missedAny);
  drsShotTiming.sampleMs = startedAt + 12999;
  expectRecipeAt(startedAt, 13000, "POUR 10s", "4/5", 0, "50.0g");
  drsExtractionWeight = 49.9f;
  expectRecipeAt(startedAt, 13001, "POUR 10s", "4/5", 0, "49.9g");
  drsShotTiming.sampleMs = startedAt + 17000;
  drsExtractionWeight = 70;
  drsGuideSample(drsGuideRun, recipe, drsShotTiming.sampleMs, 700);
  expectRecipeAt(startedAt, 17000, "POUR 6s", "4/5", 0.4f, "70.0g");
  assert(hdsDrsGuideStatus(now).paceDg == 700);
  stopWatch.running = false;
  stopWatch.seconds = 0;
  drsShotTiming = {};
  drsGuideReset(drsGuideRun);
  drsGuideActiveRecipe = hdsDrsGuideRecipeForChoice(drsGuideBrewChoice);
}

void nextOledFrame() {
  now += 100;
  updateOled();
}

void checkGuideScroll() {
  const char cue[] = "Swirl gently, then leave the bed alone";
  const DrsGuideRecipe recipe = {"Cue test", 160, 3, DrsGuideTiming::Time,
    {{500, 10, 10, ""}, {0, 20, 0, "Swirl gently, then leave the bed alone"}, {1000, 10, 0, "Pour again"}}};
  const uint32_t startedAt = now;
  drsGuideActiveRecipe = &recipe;
  b_extraction = true;
  stopWatch.running = true;
  promptState.active = true;
  std::strcpy(promptState.text, "External prompt");
  assert(drsGuideBegin(drsGuideRun, recipe, startedAt));
  drsGuideSample(drsGuideRun, recipe, startedAt + 9000, 500);
  now = startedAt + 10000;
  drsGuideTick(drsGuideRun, recipe, now);
  drsExtractionWeight = 50;
  stopWatch.seconds = 10;
  updateOled();
  assert(!u8g2.has("External prompt"));
  assert(u8g2.has("WAIT 20s") && u8g2.has("Goal 50.0g") && u8g2.has("50.0g") && u8g2.has("00:10"));
  u8g2.assertRecipeBar(1, "3/5");
  const auto cueRow = u8g2.assertTextAt(cue, 11);
  const int margin = drsRecipeOledMargin;
  assert(drsRecipeCueViewport() >= 78 && u8g2.textBounds[cueRow].x == margin);
  const auto before = u8g2.textBounds;
  now += APP_PROMPT_SCROLL_HOLD_MS + 250;
  updateOled();
  assert(u8g2.assertTextAt(cue, 11) == cueRow);
  const auto &after = u8g2.textBounds;
  assert(after[cueRow].x == margin - 13 && after[cueRow].y == before[cueRow].y);
  assert(after.size() == before.size());
  for (size_t i = 0; i < after.size(); ++i) {
    if (i == cueRow) continue;
    assert(before[i].x == after[i].x && before[i].y == after[i].y);
    assert(after[cueRow].y + after[cueRow].height <= after[i].y);
  }
  now = startedAt + 30000;
  drsGuideTick(drsGuideRun, recipe, now);
  updateOled();
  assert(u8g2.has("Pour again") && !u8g2.has(cue));
  u8g2.assertTextAt("100g 10s", 45);
  assert(u8g2.textBounds[u8g2.assertTextAt("Pour again", 11)].x == margin);
  drsGuideActiveRecipe = nullptr;
  nextOledFrame();
  assert(!drsGuideCueScroll.visible && !u8g2.has("External prompt"));
  drsEnabled = false;
  nextOledFrame();
  assert(u8g2.has("External prompt"));
  drsEnabled = true;
  promptState.active = false;
}

int main() {
  energyPolicy.settings.select(EnergyFeature::OledRedraw, true);
  updateOled();
  assert(u8g2.has("POUR OVER") && u8g2.has("12.0g") && u8g2.has("[] Start"));
  unsigned frames = u8g2.frames;
  nextOledFrame();
  assert(u8g2.frames == frames);
  b_extraction = true;
  drsExtractionWeight = 9.5f;
  nextOledFrame();
  assert(u8g2.frames == frames + 1 && u8g2.has("9.5g") && !u8g2.has("12.0g"));
  drsExtractionWeight = 9.6f;
  nextOledFrame();
  assert(u8g2.frames == frames + 2 && u8g2.has("9.6g"));
  drsBrewMode = 1;
  drsExtractionWeight = 34.0f;
  f_flow_rate = 15000.0f;
  b_wifiEnabled = b_ble_enabled = true;
  powerCadence.batterySampleSequence = 1;
  nextOledFrame();
  assert(!u8g2.has("NEAR") && !u8g2.has("GOAL"));
  frames = u8g2.frames;
  targetState = DrsTargetState::Near;
  nextOledFrame();
  assert(u8g2.frames == frames + 1 && u8g2.badgeShape == 1 && u8g2.has("NEAR"));
  assert(u8g2.has("34.0g") && u8g2.has("15000.0g/s"));
  u8g2.assertStatusIcons(7);
  assert(u8g2.wifiGlyph == 0x004F);
  targetState = DrsTargetState::Reached;
  f_flow_rate = 2.2f;
  nextOledFrame();
  assert(u8g2.frames == frames + 2 && u8g2.badgeShape == 2 && u8g2.has("GOAL"));
  assert(u8g2.has("2.2g/s") && !u8g2.has("1:1.9"));
  u8g2.assertStatusIcons(7);
  drsEspressoCupTaredAt = now - 2000;
  t_extraction_first_drop = now;
  drsBrewCapture.hasDrink = true;
  nextOledFrame();
  u8g2.assertTextAt("ESPRESSO", 11);
  u8g2.assertTextAt("00s", 32);
  u8g2.assertTextAt("1:1.9", 45);
  u8g2.assertTextAt("Drop 02s", 59);
  targetState = DrsTargetState::None;
  drsBrewCapture.targetWeight = 36;
  stopWatch.running = true;
  stopWatch.seconds = 28;
  nextOledFrame();
  u8g2.assertTextAt("36.0g", 11);
  u8g2.assertTextAt("28s", 32);
  stopWatch.running = false;
  stopWatch.seconds = 0;
  drsBrewMode = 0;
  drsExtractionWeight = OVER_WEIGHT + 1;
  nextOledFrame();
  assert(u8g2.has("Over Weight"));
  drsExtractionWeight = 9.6f;
  drsBrewResult = {36.0f, 2.0f, 1.23f, 2.34f, 28, true};
  nextOledFrame();
  assert(u8g2.has("36.0g") && u8g2.has("28s") && u8g2.has("1:2.0") && u8g2.has("BREW COMPLETE"));
  assert(u8g2.has("Avg 1.23g/s") && u8g2.has("Max 2.34g/s") && !u8g2.has("9.6g"));
  assert(!u8g2.has("GOAL"));
  u8g2.assertStatusIcons(7);
  targetState = DrsTargetState::None;
  frames = u8g2.frames;
  drsExtractionWeight = -59.0f;
  f_flow_rate = 10.0f;
  nextOledFrame();
  assert(u8g2.frames == frames && u8g2.has("36.0g"));
  drsBrewResult = {1499.9f, 40.0f, 1.23f, 2.34f, 5999, true};
  nextOledFrame();
  assert(u8g2.has("1499.9g") && u8g2.has("99:59"));
  drsBrewResult = {};
  drsExtractionWeight = 9.6f;
  nextOledFrame();
  assert(u8g2.has("9.6g") && !u8g2.has("1499.9g"));
  drsRecipeStart = DrsRecipeStart::Requested;
  expectGuide("Taring...", "[] Cancel");
  assert(!appTextScreenAvailable());
  drsRecipeStart = DrsRecipeStart::AwaitingWater;
  expectGuide("Pour to start", "[] Cancel");
  drsBrewMode = 1;
  expectGuide("Wait for drop", "[] Cancel");
  drsRecipeStart = DrsRecipeStart::Idle;
  drsEspressoAwaitingDrop = true;
  expectGuide("Wait for drop", "[] Cancel");
  drsEspressoAwaitingDrop = false;
  drsBrewMode = 0;
  drsRecipeStart = DrsRecipeStart::Failed;
  expectGuide("Tare failed", "[] Retry");
  drsRecipeStart = DrsRecipeStart::Idle;
  drsGuideBrewChoice = 1;
  drsGuideActiveRecipe = hdsDrsGuideRecipeForChoice(drsGuideBrewChoice);
  nextOledFrame();
  assert(u8g2.has("Hoffmann 1-Cup"));
  assert(u8g2.has("ADD COFFEE") && u8g2.has("Goal 15.0g"));
  expectRecipe("ADD COFFEE", "1/11", drsExtractionWeight / 15.0f, nullptr, "Goal 15.0g");
  const float preDoseWeight = drsExtractionWeight;
  drsExtractionWeight = 15.0f;
  expectRecipe("DOSE READY", "1/11", 1, "15.0g");
  assert(u8g2.fonts[u8g2.assertTextAt("15.0g", 32)] == FONT_EXTRACTION);
  drsExtractionWeight = 15.1f;
  expectRecipe("CHECK DOSE", "1/11", 1, "15.1g");
  drsExtractionWeight = -0.1f;
  expectRecipe("ADD COFFEE", "1/11", 0, "-0.1g");
  drsExtractionWeight = preDoseWeight;
  drsRecipeStart = DrsRecipeStart::Requested;
  drsRecipeStartAt = now;
  expectRecipe("Taring...", "1/11", -1, nullptr);
  assert(u8g2.has("[] Cancel"));
  drsRecipeStart = DrsRecipeStart::AwaitingTare;
  now += 4999;
  hdsDrsCheckRecipeStart(now);
  expectRecipe("Taring...", "1/11", -1);
  ++now;
  hdsDrsCheckRecipeStart(now);
  expectRecipe("Tare failed", "1/11", -1);
  assert(u8g2.has("[] Retry"));
  assert(!stopWatch.running && !b_ready_to_brew && drsGuideRun.phase == DrsGuidePhase::Idle);
  drsRecipeStart = DrsRecipeStart::AwaitingTare;
  b_extraction = false;
  hdsDrsCheckRecipeStart(now);
  assert(drsRecipeStart == DrsRecipeStart::CancelledTare);
  drsRecipeStart = DrsRecipeStart::Idle;
  b_extraction = true;
  b_ready_to_brew = true;
  drsExtractionWeight = 0.0f;
  t_tareStatus = now;
  expectRecipe("ADD COFFEE", "1/11", 0, "0.0g");
  assert(u8g2.tareMark.width == 68);
  drsRecipeStart = DrsRecipeStart::AwaitingWater;
  b_ready_to_brew = false;
  now += 10000;
  hdsDrsCheckRecipeStart(now);
  expectRecipe("POUR TO START", "2/11", 0, "0.0g", "Goal 50.0g");
  assert(u8g2.has("[] Cancel"));
  assert(hdsDrsGuideStatus(now).paceDg == -1);
  drsRecipeStart = DrsRecipeStart::Idle;
  expectRecipe("ADD COFFEE", "1/11", 0, "0.0g");
  checkTimedGuide();
  checkWeightGuide();
  checkGuidePace();
  const auto &recipe = *drsGuideActiveRecipe;
  const uint32_t missedAt = now;
  assert(drsGuideBegin(drsGuideRun, recipe, missedAt));
  stopWatch.running = true;
  drsExtractionWeight = 100.1f;
  drsGuideSample(drsGuideRun, recipe, missedAt + 46000, 1001);
  expectRecipeAt(missedAt, 46000, "HOLD 14s", "4/11", 1, "100.1g", nullptr, "00:46");
  expectRecipeAt(missedAt, 120000, "LET DRAIN", "11/11", -1, "100.1g", nullptr, "02:00");
  assert(hdsDrsGuideStatus(now).missedAny && drsGuideRun.overshotAny);
  drsGuideActiveRecipe = nullptr;
  drsGuideBrewChoice = drsGuideGhostChoice;
  drsGuideReset(drsGuideRun);
  drsGuideGhost = {"V60", 0, 2, {0, 150}};
  stopWatch.running = true;
  drsExtractionWeight = 9.6f;
  now += 100;
  drsShotTiming.originMs = uint32_t(now - 500);
  drsShotTiming.sampleMs = uint32_t(now);
  drsShotTiming.sampleValid = true;
  drsShotTiming.timerStarted = true;
  updateOled();
  u8g2.assertTextAt("GHOST +2.1g", 45);
  u8g2.assertTextAt("V60", 59);
  now += 400;
  updateOled();
  assert(u8g2.has("GHOST --"));
  drsGuideBrewChoice = 0;
  nextOledFrame();
  assert(!u8g2.has("GHOST --"));
  drsGuideGhost = {};
  stopWatch.running = false;
  promptState.active = true;
  ++promptState.displayGeneration;
  std::strcpy(promptState.text, "Scale prompt");
  nextOledFrame();
  assert(!u8g2.has("Scale prompt") && u8g2.has("9.6g"));
  b_shutdownFailBle = true;
  t_shutdownFailBle = now;
  nextOledFrame();
  assert(u8g2.has("Power off with app") && !u8g2.has("Scale prompt"));
  energyRuntime.displayMode = DisplayIdleMode::Off;
  frames = u8g2.frames;
  now += 3000;
  updateOled();
  assert(!b_shutdownFailBle && u8g2.frames == frames);
  energyRuntime.displayMode = DisplayIdleMode::Active;
  promptState.active = false;
  b_extraction = false;
  f_displayedValue = 118.0f;
  batteryCharging = true;
  WiFi.mode = WIFI_AP;
  nextOledFrame();
  assert(u8g2.has("POUR OVER") && !u8g2.has("POUR OVER *"));
  u8g2.assertStatusIcons(7);
  assert(u8g2.wifiGlyph == 0x0051);
  b_adc_recovery_active = true;
  scaleSignal = {now, true};
  nextOledFrame();
  assert(u8g2.has("POUR OVER") && !u8g2.has("ADC RANGE"));
  now += 200;
  nextOledFrame();
  assert(u8g2.has("ADC RANGE") && !u8g2.has("POUR OVER"));
  b_adc_recovery_active = false;
  nextOledFrame();
  assert(!u8g2.has("ADC RANGE") && u8g2.has("POUR OVER"));
  checkGuideScroll();
}
'''
    compiler = shutil.which("g++")
    assert compiler, "g++ is required"
    with tempfile.TemporaryDirectory() as directory:
        cpp = Path(directory) / "drs_oled.cpp"
        binary = cpp.with_suffix(".exe")
        cpp.write_text(source, encoding="utf-8")
        subprocess.run([compiler, "-std=c++17", "-I" + str(ROOT / "include"), str(cpp), "-o", str(binary)],
                       check=True)
        subprocess.run([str(binary)], check=True)
    print("DRS OLED priority, timed and weight-guided frames, result hold, target warning, and energy redraw passed")

if __name__ == "__main__":
    main()
