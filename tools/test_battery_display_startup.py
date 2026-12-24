import os
from pathlib import Path
import shutil
import subprocess
import tempfile

from test_auto_off_weight_activity import extract_function


ROOT = Path(__file__).resolve().parents[1]
HARNESS = r"""
#include <cassert>
#include <cstdint>
#include "energy_runtime_policy.h"

#define USB_DET 4
constexpr int LOW = 0, HIGH = 1, BATTERY_CHARGING = 3;
constexpr int WIFI_STA = 1, WL_CONNECTED = 3;
constexpr int u8g2_font_open_iconic_www_1x_t = 0;
const unsigned char image_battery_0[] = {0};
const unsigned char image_battery_1[] = {1};
const unsigned char image_battery_2[] = {2};
const unsigned char image_battery_3[] = {3};
const unsigned char image_battery_4[] = {4};
const unsigned char image_battery_charging[] = {5};
bool b_wifiEnabled = true, b_is_charging = true;
bool usbConnected = false, batteryCharging = false;
unsigned long t_oled_refresh = 0;
unsigned long currentTime = 0;
constexpr unsigned long OLED_CHARGING_INTERVAL_MS = 500;
struct { bool asleep = false; } oledTransport;
int percent = 0;
struct { uint32_t batterySampleSequence = 0; } powerCadence;
struct {
  int connectionStatus = WL_CONNECTED;
  int getMode() { return WIFI_STA; }
  int status() { return connectionStatus; }
} WiFi;
struct {
  const unsigned char *bitmap = nullptr;
  int glyphs = 0;
  bool pageActive = false;
  int frames = 0;
  void firstPage() {
    assert(!pageActive);
    pageActive = true;
    bitmap = nullptr;
    glyphs = 0;
    ++frames;
  }
  bool nextPage() {
    assert(pageActive);
    pageActive = false;
    return false;
  }
  void setFont(int) {}
  void drawXBM(int, int, int, int, const unsigned char *image) {
    assert(bitmap == nullptr);
    bitmap = image;
  }
  void drawGlyph(int, int, int) { ++glyphs; }
} u8g2;
int digitalRead(int pin) {
  if (pin == USB_DET) return usbConnected ? LOW : HIGH;
  if (pin == BATTERY_CHARGING) return batteryCharging ? LOW : HIGH;
  return HIGH;
}
int batteryPercent() { return percent; }
unsigned long millis() { return currentTime; }

FUNCTIONS

void checkFrame(unsigned long now, const unsigned char *expected, int wifiGlyphs) {
  u8g2.bitmap = nullptr;
  u8g2.glyphs = 0;
  updateOledChargingState();
  drawBattery(now);
  assert(u8g2.bitmap == expected);
  assert(u8g2.glyphs == wifiGlyphs);
#ifdef V8_1
  assert(b_is_charging == usbConnected);
#else
  assert(b_is_charging == batteryCharging);
#endif
  const bool controlState = b_is_charging;
  usbConnected = !usbConnected;
  batteryCharging = !batteryCharging;
  u8g2.bitmap = nullptr;
  drawBattery(now);
  assert(b_is_charging == controlState);
  usbConnected = !usbConnected;
  batteryCharging = !batteryCharging;
}

void checkStandby(unsigned long now, const unsigned char *expected) {
  currentTime = now;
  t_oled_refresh = now - 1000;
  const bool previousCharging = b_is_charging;
  const int previousFrames = u8g2.frames;
  oledTransport.asleep = true;
  chargingOLED();
  assert(u8g2.frames == previousFrames);
  oledTransport.asleep = false;
  chargingOLED();
  assert(u8g2.frames == previousFrames + 1);
  assert(!u8g2.pageActive);
  assert(u8g2.bitmap == expected);
  assert(u8g2.glyphs == 0);
  assert(b_is_charging == previousCharging);
}

int main() {
  constexpr int wifiGlyphs = HDS_FEATURE_WIFI ? 1 : 0;
  checkFrame(4000, nullptr, wifiGlyphs);
  checkFrame(4500, nullptr, wifiGlyphs);
  percent = 100;
  checkFrame(4000, nullptr, wifiGlyphs);
  checkFrame(4500, nullptr, wifiGlyphs);

  usbConnected = true;
  checkFrame(4000, nullptr, wifiGlyphs);
  checkStandby(4000, nullptr);
  batteryCharging = true;
  checkFrame(4000, image_battery_charging, wifiGlyphs);
  checkFrame(4500, image_battery_charging, wifiGlyphs);
  checkStandby(4000, image_battery_charging);
  batteryCharging = false;
  checkFrame(4000, nullptr, wifiGlyphs);
  checkStandby(4000, nullptr);
  usbConnected = false;
  percent = 0;

  powerCadence.batterySampleSequence = 1;
  checkFrame(4000, nullptr, wifiGlyphs);
  checkFrame(4500, image_battery_0, wifiGlyphs);

  usbConnected = true;
  t_oled_refresh = 3500;
  const int previousFrames = u8g2.frames;
  const unsigned long standbyTimes[] = {4000, 4250, 4500, 4750, 5000};
  const unsigned char *standbyImages[] = {
    nullptr, nullptr, image_battery_0, image_battery_0, nullptr
  };
  for (int index = 0; index < 5; ++index) {
    currentTime = standbyTimes[index];
    chargingOLED();
    assert(u8g2.frames == previousFrames + index / 2 + 1);
    assert(u8g2.bitmap == standbyImages[index]);
  }
  usbConnected = false;

  const unsigned char *levels[] = {
    image_battery_1, image_battery_2, image_battery_3, image_battery_4
  };
  const int percentages[] = {6, 26, 51, 76};
  for (int index = 0; index < 4; ++index) {
    percent = percentages[index];
    ++powerCadence.batterySampleSequence;
    checkFrame(4000, levels[index], wifiGlyphs);
    checkFrame(4500, levels[index], wifiGlyphs);
  }
  checkFrame(9000, image_battery_4, wifiGlyphs);

  usbConnected = true;
  const int stoppedPercentages[] = {0, 80, 100};
  const unsigned char *stoppedImages[] = {
    image_battery_0, image_battery_4, image_battery_4
  };
  for (int index = 0; index < 3; ++index) {
    percent = stoppedPercentages[index];
    batteryCharging = true;
    checkFrame(4500, image_battery_charging, wifiGlyphs);
    checkStandby(4500, image_battery_charging);
    batteryCharging = false;
    checkFrame(4500, stoppedImages[index], wifiGlyphs);
    checkStandby(4500, stoppedImages[index]);
    batteryCharging = true;
    checkFrame(4500, image_battery_charging, wifiGlyphs);
    checkStandby(4500, image_battery_charging);
    batteryCharging = false;
  }
  usbConnected = false;

#if HDS_FEATURE_WIFI
  powerCadence.batterySampleSequence = 0;
  WiFi.connectionStatus = 0;
  checkFrame(4000, nullptr, 0);
  checkFrame(4500, nullptr, 1);
  b_wifiEnabled = false;
  checkFrame(4500, nullptr, 0);
#endif
}
"""


