from pathlib import Path
import shutil
import subprocess
import tempfile

from firmware_host import runCpp
from test_usb_text_actions_contract import block_after


ROOT = Path(__file__).resolve().parents[1]


def test_grinder_stop_supersedes_staged_start():
    transport = (ROOT / "include/grinder_ble_transport.h").read_text(encoding="utf-8")
    start = transport.index("enum class GrinderBleSendResult")
    dispatch = transport[start:transport.index("static void grinderBleSchedule()", start)]
    runCpp(
        r"""
        #include <cassert>
        #include <string>
        #include <utility>
        #include <vector>
        #include "grinder_ble_transport_state.h"

        GrinderBleTransport grinderBleTransport;
        int grinderBleMux;
        bool locked, stopWillClose, writeFails;
        void (*afterUnlock)() = nullptr;
        void (*afterWrite)() = nullptr;
        std::vector<std::string> writes;
        std::vector<size_t> closeAfterWrites;
        struct ble_npl_event {};
        void portENTER_CRITICAL(int *) { assert(!locked); locked = true; }
        void portEXIT_CRITICAL(int *) {
          assert(locked);
          locked = false;
          if (auto hook = std::exchange(afterUnlock, nullptr)) hook();
        }
        void grinderBleStartScanOnHost() { assert(false); }
        void grinderBleCloseOnHost() {
          assert(!locked);
          closeAfterWrites.push_back(writes.size());
        }
        int ble_gattc_write_no_rsp_flat(uint16_t handle, uint16_t attr, const void *data, size_t count) {
          assert(!locked && handle == 42 && attr == 10 && count >= 2 && count <= 20);
          writes.emplace_back(static_cast<const char *>(data) + 1, count - 1);
          if (auto hook = std::exchange(afterWrite, nullptr)) hook();
          return writeFails ? 1 : 0;
        }
        """,
        dispatch,
        r"""
        void setupCommand(const char *data = "ON\n", size_t size = 3) {
          grinderBleTransport = {};
          grinderBleTransport.phase = GrinderBlePhase::Ready;
          grinderBleTransport.handle = 42;
          grinderBleTransport.commandHandle = 10;
          assert(grinderBleTransport.queueCommand(data, size, 1));
          writes.clear();
          closeAfterWrites.clear();
          writeFails = false;
        }

        int main() {
          setupCommand();
          grinderBleDriveOnHost(nullptr);
          assert((writes == std::vector<std::string>{"ON\n"}) && closeAfterWrites.empty());

          setupCommand();
          writeFails = true;
          grinderBleDriveOnHost(nullptr);
          assert((closeAfterWrites == std::vector<size_t>{1}));

          for (const bool close : {false, true}) {
            setupCommand();
            stopWillClose = close;
            afterUnlock = [] {
              assert(!locked && grinderBleTransport.queueCommand("!", 1, 2));
              grinderBleTransport.closeRequested = stopWillClose;
            };
            grinderBleDriveOnHost(nullptr);
            assert(writes.empty() && closeAfterWrites.empty());
            grinderBleDriveOnHost(nullptr);
            assert((writes == std::vector<std::string>{"!"}));
            if (close) assert((closeAfterWrites == std::vector<size_t>{1}));
            else assert(closeAfterWrites.empty());
          }

          setupCommand();
          afterUnlock = [] { grinderBleTransport.closeRequested = true; };
          grinderBleDriveOnHost(nullptr);
          assert(writes.empty());
          grinderBleDriveOnHost(nullptr);
          assert((closeAfterWrites == std::vector<size_t>{0}));

          constexpr char hello[] = "HELLO 00:11:22:33:44:55\n";
          setupCommand(hello, sizeof(hello) - 1);
          afterWrite = [] {
            assert(grinderBleTransport.queueCommand("OFF\n", 4, 2));
            grinderBleTransport.closeRequested = true;
          };
          grinderBleDriveOnHost(nullptr);
          assert((writes == std::vector<std::string>{std::string(hello, grinderBleFragmentSize)}));
          assert(closeAfterWrites.empty());
          grinderBleDriveOnHost(nullptr);
          assert(writes.size() == 2 && writes.back() == "OFF\n");
          assert((closeAfterWrites == std::vector<size_t>{2}));
        }
        """,
        standard="c++20",
    )


