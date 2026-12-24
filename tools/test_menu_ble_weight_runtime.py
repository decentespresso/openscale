import os
from pathlib import Path
import subprocess
import tempfile

from test_scale_drift_compensation import ROOT, replaySource
from test_usb_text_actions_contract import block_after


GRINDER = r"""
#include <cassert>
#undef HDS_ENABLE_GRINDER
#define HDS_ENABLE_GRINDER 1
bool b_menu = false;
enum { GRINDER_STATE_DISABLED, GRINDER_STATE_ERROR, GRINDER_STATE_ARMED,
       GRINDER_STATE_GRINDING, GRINDER_STATE_STOPPING };
struct { bool enabled = true; } grinderSettings;
struct {
    bool menuPaused = false, zeroTracking = false, tareRearmRequested = false;
    int state = GRINDER_STATE_GRINDING;
} grinderRuntime;
float f_grinder_fast_weight = 0;
uint32_t grinderFastWeightSequence = 0;
void grinderRuntimeNotifyTareComplete() {}
void grinderEnterError(const char*) { assert(false); }
void grinderRuntimeFreshWeightTick(float, uint32_t sequence, uint32_t sampleAt) {
    assert(!b_menu && sequence == 1 && sampleAt == millis());
}
"""

HARNESS = r"""
using std::isfinite;
bool subscribed = true;
bool b_calibration = false;
bool b_usbLinked = false;
bool b_ota = false;
unsigned long weightBleNotifyInterval = 100;
unsigned long lastFrameAt = 0;
unsigned frames = 0;
float lastWeight = 0;
bool bleCanNotifyCurrent() { return subscribed; }
void sendBleWeight() {
    assert(subscribed);
    if (lastFrameAt) assert(millis() - lastFrameAt <= 140);
    lastFrameAt = millis();
    ++frames;
    lastWeight = f_displayedValue;
}
void showMenu() {}
#define HDS_FEATURE_WIFI 0
unsigned pausedTicks = 0;
unsigned offRequests = 0;
void grinderRuntimeTick(float) { assert(grinderRuntime.menuPaused); ++pausedTicks; }
void grinderSetStatus(const char*) {}
void grinderSetState(int state) { grinderRuntime.state = state; }
bool grinderBleConnected() { return true; }
bool grinderSendOff() { ++offRequests; return true; }
struct { unsigned long lastSampleAt; bool invalid; } scaleSignal;
void grinderPauseForMenu() { @PAUSE@ }
void grinderResumeAfterMenu() { @RESUME@ }
bool b_showAbout = false, b_about = false, b_debug = false;
void leaveMenu() { b_menu = false; }
void handleDecentMenuCommand(const uint8_t *data) { @REMOTE@ }

void serviceMenuBleWeight() { @SERVICE@ }
void menuTick() {
@MENU@
}
void serviceMenuEditor() { @EDITOR@ }
constexpr int BUTTON_CIRCLE = 1, BUTTON_SQUARE = 2, LOW = 0;
unsigned long editorStarted = 0;
int digitalRead(int button) {
    const unsigned long elapsed = millis() - editorStarted;
    return button == BUTTON_SQUARE && elapsed >= 6000 && elapsed < 12000 ? LOW : 1;
}
void serviceFuelGauge() {}
void power_off(int) {}
void grinderDrawNumberEditor(const char*, float, uint8_t, const char*) {}
float grinderApplyDraftStep(float draft, float step, float, float) { return draft + step; }
void editorDelay(unsigned long ms) {
    clockValue += ms;
    assert(millis() - editorStarted <= 12500);
}
#define delay editorDelay
void waitForMenuButtonRelease() { @RELEASE@ }
float grinderHandleDraftAdjust(const char *title, float draft, float step, float minValue, float maxValue,
                               uint8_t selected, const char *unit) { @ADJUST@ }
bool grinderEditNumber(const char *title, float *output, float minValue, float maxValue,
                       const char *unit) { @NUMBER@ }
#undef delay

void runFor(unsigned ms) {
    for (unsigned elapsed = 0; elapsed < ms; elapsed += 10) {
        menuTick();
        clockValue += 10;
    }
}

int main() {
    const uint8_t open[] = {3, 0x1e, 0, 1};
    const uint8_t close[] = {3, 0x1e, 0, 0};
    handleDecentMenuCommand(open);
    assert(b_menu && !offRequests);
    scale.raw = 3.5f;
    runFor(15000);
    assert(offRequests == 1 && grinderRuntime.state == GRINDER_STATE_STOPPING);
    assert(frames == 150 && fabs(lastWeight - 3.5f) < 0.05f);
    scale.raw = 12.0f;
    runFor(15000);
    assert(frames == 300 && fabs(lastWeight - 12.0f) < 0.05f);
    assert(pausedTicks == 3000);

    scale.raw = NAN;
    runFor(1000);
    scale.raw = 12.0f;
    b_adc_recovery_active = true;
    runFor(1000);
    b_adc_recovery_active = false;
    b_weight_quick_zero = true;
    t_quickZeroStart = millis();
    runFor(100);
    b_weight_quick_zero = false;
    scale.ready = false;
    runFor(1000);
    scale.ready = true;
    subscribed = false;
    runFor(1000);
    subscribed = true;
    b_calibration = true;
    runFor(1000);
    b_calibration = false;
    b_usbLinked = true;
    runFor(1000);
    b_usbLinked = false;
    b_bootTare = true;
    runFor(1000);
    assert(frames == 300);
    b_bootTare = false;
    lastFrameAt = 0;
    runFor(1000);
    assert(frames == 310);
    editorStarted = millis();
    float draft = 10.0f;
    assert(!grinderEditNumber("Target", &draft, 10.0f, 200.0f, "g"));
    assert(frames >= 420 && millis() - lastFrameAt <= 140);
    editorStarted = millis() - 6000;
    grinderHandleDraftAdjust("Target", draft, 0.1f, 10.0f, 200.0f, 2, "g");
    assert(frames >= 480 && millis() - lastFrameAt <= 140);
    assert(grinderFastWeightSequence == 0);
    handleDecentMenuCommand(close);
    menuTick();
    assert(!b_menu && !grinderRuntime.menuPaused && scaleSignal.invalid);
    assert(pureScale() && grinderFastWeightSequence == 1);
    subscribed = false;
    grinderRuntime.state = GRINDER_STATE_ARMED;
    handleDecentMenuCommand(open);
    menuTick();
    assert(offRequests == 2 && grinderRuntime.menuPaused);
}
"""