def main():
    compiler = os.environ.get("CXX") or shutil.which("g++") or shutil.which("clang++")
    if not compiler:
        raise SystemExit("A C++ compiler is required (g++, clang++, or CXX).")
    firmware = (ROOT / "src/hds.ino").read_text(encoding="utf-8")
    functions = "\n".join(extract_function(firmware, signature) for signature in (
        "void updateOledChargingState()",
        "void drawBatteryIcon(unsigned long now)",
    ))
    battery_start = firmware.index("void drawBattery(unsigned long now)")
    functions += "\n" + firmware[battery_start:firmware.index("void drawAbout()", battery_start)]
    functions += "\n" + extract_function(firmware, "void chargingOLED()")
    with tempfile.TemporaryDirectory(prefix="battery-display-startup-") as directory:
        cpp = Path(directory) / "battery_display.cpp"
        binary = Path(directory) / ("battery-display.exe" if os.name == "nt" else "battery-display")
        cpp.write_text(HARNESS.replace("FUNCTIONS", functions), encoding="utf-8")
        for wifi in (0, 1):
            for board in ([], ["-DV8_1"]):
                subprocess.run([
                    compiler, "-std=c++17", "-Wall", "-Wextra", "-Werror",
                    "-Wno-unused-parameter",
                    f"-DHDS_FEATURE_WIFI={wifi}", *board,
                    "-I", str(ROOT / "include"), str(cpp), "-o", str(binary),
                ], check=True)
                subprocess.run([str(binary)], check=True)
    print("battery startup, independent USB/charging, standby, and icon tests passed")


if __name__ == "__main__":
    main()
