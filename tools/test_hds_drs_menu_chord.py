import argparse
import os
from pathlib import Path
import shutil
import subprocess
import tempfile


def definition(text, start, end="\n}"):
    opening = text.index(start)
    return text[opening:text.index(end, opening) + len(end)]


HOST = r'''
#include <cassert>
#include <cstddef>
#include <cstdint>
#include "timing.h"

constexpr int BUTTON_CIRCLE = 1, BUTTON_SQUARE = 2, BATTERY_CHARGING = 3;
constexpr int LOW = 0, HIGH = 1, FONT_M = 0;
constexpr unsigned long BUTTON_POLL_INTERVAL_MS = 2, GRINDER_MENU_CHORD_HOLD_MS = 500;
unsigned long now = 1000, menuChordPressedAt = 0, t_menuExitTime = 0;
unsigned long millis() { return now; }
void delay(unsigned long duration) { now += duration; }
bool b_menu = false, b_calibration = false, b_ota = false, b_extraction = false;
bool b_softSleep = false, b_u8g2Sleep = false;
bool b_btnFuncWhileConnected = true, b_websocketLowPowerEnabled = false;
bool b_buttonChordSuppressUntilRelease = false, drsMenuDirectEntry = false;
bool usbWakeChordPending = false;
unsigned long usbWakePressedAt = 0;
bool handleMenuChord();
bool b_menuCirclePressPending = false, b_menuSquarePressPending = false;
bool b_menuCircleLongHandled = false, b_menuSquareLongHandled = false;
bool drsActive = true, bleConnected = false, usbPower = false;
int GPIO_power_on_with = BUTTON_CIRCLE;
int pins[] = {HIGH, HIGH, HIGH};
int digitalRead(int pin) { return pins[pin]; }
bool hdsDrsIsActive() { return drsActive; }
bool negotiated = false;
bool drsBleButtons() { return negotiated; }
char menuDrsApiLabel[] = "API: WiFi";
bool usbPowerKeepsAwake() { return usbPower; }
bool bleHasLiveClient() { return bleConnected; }
bool chargingUiActive() { return GPIO_power_on_with == BATTERY_CHARGING; }
struct PressData { bool active = false; } circle_press_data, square_press_data;
void wakeFromChargingUi(uint8_t pin) {
  if (!chargingUiActive()) return;
  GPIO_power_on_with = pin;
  b_buttonChordSuppressUntilRelease = true;
  b_u8g2Sleep = false;
}
void wakeScaleFromSoftSleep(const char *) { b_softSleep = false; }
void power_off(int) {}
void recordEnergyActivity() {}
void invalidateMenuFrame() {}
void invalidateEnergyOledFrame() {}
void processMenuInfoPageExit() {}
bool menuInfoPageActive() { return false; }
bool handleMenuInfoPageButton(int, uint8_t) { return false; }
void dismissMenuInfoPage() { assert(false); }
void leaveMenu() { b_menu = false; }

struct MockDisplay {
  void setFont(int) {}
  void setPowerSave(int) {}
  void setContrast(int) {}
  void firstPage() {}
  bool nextPage() { return false; }
  void drawStr(int, int, const char *) {}
} u8g2;
int AC(const char *) { return 0; }
int AM() { return 0; }
struct MockSerial {
  template<class T> void print(T) {}
  template<class T> void println(T) {}
} Serial;

struct AceButton {
  enum { kEventPressed, kEventReleased, kEventLongPressed, kEventDoubleClicked };
  int pin, state = HIGH;
  int getPin() const { return pin; }
  void init(int number) { pin = number; state = HIGH; }
  void checkState(int next) { state = next; }
  void check();
} buttonCircle{BUTTON_CIRCLE}, buttonSquare{BUTTON_SQUARE};
struct MockButtonConfig {
  uint16_t getDebounceDelay() { return 0; }
  void setDebounceDelay(uint16_t) {}
} config1;

int weighingEvents = 0;
void buttonCircle_Pressed() { ++weighingEvents; }
void buttonCircle_Released() { ++weighingEvents; }
void buttonCircle_LongPressed() { ++weighingEvents; }
void buttonCircle_DoubleClicked() { ++weighingEvents; }
void buttonSquare_Pressed() { ++weighingEvents; }
void buttonSquare_Released() { ++weighingEvents; }
void buttonSquare_DoubleClicked() { ++weighingEvents; }

struct Menu {
  const char *name;
  void (*action)() = nullptr;
  const Menu *subMenu = nullptr;
  const Menu *parentMenu = nullptr;
};
template<class T, size_t N> int getMenuSize(const T (&)[N]) { return N; }
void exitMenu();
void unusedAction() { assert(false); }
const Menu menuExit{"Exit", exitMenu}, menuScale{"Scale"}, menuConnections{"Connections"};
const Menu menuDisplay{"Display"}, menuPower{"Power"}, menuInfo{"Info"};
const Menu *const scaleMenu[] = {&menuScale}, *const connectionsMenu[] = {&menuConnections};
const Menu *const displayMenu[] = {&menuDisplay}, *const powerMenu[] = {&menuPower};
const Menu *const infoMenu[] = {&menuInfo};
int connectionsMenuSize() { return 1; }
int powerMenuSize() { return 1; }
extern const Menu menuDrsBack;
#include <cstring>
#include <cmath>
#include <map>
#include <string>
#include "hds_drs_guide_transfer_types.h"
#include "hds_drs_controls.h"
DrsControls drsUi{};
DrsGuideRecipe drsGuideCustomRecipe{};
DrsGuideGhost drsGuideGhost{};
enum class DrsRecipeStart { Idle };
DrsRecipeStart drsRecipeStart{};
DrsGuideRun drsGuideRun{};
const DrsGuideRecipe *drsGuideActiveRecipe = nullptr;
uint8_t drsGuideBrewChoice = 0, drsEspressoTargetRatio = 20;
int drsBrewMode = 0;
float drsPourDose = 16, drsEspressoDose = 18, drsExtractionWeight = 0;
bool drsEspressoTargetEnabled = false, drsApiBle = false;
bool b_shutdownFailBle = false, armed = false;
struct { bool valid = false; } drsBrewResult;
struct { uint32_t id = 0; } drsShotTiming;
struct { bool running = false; bool isRunning() {return running;} unsigned long elapsed() {return 10;} } stopWatch;
const char *drsStorageNamespace = "drs";
int drsGuideTransferMux;
void portENTER_CRITICAL(int *) {}
void portEXIT_CRITICAL(int *) {}
std::map<std::string, uint64_t> settings;
struct Preferences {
  bool begin(const char *,bool) { return true; }
  size_t putUChar(const char *key, uint8_t value) { settings[key] = value; return 1; }
  size_t putULong64(const char *key, uint64_t value) { settings[key] = value; return 8; }
  uint64_t getULong64(const char *key, uint64_t value) { return settings.count(key) ? settings[key] : value; }
  uint8_t getUChar(const char *key, uint8_t value) { return getULong64(key,value); }
};
void toggleDrsEnabled() { drsActive = !drsActive; }
void toggleDrsApi() { drsApiBle = !drsApiBle; }
void showStoredAction(const char *,bool,bool) { assert(false); }
void hdsDrsGuidePublishBrew() {}
void hdsDrsGuideRefreshDoses() {}
void hdsDrsRefreshSnapshots() {}
bool hdsDrsSetModeDose(bool mode, float dose) { (mode ? drsEspressoDose : drsPourDose) = dose; return true; }
bool hdsDrsStoreEspressoTarget(uint8_t,bool) { return true; }
bool hdsDrsSetMode(int mode, bool) { drsBrewMode = mode; return true; }
const DrsGuideRecipe *hdsDrsSelectedRecipe() { return drsBrewMode ? nullptr : drsGuideActiveRecipe; }
bool hdsDrsBrewStartBusy() { return armed; }
void hdsDrsTimerReset() { stopWatch.running = false; drsBrewResult.valid = false; armed = false; }
void hdsDrsExitExtraction() { b_extraction = false; hdsDrsTimerReset(); }
void hdsDrsTimerStop() { stopWatch.running = false; drsBrewResult.valid = true; }
void hdsDrsRequestBrewStart() { ++drsShotTiming.id; b_extraction = armed = true; }

#if HDS_ENABLE_GRINDER
const Menu menuGrinder{"Grinder"}, menuGrinderBack{"Back", nullptr, nullptr, &menuGrinder};
const Menu *const grinderMenu[] = {&menuGrinderBack};
bool b_grinderMenuDirectEntry = false;
struct { bool enabled = false; } grinderSettings;
enum class GrinderPlugPicker { Idle, Choosing };
GrinderPlugPicker grinderPlugPicker = GrinderPlugPicker::Idle;
struct { int discoveredCount = 0; } grinderRuntime;
int grinderPlugPickerIndex = 0;
void grinderPauseForMenu() {}
void grinderResumeAfterMenu() {}
void grinderCancelPlugSelection() {}
void grinderConfirmSelectedPlug() { assert(false); }
#endif
'''