def test_grinder_ble_transport():
    compiler = shutil.which("g++") or shutil.which("clang++")
    assert compiler, "a host C++ compiler is required"
    source = r'''
#include <cassert>
#include "grinder_ble_transport_state.h"

GrinderBleTransport grinderBleTransport;
int grinderBleMux = 0;
bool scheduled = false;
bool advancePhaseOnLock = true;
unsigned long clockMs = 100;
constexpr unsigned long grinderBlePhaseTimeoutMs = 6000;
constexpr unsigned long grinderBleCloseRetryMs = 250;

unsigned long millis() { return clockMs; }
void portENTER_CRITICAL(int *) {
  if (advancePhaseOnLock) grinderBleTransport.phaseAt = ++clockMs;
}
void portEXIT_CRITICAL(int *) {}
void grinderBleSchedule() { scheduled = true; }
void grinderBleTick() { @TICK@ }

int main() {
  grinderBleTransport.phase = GrinderBlePhase::Scanning;
  grinderBleTick();
  assert(!grinderBleTransport.closeRequested && !scheduled);
  advancePhaseOnLock = false;
  clockMs += grinderBlePhaseTimeoutMs;
  grinderBleTick();
  assert(grinderBleTransport.closeRequested && scheduled);

  constexpr uint8_t advertisement[] = {0xff, 0xff, 0x01, 0x2b, 0x30, 0x45, 0xfe, 0x00};
  char mac[18];
  assert(grinderBleAdvertisedMac(advertisement, sizeof(advertisement), mac));
  assert(strcmp(mac, "01:2B:30:45:FE:00") == 0);
  assert(!grinderBleAdvertisedMac(advertisement, sizeof(advertisement) - 1, mac));

  GrinderBleTransport link{};
  link.phase = GrinderBlePhase::Subscribe;
  link.handle = 12;
  assert(link.current(0, 12));
  assert(!link.current(0, 13));
  assert(!link.queueCommand("ON\n", 3, 1));
  const uint8_t busy[] = {0, 'B', 'U', 'S', 'Y', '\n'};
  assert(link.queueReply(busy, sizeof(busy)));
  uint8_t id = 255;
  char output[19];
  assert(link.readReply(&id, output, sizeof(output)) == 0);
  link.phase = GrinderBlePhase::Ready;
  assert(link.queueCommand("HELLO 01:2B:30:45:FE:00\n", 24, 1));
  assert(link.readReply(&id, output, sizeof(output)) == 5);
  assert(id == 0 && memcmp(output, "BUSY\n", 5) == 0);
  assert(!link.queueCommand("PING\n", 5, 2));
  assert(link.queueCommand("!", 1, 3));
  assert(link.command.id == 3 && link.command.size == 1 && link.command.bytes[0] == '!');
  assert(!link.queueCommand("!", 1, 0));
  const uint8_t invalid[] = {3, 'O', 0, '\n'};
  assert(!link.queueReply(invalid, sizeof(invalid)));
  for (uint8_t i = 1; i <= grinderBleReplyLimit; ++i) {
    const uint8_t reply[] = {i, 'O', 'K', '\n'};
    assert(link.queueReply(reply, sizeof(reply)));
  }
  assert(!link.queueReply(busy, sizeof(busy)));
  for (uint8_t i = 1; i <= grinderBleReplyLimit; ++i) {
    assert(link.readReply(&id, output, sizeof(output)) == 3);
    assert(id == i && memcmp(output, "OK\n", 3) == 0);
  }
  assert(link.queueReply(busy, sizeof(busy)));
  link.closeRequested = true;
  assert(link.readReply(&id, output, sizeof(output)) == 0);
  assert(!link.queueCommand("ON\n", 3, 4));
  const auto emergency = link.takeCommand();
  assert(emergency.id == 3 && emergency.size == 1 && emergency.bytes[0] == '!');
  assert(link.takeCommand().size == 0);
  link.reset();
  link.phase = GrinderBlePhase::Ready;
  link.handle = 12;
  assert(!link.current(0, 12));
  assert(link.readReply(&id, output, sizeof(output)) == 0);
  assert(link.queueCommand("ON\n", 3, 1));
  link.closeRequested = true;
  assert(link.takeCommand().size == 0);
}
'''.replace("@TICK@", block_after((ROOT / "include/grinder_ble_transport.h").read_text(encoding="utf-8"),
                               "static void grinderBleTick()"))
    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory)
        cpp, executable = path / "test.cpp", path / "test.exe"
        cpp.write_text(source, encoding="utf-8")
        subprocess.run([compiler, "-std=c++11", "-Wall", "-Wextra", "-Werror", "-I", str(ROOT / "include"),
                        str(cpp), "-o", str(executable)], check=True)
        subprocess.run([str(executable)], check=True)


if __name__ == "__main__":
    test_grinder_ble_transport()
    test_grinder_stop_supersedes_staged_start()
    print("grinder BLE transport and staged command stop-priority tests passed")
