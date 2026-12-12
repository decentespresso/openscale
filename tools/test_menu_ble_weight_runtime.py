import os
from pathlib import Path
import subprocess
import tempfile

from test_scale_drift_compensation import ROOT, replaySource
from test_usb_text_actions_contract import block_after


HARNESS = r"""
#include <cassert>
using std::isfinite;
bool subscribed = true;
bool b_calibration = false;
bool b_usbLinked = false;
unsigned long weightBleNotifyInterval = 100;
unsigned frames = 0;
float lastWeight = 0;
bool bleCanNotifyCurrent() { return subscribed; }
void sendBleWeight() {
    assert(subscribed);
    ++frames;
    lastWeight = f_displayedValue;
}
void showMenu() {}
#define HDS_FEATURE_WIFI 0
#undef HDS_ENABLE_GRINDER
#define HDS_ENABLE_GRINDER 1
unsigned pausedTicks = 0;
void grinderRuntimeTick(float) { ++pausedTicks; }

void serviceMenuBleWeight() { @SERVICE@ }
void menuTick() { @MENU@ }

void runFor(unsigned ms) {
    for (unsigned elapsed = 0; elapsed < ms; elapsed += 10) {
        menuTick();
        clockValue += 10;
    }
}

int main() {
    scale.raw = 3.5f;
    runFor(15000);
    assert(frames == 150 && fabs(lastWeight - 3.5f) < 0.05f);
    scale.raw = 12.0f;
    runFor(15000);
    assert(frames == 300 && fabs(lastWeight - 12.0f) < 0.05f);
    assert(pausedTicks == 3000);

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
    runFor(1000);
    assert(frames == 310);
}
"""


def main():
    sketch = (ROOT / "src/hds.ino").read_text(encoding="utf-8")
    loop = block_after(sketch, "void loop() {")
    menu = block_after(loop, "if (b_menu) {")
    service = block_after(sketch, "static void serviceMenuBleWeight() {")
    harness = HARNESS.replace("@SERVICE@", service).replace("@MENU@", menu)
    with tempfile.TemporaryDirectory() as directory:
        binary = Path(directory) / "menu-ble.exe"
        subprocess.run(
            [os.environ.get("CXX", "g++"), "-std=c++17", "-Wall", "-Wextra",
             "-I", str(ROOT / "include"), "-x", "c++", "-", "-o", str(binary)],
            input=replaySource(harness), text=True, check=True,
        )
        subprocess.run([str(binary)], check=True, timeout=10)


if __name__ == "__main__":
    main()