def main():
    sketch = (ROOT / "src/hds.ino").read_text(encoding="utf-8")
    loop = block_after(sketch, "void loop() {")
    start = loop.rindex("#if HDS_ENABLE_GRINDER", 0, loop.index("if (b_menu) {"))
    menu = loop[start:loop.index(" else if (GPIO_power_on_with", start)]
    service = block_after(sketch, "static void serviceMenuBleWeight() {")
    harness = HARNESS.replace("@SERVICE@", service).replace("@MENU@", menu)
    header = (ROOT / "include/menu.h").read_text(encoding="utf-8")
    grinder = (ROOT / "include/grinder_runtime.h").read_text(encoding="utf-8")
    protocol = (ROOT / "include/decent_protocol.h").read_text(encoding="utf-8")
    harness = harness.replace("@PAUSE@", block_after(grinder, "void grinderPauseForMenu() {"))
    harness = harness.replace("@RESUME@", block_after(grinder, "void grinderResumeAfterMenu() {"))
    harness = harness.replace("@REMOTE@", block_after(protocol, "void handleDecentMenuCommand("))
    harness = harness.replace("@EDITOR@", block_after(sketch, "static void serviceMenuEditor() {"))
    harness = harness.replace("@RELEASE@", block_after(header, "void waitForMenuButtonRelease() {"))
    harness = harness.replace("@ADJUST@", block_after(header, "static inline float grinderHandleDraftAdjust("))
    harness = harness.replace("@NUMBER@", block_after(header, "static inline bool grinderEditNumber("))
    with tempfile.TemporaryDirectory() as directory:
        binary = Path(directory) / "menu-ble.exe"
        subprocess.run(
            [os.environ.get("CXX", "g++"), "-std=c++17", "-Wall", "-Wextra",
             "-I", str(ROOT / "include"), "-x", "c++", "-", "-o", str(binary)],
            input=replaySource(harness, GRINDER), text=True, check=True,
        )
        subprocess.run([str(binary)], check=True, timeout=10)


if __name__ == "__main__":
    main()
