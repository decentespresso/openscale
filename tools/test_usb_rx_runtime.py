from pathlib import Path
import subprocess
import tempfile

from test_usb_text_actions_contract import block_after


ROOT = Path(__file__).resolve().parents[1]


def main():
    sketch = (ROOT / "src/hds.ino").read_text(encoding="utf-8")
    loop = block_after(sketch, "void loop() {")
    receive = loop[loop.index("if (!b_ota && Serial.available())"):loop.index("serviceScaleButtonInputs(false);")]
    usb = (ROOT / "include/usbcomm.h").read_text(encoding="utf-8")
    parser = usb[usb.index("class MyUsbCallbacks {"):usb.index("  void onWrite(")]
    harness = r'''
#include <algorithm>
#include <cassert>
#include <cstring>
#include <limits>
#include <vector>
#include "decent_protocol_frame.h"

using Bytes = std::vector<uint8_t>;
std::vector<Bytes> frames;
unsigned long now = 100, dispatchTime = 0;
unsigned long millis() { return now; }
bool b_ota = false, startOta = false;
struct {
  Bytes input;
  size_t cursor = 0, calls = 0, limit = 32;
  size_t available() { ++calls; return input.size() - cursor; }
  int read() { ++calls; return input.at(cursor++); }
  size_t read(uint8_t *buffer, size_t capacity) {
    ++calls;
    if (limit == SIZE_MAX) return SIZE_MAX;
    const size_t count = std::min({capacity, limit, input.size() - cursor});
    std::copy_n(input.begin() + cursor, count, buffer);
    cursor += count;
    return count;
  }
  void println(const char *) {}
} Serial;

@PARSER@
  void onWrite(uint8_t *data, size_t len) {
    frames.emplace_back(data, data + len);
    now += dispatchTime;
    if (startOta) b_ota = true;
  }
};

void step(MyUsbCallbacks &usbCallbacks) {
  @RECEIVE@
}

int main() {
  MyUsbCallbacks usb{};
  step(usb);
  assert(Serial.calls == 1 && frames.empty());

  Serial = {};
  for (int i = 0; i < 16; ++i) Serial.input.insert(Serial.input.end(), {3, 0x22});
  step(usb);
  assert(Serial.calls == 2 && frames == std::vector<Bytes>(16, {3, 0x22}));

  frames.clear();
  Serial = {};
  Serial.input = Bytes(29, 'x');
  Serial.input.insert(Serial.input.end(), {'\n', 3, 0x1B, 0x83, 0x8A, 0x82});
  dispatchTime = 31;
  step(usb);
  assert(Serial.cursor == 32 && frames.size() == 1 && frames[0].size() == 30);
  assert(usb.usbRxLen == 2);
  dispatchTime = 0;
  step(usb);
  assert(frames.size() == 2 && frames[1] == Bytes({3, 0x1B, 0x83, 0x8A, 0x82}));

  frames.clear();
  Serial = {};
  Serial.input = {3, 0x0B, 3};
  Serial.limit = 2;
  step(usb);
  assert(frames.empty() && usb.usbRxLen == 2);
  now += 31;
  Serial.limit = 0;
  step(usb);
  Serial.limit = SIZE_MAX;
  step(usb);
  assert(frames.empty() && usb.usbRxLen == 2 && Serial.cursor == 2);
  Serial.limit = 32;
  now = std::numeric_limits<unsigned long>::max() - 10;
  step(usb);
  now += 29;
  step(usb);
  assert(frames.empty());
  ++now;
  step(usb);
  assert(frames.size() == 1 && frames[0] == Serial.input);

  frames.clear();
  Serial = {};
  Serial.input = {'t', 'a', 'r', 'e', '\n', 3, 0x22};
  startOta = true;
  step(usb);
  assert(b_ota && frames.size() == 1 && frames[0] == Bytes({'t', 'a', 'r', 'e', '\n'}));
  assert(Serial.calls == 2 && usb.usbRxLen == 2);
  step(usb);
  assert(Serial.calls == 2 && frames.size() == 1);
  startOta = b_ota = false;
  step(usb);
  assert(frames.size() == 2 && frames[1] == Bytes({3, 0x22}));
}
'''.replace("@PARSER@", parser).replace("@RECEIVE@", receive)
    with tempfile.TemporaryDirectory() as directory:
        source = Path(directory) / "usb_rx.cpp"
        binary = Path(directory) / "usb_rx.exe"
        source.write_text(harness, encoding="utf-8")
        subprocess.run(["g++", "-std=c++17", "-Wall", "-Wextra", "-Werror", "-I", str(ROOT / "include"),
                        str(source), "-o", str(binary)], check=True)
        subprocess.run([str(binary)], check=True)
    print("USB receive batching, frame boundaries, timeout and OTA isolation passed")


if __name__ == "__main__":
    main()
