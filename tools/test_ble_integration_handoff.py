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
        files = ("include/pressensor_ble.h", "include/pressensor_picker_ble.h", "include/pressensor_runtime.h",
                 "include/parameter.h", "include/menu.h", "src/hds.ino")
        for file in files:
            if (ROOT / file).is_file():
                (path / file).parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / file, path / file)
        subprocess.run(["git", "apply", *(f"--include={file}" for file in files),
                        str(ROOT / "plugins/pressensor/patches/main.patch")], cwd=path, check=True)
        pressensor = (path / "include/pressensor_ble.h").read_text(encoding="utf-8")
        pickerBle = (path / "include/pressensor_picker_ble.h").read_text(encoding="utf-8")
        runtime = (path / "include/pressensor_runtime.h").read_text(encoding="utf-8")
        parameter = (path / "include/parameter.h").read_text(encoding="utf-8")
        menu = (path / "include/menu.h").read_text(encoding="utf-8")
        grinder = (ROOT / "include/grinder_ble_transport.h").read_text(encoding="utf-8")
        hdsLoop = block_after((path / "src/hds.ino").read_text(encoding="utf-8"), "void loop()")
        assert hdsLoop.index("pressensorBleTick();") < hdsLoop.index("if (b_menu)")
        runtimeTick = block_after(runtime, "void pressensorRuntimeTick(")
        assert runtimeTick.index("pressensorSensorPicker != PressensorSensorPicker::Idle") < runtimeTick.index(
            "pressensorApplyLinkTarget()")
        automaticScan = block_after(block_after(pressensor, "void pressensorLinkTick()"),
                                    "case PRESSENSOR_LINK_SCAN_WAIT:")
        assert automaticScan.index("!grinderBleIdle()") < automaticScan.index("pressensorStartScan()")
        assert automaticScan.index("!pressensorBleIdle()") < automaticScan.index("pressensorStartScan()")

        declarations = pressensor[pressensor.index("#define PRESSENSOR_SCAN_SECONDS"):
                                 pressensor.index("PressensorLink pressensorLink;")]
        pickerStart = parameter.index("enum class PressensorSensorPicker")
        pickerDeclarations = parameter[pickerStart:parameter.index("#endif", pickerStart)]
        source = r'''
#include <cassert>
#include <cstdint>
#include <cstring>
#include "grinder_ble_transport_state.h"

#define HDS_ENABLE_PRESSENSOR 1
#define HDS_ENABLE_GRINDER 1
constexpr uint16_t BLE_HS_CONN_HANDLE_NONE = 0xffff;
constexpr int BLE_ERR_REM_USER_CONN_TERM = 19;
constexpr int BLE_HS_EBUSY = 15, BLE_HS_ENOTCONN = 7;
constexpr int BLE_GAP_ROLE_MASTER = 0, BLE_GAP_ROLE_SLAVE = 1;
enum { BLE_GAP_EVENT_CONNECT, BLE_GAP_EVENT_DISCONNECT, BLE_GAP_EVENT_NOTIFY_RX };
struct ble_npl_event { void (*event)(ble_npl_event *); };
struct ble_npl_eventq {};
struct ble_addr_t { uint8_t val[6]; uint8_t type; };
struct ble_gap_conn_desc { uint16_t conn_handle; uint8_t role; };
struct ble_gap_event {
  int type;
  struct { int status; uint16_t conn_handle; } connect;
  struct { ble_gap_conn_desc conn; } disconnect;
  struct { uint16_t conn_handle, attr_handle; const void *om; } notify_rx;
};
''' + declarations + pickerDeclarations + r'''
PressensorLink pressensorLink;
GrinderBleTransport grinderBleTransport;
int pressensorMux, grinderBleMux, lockDepth, cancelCount, terminateCount, scanCount;
int terminateResult, pickerAttempts, reconnectCount;
bool discoveryActive, menuFrameDirty, pickerScanAccepted = true;
const char *actionMessage;
unsigned long nowMs = 100;
uint16_t terminateHandle = BLE_HS_CONN_HANDLE_NONE;
uint8_t peerRole = BLE_GAP_ROLE_MASTER;
ble_npl_event *hostEvent;

struct BLEScan {
  void stop() { discoveryActive = false; }
  void clearResults() {}
};
struct BLEDevice {
  static bool getInitialized() { return true; }
  static BLEScan *getScan() {
    static BLEScan scan;
    return &scan;
  }
};
unsigned long millis() { return nowMs; }
void portENTER_CRITICAL(int *) { assert(lockDepth == 0); ++lockDepth; }
void portEXIT_CRITICAL(int *) { assert(lockDepth == 1); --lockDepth; }
ble_npl_eventq *nimble_port_get_dflt_eventq() {
  static ble_npl_eventq queue;
  return &queue;
}
void ble_npl_event_init(ble_npl_event *event, void (*callback)(ble_npl_event *), void *) {
  event->event = callback;
}
void ble_npl_eventq_put(ble_npl_eventq *, ble_npl_event *event) {
  assert(!lockDepth && (!hostEvent || hostEvent == event));
  hostEvent = event;
}
void serviceHost() {
  if (!hostEvent) return;
  auto *event = hostEvent;
  hostEvent = nullptr;
  event->event(event);
}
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
  return terminateResult;
}
int OS_MBUF_PKTLEN(const void *) { return 0; }
int os_mbuf_copydata(const void *, int, int, void *) { return -1; }
float pressensorParseBar(const uint8_t *, size_t) { return 0.0f; }
bool isnan(float) { return false; }
void pressensorStoreBar(float) {}
void pressensorClearBar() {}
bool grinderBleAvailable() { return true; }
void grinderBleSchedule() { ++scanCount; }
bool pressensorActive() { return true; }
void pressensorApplyLinkTarget() { ++reconnectCount; }
void pressensorSetActionMessage(const char *text, const char * = nullptr) { actionMessage = text; }
void invalidateMenuFrame() { menuFrameDirty = true; }
void pressensorDrawSensorList(uint8_t) {}
void refreshOLED(const char *, const char *) {}
bool pressensorStartScan(bool picker) {
  assert(picker && !lockDepth && !discoveryActive);
  ++pickerAttempts;
  if (!pickerScanAccepted) return false;
  pressensorLink.scanListCount = 0;
  pressensorLink.scanActive = true;
  discoveryActive = true;
  return true;
}

uint32_t pressensorGenerationFromArg(void *arg) { @GENERATION@ }
bool grinderBleIdle() { @GRINDER_IDLE@ }
bool pressensorBleIdle() { @PRESSENSOR_IDLE@ }
void pressensorTerminateOnHost(uint16_t handle) { @TERMINATE@ }
void pressensorCloseOnHost(ble_npl_event *event) { (void)event; @CLOSE@ }
void pressensorScheduleClose() { @SCHEDULE@ }
void pressensorBleTick() { @TICK@ }
int pressensorGapEvent(ble_gap_event *event, void *arg) { @GAP@ }
void pressensorDropLink(unsigned long retryDelayMs) { @DROP@ }
void pressensorLinkStop() { @LINK_STOP@ }
bool pressensorStartPickerScan() { @PICKER_START@ }
bool pressensorPickerScanActive() { @PICKER_ACTIVE@ }
uint8_t pressensorFinishPickerScan() { @PICKER_FINISH@ }
void pressensorSelectSensorMenu() { @PICKER_SELECT@ }
void pressensorCancelSensorSelection() { @PICKER_CANCEL@ }
bool pressensorRenderSensorSelection() { @PICKER_RENDER@ }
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

void testPicker() {
  grinderBleTransport.reset();
  beginPendingConnect();
  pressensorSelectSensorMenu();
  assert(pressensorSensorPicker == PressensorSensorPicker::Disconnecting);
  assert(pressensorRenderSensorSelection() && pickerAttempts == 0 && !actionMessage);
  serviceHost();
  assert(pressensorRenderSensorSelection() && pickerAttempts == 0 && reconnectCount == 0);

  connectEvent(1, BLE_HS_CONN_HANDLE_NONE);
  grinderBleTransport.phase = GrinderBlePhase::Connecting;
  assert(pressensorRenderSensorSelection() && pickerAttempts == 0 && !actionMessage);
  grinderBleTransport.reset();
  pickerScanAccepted = false;
  assert(pressensorRenderSensorSelection() && pickerAttempts == 1 && !actionMessage);
  pickerScanAccepted = true;
  assert(pressensorRenderSensorSelection() && pickerAttempts == 2 && discoveryActive);
  assert(pressensorSensorPicker == PressensorSensorPicker::Scanning);
  pressensorLink.scanActive = false;
  discoveryActive = false;
  assert(!pressensorRenderSensorSelection() && reconnectCount == 1);
  assert(std::strcmp(actionMessage, "No Sensor Found") == 0);

  beginPendingConnect();
  actionMessage = nullptr;
  pressensorSelectSensorMenu();
  serviceHost();
  nowMs += 1000;
  assert(!pressensorRenderSensorSelection() && reconnectCount == 2 && pickerAttempts == 2);
  assert(std::strcmp(actionMessage, "BLE Busy") == 0);
  connectEvent(1, BLE_HS_CONN_HANDLE_NONE);

  beginPendingConnect();
  pressensorSelectSensorMenu();
  pressensorCancelSensorSelection();
  serviceHost();
  connectEvent(1, BLE_HS_CONN_HANDLE_NONE);
  assert(!pressensorRenderSensorSelection() && reconnectCount == 3 && pickerAttempts == 2);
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
  assert(cancelCount == 0 && !grinderBleStartScan(nullptr));
  serviceHost();
  assert(cancelCount == 1 && !grinderBleStartScan(nullptr));
  connectEvent(1, BLE_HS_CONN_HANDLE_NONE);
  assert(pressensorBleIdle() && terminateHandle == BLE_HS_CONN_HANDLE_NONE);

  beginPendingConnect();
  pressensorDropLink(0);
  serviceHost();
  peerRole = BLE_GAP_ROLE_SLAVE;
  connectEvent(0, 7);
  assert(terminateHandle == BLE_HS_CONN_HANDLE_NONE);
  peerRole = BLE_GAP_ROLE_MASTER;
  connectEvent(0, 8);
  assert(cancelCount == 2 && terminateCount == 1 && terminateHandle == 8);
  disconnectEvent(7);
  nowMs += 249;
  pressensorBleTick();
  serviceHost();
  assert(!grinderBleStartScan(nullptr) && terminateCount == 1);
  ++nowMs;
  pressensorBleTick();
  serviceHost();
  assert(!grinderBleStartScan(nullptr) && terminateCount == 2 && terminateHandle == 8);
  disconnectEvent(8);
  assert(pressensorBleIdle());

  beginPendingConnect();
  connectEvent(0, 9);
  assert(terminateHandle == BLE_HS_CONN_HANDLE_NONE && !grinderBleStartScan(nullptr));
  terminateResult = BLE_HS_EBUSY;
  pressensorLinkStop();
  serviceHost();
  assert(cancelCount == 2 && terminateHandle == 9 && !grinderBleStartScan(nullptr));
  assert(pressensorLink.state == PRESSENSOR_LINK_OFF);
  const int initialAttempts = terminateCount;
  assert(!pressensorBleIdle() && !hostEvent);
  nowMs += 250;
  terminateResult = BLE_HS_ENOTCONN;
  pressensorBleTick();
  serviceHost();
  assert(terminateCount == initialAttempts + 1 && terminateHandle == 9);
  assert(pressensorBleIdle());
  assert(grinderBleStartScan(nullptr) && scanCount == 2);
  testPicker();
}
'''
        for token, production, signature in (
            ("GENERATION", pressensor, "uint32_t pressensorGenerationFromArg("),
            ("GRINDER_IDLE", grinder, "bool grinderBleIdle()"),
            ("PRESSENSOR_IDLE", pressensor, "bool pressensorBleIdle()"),
            ("TERMINATE", pressensor, "void pressensorTerminateOnHost("),
            ("CLOSE", pressensor, "void pressensorCloseOnHost("),
            ("SCHEDULE", pressensor, "void pressensorScheduleClose()"),
            ("TICK", pressensor, "void pressensorBleTick()"),
            ("GAP", pressensor, "int pressensorGapEvent("),
            ("DROP", pressensor, "void pressensorDropLink("),
            ("LINK_STOP", pressensor, "void pressensorLinkStop()"),
            ("PICKER_START", pickerBle, "bool pressensorStartPickerScan()"),
            ("PICKER_ACTIVE", pickerBle, "bool pressensorPickerScanActive()"),
            ("PICKER_FINISH", pickerBle, "uint8_t pressensorFinishPickerScan()"),
            ("PICKER_SELECT", menu, "void pressensorSelectSensorMenu() {"),
            ("PICKER_CANCEL", menu, "void pressensorCancelSensorSelection() {"),
            ("PICKER_RENDER", menu, "bool pressensorRenderSensorSelection()"),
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
