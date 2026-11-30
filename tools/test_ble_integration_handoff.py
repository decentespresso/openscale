from pathlib import Path
import shutil
import subprocess
import tempfile

from test_usb_text_actions_contract import block_after


ROOT = Path(__file__).resolve().parents[1]


def test_ble_integration_handoff():
    compiler = shutil.which("g++") or shutil.which("clang++")
    assert compiler, "a host C++ compiler is required"
    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory)
        header = "include/pressensor_ble.h"
        subprocess.run(["git", "apply", f"--include={header}",
                        str(ROOT / "plugins/pressensor/patches/main.patch")], cwd=path, check=True)
        pressensor = (path / header).read_text(encoding="utf-8")
        grinder = (ROOT / "include/grinder_ble_transport.h").read_text(encoding="utf-8")
        automaticScan = block_after(block_after(pressensor, "void pressensorLinkTick()"),
                                    "case PRESSENSOR_LINK_SCAN_WAIT:")
        pickerScan = block_after(pressensor, "uint8_t pressensorBlockingScan()")
        assert automaticScan.index("!grinderBleIdle()") < automaticScan.index("pressensorStartScan()")
        assert automaticScan.index("!pressensorBleIdle()") < automaticScan.index("pressensorStartScan()")
        assert pickerScan.index("!grinderBleIdle()") < pickerScan.index("pressensorLinkStop()")
        assert pickerScan.index("ble_gap_disc_active()") < pickerScan.index("scan->start(")

        declarations = pressensor[pressensor.index("#define PRESSENSOR_SCAN_LIST_MAX"):
                                 pressensor.index("PressensorLink pressensorLink;")]
        source = r'''
#include <cassert>
#include <cstdint>
#include "grinder_ble_transport_state.h"

#define HDS_ENABLE_PRESSENSOR 1
#define HDS_ENABLE_GRINDER 1
constexpr uint16_t BLE_HS_CONN_HANDLE_NONE = 0xffff;
constexpr int BLE_ERR_REM_USER_CONN_TERM = 19;
constexpr int BLE_GAP_ROLE_MASTER = 0, BLE_GAP_ROLE_SLAVE = 1;
enum { BLE_GAP_EVENT_CONNECT, BLE_GAP_EVENT_DISCONNECT, BLE_GAP_EVENT_NOTIFY_RX };
struct ble_addr_t { uint8_t val[6]; uint8_t type; };
struct ble_gap_conn_desc { uint16_t conn_handle; uint8_t role; };
struct ble_gap_event {
  int type;
  struct { int status; uint16_t conn_handle; } connect;
  struct { ble_gap_conn_desc conn; } disconnect;
  struct { uint16_t conn_handle, attr_handle; const void *om; } notify_rx;
};
''' + declarations + r'''
PressensorLink pressensorLink;
GrinderBleTransport grinderBleTransport;
int pressensorMux, grinderBleMux, lockDepth, cancelCount, terminateCount, scanCount;
bool discoveryActive;
unsigned long nowMs = 100;
uint16_t terminateHandle = BLE_HS_CONN_HANDLE_NONE;
uint8_t peerRole = BLE_GAP_ROLE_MASTER;

class BLEDevice { public: static bool getInitialized() { return true; } };
unsigned long millis() { return nowMs; }
void portENTER_CRITICAL(int *) { assert(lockDepth == 0); ++lockDepth; }
void portEXIT_CRITICAL(int *) { assert(lockDepth == 1); --lockDepth; }
bool ble_hs_synced() { return true; }
bool ble_gap_disc_active() { assert(!lockDepth); return discoveryActive; }
int ble_gap_conn_cancel() { assert(!lockDepth); ++cancelCount; return 0; }
int ble_gap_conn_find(uint16_t handle, ble_gap_conn_desc *peer) {
  assert(!lockDepth);
  *peer = {handle, peerRole};
  return 0;
}
int ble_gap_terminate(uint16_t handle, uint8_t reason) {
  assert(!lockDepth && reason == BLE_ERR_REM_USER_CONN_TERM);
  ++terminateCount;
  terminateHandle = handle;
  return 0;
}
int OS_MBUF_PKTLEN(const void *) { return 0; }
int os_mbuf_copydata(const void *, int, int, void *) { return -1; }
float pressensorParseBar(const uint8_t *, size_t) { return 0.0f; }
bool isnan(float) { return false; }
void pressensorStoreBar(float) {}
void pressensorClearBar() {}
bool grinderBleAvailable() { return true; }
void grinderBleSchedule() { ++scanCount; }

uint32_t pressensorGenerationFromArg(void *arg) { @GENERATION@ }
bool grinderBleIdle() { @GRINDER_IDLE@ }
bool pressensorBleIdle() { @PRESSENSOR_IDLE@ }
int pressensorGapEvent(ble_gap_event *event, void *arg) { @GAP@ }
void pressensorDropLink(unsigned long retryDelayMs) { @DROP@ }
void grinderBleSetPhaseLocked(GrinderBlePhase phase) { @GRINDER_PHASE@ }
bool grinderBleStartScan(const char *selectedMac) { @GRINDER_SCAN@ }

void connectEvent(int status, uint16_t handle) {
  ble_gap_event event{};
  event.type = BLE_GAP_EVENT_CONNECT;
  event.connect = {status, handle};
  pressensorGapEvent(&event, reinterpret_cast<void *>(uintptr_t{1}));
}

void disconnectEvent(uint16_t handle) {
  ble_gap_event event{};
  event.type = BLE_GAP_EVENT_DISCONNECT;
  event.disconnect.conn = {handle, BLE_GAP_ROLE_MASTER};
  pressensorGapEvent(&event, reinterpret_cast<void *>(uintptr_t{1}));
}

void beginPendingConnect() {
  pressensorLink = {};
  pressensorLink.generation = 1;
  pressensorLink.state = PRESSENSOR_LINK_CONNECTING;
  pressensorLink.connectPending = true;
  terminateHandle = BLE_HS_CONN_HANDLE_NONE;
}

int main() {
  assert(grinderBleIdle());
  assert(grinderBleStartScan(nullptr) && scanCount == 1);
  assert(!grinderBleIdle());
  grinderBleTransport.phase = GrinderBlePhase::Closing;
  assert(!grinderBleIdle());
  grinderBleTransport.reset();
  discoveryActive = true;
  assert(!grinderBleStartScan(nullptr));
  discoveryActive = false;
  assert(grinderBleIdle());

  beginPendingConnect();
  pressensorDropLink(0);
  assert(cancelCount == 1 && !grinderBleStartScan(nullptr));
  connectEvent(1, BLE_HS_CONN_HANDLE_NONE);
  assert(pressensorBleIdle() && terminateHandle == BLE_HS_CONN_HANDLE_NONE);

  beginPendingConnect();
  pressensorDropLink(0);
  peerRole = BLE_GAP_ROLE_SLAVE;
  connectEvent(0, 7);
  assert(terminateHandle == BLE_HS_CONN_HANDLE_NONE);
  peerRole = BLE_GAP_ROLE_MASTER;
  connectEvent(0, 8);
  assert(cancelCount == 2 && terminateCount == 1 && terminateHandle == 8);
  disconnectEvent(7);
  nowMs += 249;
  assert(!grinderBleStartScan(nullptr) && terminateCount == 1);
  ++nowMs;
  assert(!grinderBleStartScan(nullptr) && terminateCount == 2 && terminateHandle == 8);
  disconnectEvent(8);
  assert(pressensorBleIdle());

  beginPendingConnect();
  connectEvent(0, 9);
  assert(terminateHandle == BLE_HS_CONN_HANDLE_NONE && !grinderBleStartScan(nullptr));
  pressensorDropLink(0);
  assert(cancelCount == 2 && terminateHandle == 9 && !grinderBleStartScan(nullptr));
  disconnectEvent(9);
  assert(grinderBleStartScan(nullptr) && scanCount == 2);
}
'''
        for token, production, signature in (
            ("GENERATION", pressensor, "uint32_t pressensorGenerationFromArg("),
            ("GRINDER_IDLE", grinder, "bool grinderBleIdle()"),
            ("PRESSENSOR_IDLE", pressensor, "bool pressensorBleIdle()"),
            ("GAP", pressensor, "int pressensorGapEvent("),
            ("DROP", pressensor, "void pressensorDropLink("),
            ("GRINDER_PHASE", grinder, "void grinderBleSetPhaseLocked("),
            ("GRINDER_SCAN", grinder, "bool grinderBleStartScan("),
        ):
            source = source.replace(f"@{token}@", block_after(production, signature))
        cpp, executable = path / "handoff.cpp", path / "handoff.exe"
        cpp.write_text(source, encoding="utf-8")
        subprocess.run([compiler, "-std=c++11", "-Wall", "-Wextra", "-Werror", "-I", str(ROOT / "include"),
                        str(cpp), "-o", str(executable)], check=True)
        subprocess.run([str(executable)], check=True)


if __name__ == "__main__":
    test_ble_integration_handoff()
    print("BLE integration handoff tests passed")
