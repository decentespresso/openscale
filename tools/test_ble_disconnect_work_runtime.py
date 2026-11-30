import os
from pathlib import Path
import shutil
import subprocess
import tempfile

from test_usb_text_actions_contract import block_after


ROOT = Path(__file__).resolve().parents[1]


def main():
    ble = (ROOT / "include/ble.h").read_text(encoding="utf-8")
    firmware = (ROOT / "src/hds.ino").read_text(encoding="utf-8")
    loop = block_after(firmware, "void loop() {")
    assert loop.index("pureScale();") < loop.index("processBleDisconnectWork();") < loop.index("waitForEnergyMainLoopWork();")
    harness = r'''
#include <cassert>
#include <cstdint>
#include <initializer_list>

#define BUZZER
constexpr uint32_t WSP_DISPLAY_RESTORE = 1u << 15;
constexpr int KEY_BEEP = 1;
bool b_ota, b_ble_enabled = true, b_beep, inCallback, locked;
volatile bool bleDisconnectWorkPending;
int bleFff4Mux, starts, reads, wakeRequests;
uint16_t connId = 7;
bool deviceConnected = true;
enum { DISCONNECTED, CONNECTED } bleState = CONNECTED;
struct ble_gap_conn_desc { uint16_t conn_handle; };
struct BLEDevice { static bool getInitialized() { return true; } };
struct Advertising {
  void start() { assert(!inCallback && !locked); ++starts; }
} advertising;
Advertising *pAdvertising = &advertising;

void portENTER_CRITICAL(int*) { assert(!locked); locked = true; }
void portEXIT_CRITICAL(int*) { assert(locked); locked = false; }
bool bleHasLiveClient() { return connId != 0xFFFF; }
void setBleFff4Connection(uint16_t connection, uint16_t) { connId = connection; }
bool clearBleFff4Connection(uint16_t connection) {
  if (connection != connId) return false;
  connId = 0xFFFF;
  return true;
}
bool storageGetInt(int, int) { assert(!inCallback && !locked); ++reads; return true; }
void remoteQueuePending(uint32_t bits) {
  assert(inCallback && !locked && bleDisconnectWorkPending && bits == WSP_DISPLAY_RESTORE);
  ++wakeRequests;
}

void queueBleDisconnectWork() { @QUEUE@ }
void restoreDisplayAfterBleDisconnect() { @RESTORE@ }
void processBleDisconnectWork() { @WORK@ }
void nimbleDisconnect(ble_gap_conn_desc *desc) { @NIMBLE@ }
void bluedroidDisconnect() { @BLUEDROID@ }

int main() {
  ble_gap_conn_desc stale{8}, current{7};
  inCallback = true;
  nimbleDisconnect(nullptr);
  nimbleDisconnect(&stale);
  assert(bleHasLiveClient() && !bleDisconnectWorkPending && wakeRequests == 0);
  for (bool nimble : {true, false}) {
    const auto disconnect = [&] { nimble ? nimbleDisconnect(&current) : bluedroidDisconnect(); };
    for (bool ota : {true, false}) {
      connId = 7;
      b_ota = ota;
      starts = reads = wakeRequests = 0;
      b_beep = false;
      inCallback = true;
      disconnect();
      assert(!deviceConnected && bleState == DISCONNECTED && !bleHasLiveClient());
      assert(bleDisconnectWorkPending == !ota && wakeRequests == !ota);
      assert(starts == 0 && reads == 0);
      inCallback = false;
      processBleDisconnectWork();
      processBleDisconnectWork();
      assert(!bleDisconnectWorkPending && starts == !ota && reads == !ota && b_beep == !ota);
    }
  }
  connId = 7;
  inCallback = true;
  nimbleDisconnect(&current);
  inCallback = false;
  connId = current.conn_handle;
  processBleDisconnectWork();
  assert(!bleDisconnectWorkPending && starts == 1 && reads == 1);
}
'''
    for token, marker in (
        ("QUEUE", "void queueBleDisconnectWork("),
        ("RESTORE", "void restoreDisplayAfterBleDisconnect("),
        ("WORK", "void processBleDisconnectWork("),
        ("NIMBLE", "void onDisconnect(BLEServer *, ble_gap_conn_desc *desc)"),
        ("BLUEDROID", "void onDisconnect(BLEServer *)"),
    ):
        harness = harness.replace(f"@{token}@", block_after(ble, marker))
    compiler = os.environ.get("CXX") or shutil.which("g++") or shutil.which("clang++")
    assert compiler, "a host C++ compiler is required"
    with tempfile.TemporaryDirectory(prefix="hds-ble-disconnect-") as directory:
        cpp = Path(directory) / "ble_disconnect.cpp"
        exe = Path(directory) / "ble_disconnect.exe"
        cpp.write_text(harness, encoding="utf-8")
        subprocess.run([compiler, "-std=c++17", "-Wall", "-Wextra", "-Werror", str(cpp), "-o", str(exe)], check=True)
        subprocess.run([str(exe)], check=True)
    print("BLE disconnect queues loop work without blocking either host callback")


if __name__ == "__main__":
    main()
