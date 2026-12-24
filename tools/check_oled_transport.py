from pathlib import Path
import subprocess
import sys
import tempfile

from firmware_host import ROOT, section


PROGRAM = r"""
#include <array>
#include <cassert>
#include <climits>
#include <cstring>
#include "U8g2lib.h"

unsigned long now, t_oled_refresh;
unsigned long millis() { return now; }
#include "oled_transport.h"

OledTransport oledTransport;
constexpr unsigned long OLED_CHARGING_INTERVAL_MS = 500;
bool menuDirty, appPromptScrollState;
void invalidateMenuFrame() { menuDirty = true; }
#define ESP32
#define HW_SPI
#define SH1106
constexpr int OLED_CS = 18, OLED_DC = 16, OLED_RST = 17;
void u8x8_SetPin_4Wire_HW_SPI(u8x8_t *, uint8_t cs, uint8_t dc, uint8_t reset) {
  assert(cs == OLED_CS && dc == OLED_DC && reset == OLED_RST);
}
CONSTRUCTOR

WIRING

using Image = std::array<uint8_t, 1024>;
Image panel;
int bytes, commands, offset;
bool recording, pixels;
uint8_t address[4];

uint8_t capture(u8x8_t *display, uint8_t message, uint8_t count, void *data) {
  if (!recording) return 1;
  if (message == U8X8_MSG_BYTE_START_TRANSFER) commands = 0;
  if (message == U8X8_MSG_BYTE_SET_DC) pixels = count;
  if (message != U8X8_MSG_BYTE_SEND) return 1;
  bytes += count;
  if (!pixels) {
    assert(commands + count <= 4);
    memcpy(address + commands, data, count);
    commands += count;
    if (commands == 4) {
      assert(address[0] == 0x40 && (address[1] & 0xf0) == 0x10);
      assert(address[2] <= 15 && (address[3] & 0xf8) == 0xb0);
      const int x = (address[1] & 15) * 16 + address[2] - display->x_offset;
      assert(x >= 0 && x < 128);
      offset = (address[3] & 7) * 128 + x;
    }
  } else {
    assert(commands == 4 && offset % 128 + count <= 128);
    memcpy(panel.data() + offset, data, count);
    offset += count;
  }
  return 1;
}

uint8_t noIo(u8x8_t *, uint8_t, uint8_t, void *) { return 1; }
uint8_t reject(u8x8_t *, uint8_t, uint8_t, void *) { return 0; }
extern "C" uint8_t u8x8_gpio_and_delay_arduino(u8x8_t *, uint8_t, uint8_t, void *) { return 1; }
extern "C" uint8_t u8x8_byte_arduino_hw_spi(u8x8_t *display, uint8_t msg, uint8_t n, void *data) {
  return capture(display, msg, n, data);
}

int render(int iconX = -1, int iconY = 0) {
  auto *ctx = u8g2.getU8g2();
  Image expected{};
  bytes = 0;
  recording = true;
  const int pageSize = u8g2_GetBufferTileHeight(ctx) * 128;
  int filled = 0;
  u8g2.firstPage();
  do {
    u8g2_SetFont(ctx, u8g2_font_6x10_tr);
    u8g2_DrawStr(ctx, 32, 32, "18.4 g");
    if (iconX >= 0) u8g2_DrawPixel(ctx, iconX, iconY);
    assert(filled + pageSize <= 1024);
    memcpy(expected.data() + filled, u8g2_GetBufferPtr(ctx), pageSize);
    filled += pageSize;
  } while (u8g2.nextPage());
  recording = false;
  assert(filled == 1024);
  if (!oledTransport.asleep) assert(panel == expected);
  return bytes;
}

int main() {
  installOledTransport();
  assert(u8g2.begin() && u8g2.getBufferTileHeight() == 8);
  assert(render() == 1056);
  const auto fullFrame = panel;
  for (auto setup : {u8g2_Setup_sh1106_128x64_noname_1, u8g2_Setup_sh1106_128x64_noname_f,
                     u8g2_Setup_ssd1306_128x64_noname_f, u8g2_Setup_ssd1312_128x64_noname_f}) {
    for (auto rotation : {U8G2_R0, U8G2_R2}) {
      now = ULONG_MAX - 500;
      auto *ctx = u8g2.getU8g2();
      setup(ctx, rotation, capture, noIo);
      installOledTransport();
      installOledTransport();
      u8g2_InitDisplay(ctx);
      u8g2_SetPowerSave(ctx, 0);
      panel.fill(0x55);
      assert(render() == 1056);
      if (rotation == U8G2_R0) assert(panel == fullFrame);
      int idle = 0;
      for (int tick = 0; tick < 600; ++tick) {
        now += 100;
        idle += render();
      }
      assert(idle == 63360);
      for (int y : {0, 7, 8, 55, 56, 63}) {
        for (int x = 0; x < 128; ++x) {
          assert(render(x, y) == 12);
          assert(render(x, y) == 0);
          assert(render() == 12);
        }
      }
      assert(render(8) == 12 && render(111) == 108);
      assert(render() == 12);
      panel.fill(0x55);
      now += 1000;
      assert(render() == 1056);
      const auto before = panel;
      menuDirty = false;
      appPromptScrollState = true;
      u8g2_SetPowerSave(ctx, 1);
      assert(oledTransport.asleep && render(75) == 0 && panel == before);
      u8g2_SetPowerSave(ctx, 0);
      assert(!oledTransport.asleep && menuDirty && !appPromptScrollState);
      assert(now - t_oled_refresh >= 500 && render(75) == 1056);
      uint8_t block[8] = {};
      u8x8_DrawTile(u8g2.getU8x8(), 2, 1, 1, block);
      assert(render(75) == 1056);
      u8g2_SetFlipMode(ctx, 1);
      assert(render(75) == 1056);
      u8g2_InitDisplay(ctx);
      assert(render(75) == 1056);
      const auto driver = oledTransport.driver;
      oledTransport.driver = reject;
      uint8_t changed[128] = {1};
      u8x8_DrawTile(u8g2.getU8x8(), 0, 3, 16, changed);
      oledTransport.driver = driver;
      assert(render(75) == 1056);
      oledTransport.driver = reject;
      u8g2_SetPowerSave(ctx, 1);
      assert(!oledTransport.asleep);
      oledTransport.driver = driver;
      assert(render(75) == 1056);
    }
  }
}
"""


def main():
    library = (Path(sys.argv[1]) if len(sys.argv) > 1
               else ROOT / ".pio.nosync/libdeps/esp32s3/U8g2/src/clib").resolve()
    if not (library / "u8g2.h").is_file():
        raise SystemExit("Build esp32s3 first or supply the U8g2 src/clib path")
    wiring = section("include/display.h", "inline uint8_t handleOledMessage(", "void refreshOLED(")
    constructors = section("include/display.h", "#if defined(ESP8266)", "#define FONT_L ")
    program = PROGRAM.replace("CONSTRUCTOR", constructors).replace("WIRING", wiring)
    with tempfile.TemporaryDirectory(prefix="oled-transport-") as directory:
        executable = Path(directory) / "check.exe"
        subprocess.run([
            "g++", "-Os", "-DU8X8_USE_PINS", "-I.", "-I..", "-I" + str(ROOT / "include"),
            "-x", "c++", "-", "-x", "c", *sorted(p.name for p in library.glob("*.c")),
            "-o", str(executable),
        ], cwd=library, input=program, text=True, check=True)
        subprocess.run([executable], check=True)
    print("OLED pixel spans, SPI images, power, repair and clock rollover passed")


if __name__ == "__main__":
    main()