CASES = r'''
void AceButton::check() {
  const int next = digitalRead(pin);
  if (state == next) return;
  state = next;
  aceButtonHandleEvent(this, next == LOW ? kEventPressed : kEventReleased, next);
}

void poll() { serviceScaleButtonInputs(true); }

void holdChord() {
  pins[BUTTON_CIRCLE] = pins[BUTTON_SQUARE] = LOW;
  circle_press_data.active = square_press_data.active = true;
  poll();
  now += 499;
  poll();
  assert(!b_menu);
  ++now;
  poll();
  assert(b_menu && !circle_press_data.active && !square_press_data.active);
  const Menu *before = currentSelection;
  pins[BUTTON_CIRCLE] = HIGH;
  poll();
  pins[BUTTON_SQUARE] = HIGH;
  poll();
  assert(b_menu && currentSelection == before && weighingEvents == 0);
}

void tap(int pin) {
  pins[pin] = LOW;
  poll();
  pins[pin] = HIGH;
  poll();
}

void next(int count) {
  while (count--) tap(BUTTON_CIRCLE);
}

void both(int duration = 500) {
  pins[BUTTON_CIRCLE] = pins[BUTTON_SQUARE] = LOW;
  poll();
  now += duration;
  poll();
  pins[BUTTON_CIRCLE] = HIGH;
  poll();
  pins[BUTTON_SQUARE] = HIGH;
  poll();
}

int main() {
  drsLoadStartup();
  assert(drsUi.bootMenu);
  drsGuideCustomRecipe = drsGuidePresets[0];
  hdsDrsGuideChoose(drsGuideCustomChoice);
  drsSquareAction(false);
  drsSquareAction(false);
  tap(BUTTON_SQUARE);
  assert(drsPreviewChoice() == drsGuideCustomChoice && drsRows() == 7);
  both();
  both();
  drsGuideCustomRecipe = {};
  usbPower = true;
  for (const bool displayOff : {false, true}) {
    for (const int leadMs : {0, 999, 1000, 1001}) {
      GPIO_power_on_with = BATTERY_CHARGING;
      b_u8g2Sleep = displayOff;
      if (leadMs) {
        pins[BUTTON_SQUARE] = LOW;
        assert(!handleMenuChord());
        now += 900;
        aceButtonHandleEvent(&buttonSquare, AceButton::kEventLongPressed, LOW);
        now += leadMs - 900;
        assert(!chargingUiActive() && !b_menu);
      }
      if (leadMs > 1000) {
        both();
        assert(!b_menu && drsActive && !usbWakeChordPending);
        continue;
      }
      holdChord();
      assert(!chargingUiActive() && !b_u8g2Sleep && !drsMenuDirectEntry);
      assert(currentMenu == mainMenu && currentSelection == mainMenu[0]);
      tap(BUTTON_SQUARE);
      assert(!b_menu && drsActive);
    }
  }
  for (const bool usingUsb : {false, true}) {
    usbPower = usingUsb;
    holdChord();
    assert(currentMenu == drsMenu && drsUi.panel == DrsPanel::Quick);
    next(4);
    tap(BUTTON_SQUARE);
    assert(!b_menu && drsActive && t_menuExitTime == now && !drsMenuDirectEntry);
  }
  holdChord();
  next(1);
  tap(BUTTON_SQUARE);
  assert(drsUi.panel == DrsPanel::Pour);
  next(1);
  tap(BUTTON_SQUARE);
  tap(BUTTON_SQUARE);
  assert(drsUi.draft == 165 && drsPourDose == 16);
  both();
  assert(drsUi.panel == DrsPanel::Pour && drsUi.row == 1 && drsPourDose == 16);
  tap(BUTTON_SQUARE);
  tap(BUTTON_SQUARE);
  navigateMenu(-1);
  tap(BUTTON_SQUARE);
  assert(drsPourDose == 16.5f && drsUi.row == 1);
  next(1);
  tap(BUTTON_SQUARE);
  next(1);
  tap(BUTTON_SQUARE);
  next(3);
  tap(BUTTON_SQUARE);
  assert(drsUi.pourRatio == 155);
  both();
  assert(drsUi.row == 1);
  next(1);
  tap(BUTTON_SQUARE);
  next(2);
  tap(BUTTON_SQUARE);
  assert(drsUi.panel == DrsPanel::Profiles && drsUi.row == 1);
  next(1);
  tap(BUTTON_SQUARE);
  assert(drsEspressoTargetEnabled && drsEspressoTargetRatio == 30 && drsUi.row == 2);
  both();
  both();
  for (uint8_t index = 0; index < drsGuidePresetCount; ++index) {
    holdChord();
    tap(BUTTON_SQUARE);
    while (drsUi.preview != index) next(1);
    tap(BUTTON_SQUARE);
    assert(!b_menu && !armed && drsGuideActiveRecipe == &drsGuidePresets[index]);
    drsSquareAction(false);
    assert(armed);
    drsSquareAction(false);
    assert(!armed && b_menu && drsUi.row == 0 && !drsGuideBrewChoice);
    tap(BUTTON_SQUARE);
    assert(drsUi.preview == index);
    tap(BUTTON_SQUARE);
    drsSquareAction(false);
    armed = false;
    stopWatch.running = true;
    both(490);
    assert(!drsUi.confirming && stopWatch.running);
    pins[BUTTON_SQUARE] = LOW;
    poll();
    now += 900;
    aceButtonHandleEvent(&buttonSquare, AceButton::kEventLongPressed, LOW);
    pins[BUTTON_SQUARE] = HIGH;
    poll();
    assert(weighingEvents == 1);
    weighingEvents = 0;
    assert(drsUi.confirming && !drsUi.discard && !b_menu);
    tap(BUTTON_SQUARE);
    assert(!drsUi.confirming && stopWatch.running);
    both();
    next(1);
    tap(BUTTON_SQUARE);
    assert(!stopWatch.running && !drsUi.confirming && b_menu && drsUi.row == 0);
    tap(BUTTON_SQUARE);
    tap(BUTTON_SQUARE);
    drsSquareAction(false);
    armed = false;
    stopWatch.running = true;
    drsGuideRun.phase = DrsGuidePhase::Done;
    drsSquareAction(false);
    drsRememberResult();
    drsSquareAction(false);
    assert(!armed && !b_extraction && hdsDrsSelectedRecipe() == &drsGuidePresets[index]);
    const auto completed = drsUi.completed;
    drsSquareAction(false);
    armed = false;
    stopWatch.running = true;
    drsGuideRun.phase = DrsGuidePhase::Pour;
    drsSquareAction(false);
    drsRememberResult();
    assert(drsUi.completed == completed);
    drsSquareAction(false);
    assert(b_menu && !drsGuideBrewChoice);
    both();
    drsUi = {};
    drsLoadStartup();
    assert(!drsUi.bootMenu && drsUi.pourRatio == 155 && hdsDrsSelectedRecipe() == &drsGuidePresets[index]);
    both();
    both();
  }
  holdChord();
  next(3);
  tap(BUTTON_SQUARE);
  next(1);
  tap(BUTTON_SQUARE);
  next(2);
  tap(BUTTON_SQUARE);
  assert(drsUi.startup == 2 && drsUi.row == 1);
  next(1);
  tap(BUTTON_SQUARE);
  assert(!drsActive && !b_menu);
  holdChord();
  assert(currentMenu == mainMenu);
  while (currentSelection != &menuDrs) tap(BUTTON_CIRCLE);
  tap(BUTTON_SQUARE);
  tap(BUTTON_SQUARE);
  assert(drsActive && currentMenu == drsMenu);
  next(4);
  tap(BUTTON_SQUARE);
  assert(b_menu && currentMenu == mainMenu && currentSelection == &menuDrs);
  exitMenu();

  drsActive = true;
  usbPower = false;
  pins[BUTTON_CIRCLE] = pins[BUTTON_SQUARE] = LOW;
  for (bool *blocked : {&b_calibration, &b_softSleep, &b_u8g2Sleep}) {
    *blocked = true;
    assert(!handleMenuChord() && !b_menu);
    *blocked = false;
  }
  bleConnected = true;
  b_btnFuncWhileConnected = false;
  assert(!handleMenuChord() && !b_menu);
  negotiated = true;
  holdChord();
  assert(currentMenu == drsMenu && drsRows() == 5);
  exitMenu();
  negotiated = false;
  bleConnected = false;
  drsActive = false;
  pins[BUTTON_CIRCLE] = pins[BUTTON_SQUARE] = HIGH;

#if HDS_ENABLE_GRINDER
  grinderSettings.enabled = true;
  holdChord();
  assert(currentMenu == grinderMenu && currentSelection == &menuGrinderBack);
  tap(BUTTON_SQUARE);
  assert(!b_menu);
#endif
}
'''


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("repo", nargs="?", type=Path, default=Path(__file__).resolve().parents[1])
    repo = parser.parse_args().repo.resolve()
    compiler = os.environ.get("CXX") or shutil.which("g++") or shutil.which("clang++")
    assert compiler, "g++ or clang++ is required"
    menu = (repo / "include" / "menu.h").read_text(encoding="utf-8")
    sketch = (repo / "src" / "hds.ino").read_text(encoding="utf-8")
    source = "#include <initializer_list>\n" + HOST
    source += menu[menu.index("const Menu menuDrs ="):menu.index("#endif", menu.index("const Menu *const drsMenu[]"))]
    source += menu[menu.index("const Menu *const mainMenu[]"):menu.index("const int linesPerPage")]
    guide = (repo / "include" / "hds_drs_guide_transfer.h").read_text(encoding="utf-8")
    source += definition(guide, "constexpr DrsGuideRecipe drsGuidePresets[", "\n};") + "\n"
    for signature in ("inline const DrsGuideRecipe *hdsDrsGuideRecipeForChoice(", "inline uint32_t hdsDrsPresetFingerprint(",
                      "inline void hdsDrsGuideChoose("):
        source += definition(guide, signature) + "\n"
    source += 'bool hdsDrsGuideSelectBrew(uint8_t choice) { assert(!b_extraction); hdsDrsGuideChoose(choice); return true; }\n'
    source += '#include "hds_drs_standalone.h"\n'
    for signature in ("void exitMenu() {", "void navigateMenu(int direction) {", "void backMenu() {", "void selectMenu() {"):
        source += definition(menu, signature) + "\n"
    for signature in ("bool anyScaleButtonPressed() {", "void resetReleasedScaleButtons() {",
                      "bool buttonChecksSuppressedUntilRelease() {", "bool handleMenuChord() {",
                      "void buttonSquare_LongPressed() {",
                      "bool serviceScaleButtonInputs(bool forcePoll) {", "void aceButtonHandleEvent(AceButton *button,"):
        source += definition(sketch, signature) + "\n"
    source += CASES
    with tempfile.TemporaryDirectory(prefix="hds-drs-menu-") as temporary:
        cpp = Path(temporary) / "menu.cpp"
        binary = cpp.with_suffix(".exe" if os.name == "nt" else "")
        cpp.write_text(source, encoding="utf-8")
        for grinder in (0, 1):
            subprocess.run([compiler, "-std=c++17", "-DHDS_ENABLE_HDS_DRS=1", f"-DHDS_ENABLE_GRINDER={grinder}",
                            "-I", str(repo / "include"), str(cpp), "-o", str(binary)], check=True)
            subprocess.run([str(binary)], check=True, timeout=10)
    print("hds-drs menu chord tests passed with and without Grinder")


if __name__ == "__main__":
    main()
