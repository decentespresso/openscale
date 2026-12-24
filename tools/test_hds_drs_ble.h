#pragma once

#include "hds_drs_wire.h"

DrsWire::Session drsSession;
unsigned long drsLastFrame;
uint8_t drsFrameId, drsGuideBrewChoice, drsInbox[DrsWire::maxWrite], drsInboxSize;
volatile std::atomic<uint16_t> connId{9};
volatile uint16_t drsSubscriber = 0xffff;
constexpr uint8_t BLE_GAP_ROLE_SLAVE = 1;
struct BLECharacteristic {};
struct ble_gap_conn_desc { uint16_t conn_handle; uint8_t role; };
void onSubscribe(BLECharacteristic *, ble_gap_conn_desc *, uint16_t);
uint32_t drsInboxGeneration, bleFff4ConnectionGeneration, drsSubscription, drsActiveSubscription;
struct { uint32_t bootId = 123; } drsGuideTransferShared;
struct Characteristic { uint16_t getHandle() const { return 42; } } characteristic;
auto *drsCharacteristic = &characteristic;
int sent, sendError;
int processed, replies;
constexpr int BLE_HS_EAGAIN = 1, BLE_HS_ENOMEM = 6, BLE_HS_EBUSY = 15;
constexpr unsigned long WEBSOCKET_2HZ_NOTIFY_INTERVAL_MS = 500, WEIGHT_BASE_INTERVAL_MS = 100;
bool waitingForReply;
bool failAllocation;
uint8_t payload[68];
uint16_t linkMtu = 23;
int wholeFrames;
bool rejectWhole;

uint16_t ble_att_mtu(uint16_t handle) {
  assert(handle == connId);
  return linkMtu;
}

const uint8_t *ble_hs_mbuf_from_flat(const uint8_t *data, uint16_t size) {
  assert(size == (data[0] == 130 ? 70 : data[0] == 129 ? 20 : 7));
  return failAllocation ? nullptr : data;
}

int ble_gatts_notify_custom(uint16_t handle, uint16_t attribute, const uint8_t *data) {
  assert(handle == 9 && attribute == 42);
  if (data[0] == 130) {
    assert(!waitingForReply && data[1] == drsFrameId && linkMtu >= 73);
    if (rejectWhole) return 4;
    ++wholeFrames;
    memcpy(payload, data + 2, sizeof(payload));
  } else if (data[0] == 129) {
    assert(!waitingForReply);
    assert(data[1] == drsFrameId && data[2] < 4);
    memcpy(payload + 17 * data[2], data + 3, 17);
  } else {
    const uint8_t ack[] = {1, 128, 5, 0, 0, 0, 2};
    assert(!memcmp(data, ack, sizeof(ack)));
    if (!sendError) {
      ++replies;
      waitingForReply = false;
    }
  }
  ++sent;
  return sendError;
}

DrsWire::Error drsHandlePacket(const uint8_t *, size_t, unsigned long now) {
  ++processed;
  drsSession.heartbeat = now;
  return DrsWire::Ok;
}

inline void serviceDrsBle();
inline bool drsWebsocketWeightDue(unsigned long tick, unsigned long interval);

void testDrsSubscription() {
  ble_gap_conn_desc peer{8, BLE_GAP_ROLE_SLAVE};
  drsInboxSize = 1;
  const auto initial = drsSubscription;
  onSubscribe(nullptr, nullptr, 1);
  onSubscribe(nullptr, &peer, 1);
  peer = {9, 0};
  onSubscribe(nullptr, &peer, 1);
  assert(drsSubscriber == 0xffff && drsInboxSize == 1 && drsSubscription == initial);
  peer.role = BLE_GAP_ROLE_SLAVE;
  onSubscribe(nullptr, &peer, 1);
  assert(drsSubscriber == 9 && !drsInboxSize && drsSubscription == initial + 1);
  drsInboxSize = 1;
  onSubscribe(nullptr, &peer, 0);
  assert(drsSubscriber == 0xffff && !drsInboxSize && drsSubscription == initial + 2);
}

void testDrsWholeFrames() {
  uint8_t chunk[DrsWire::maxWrite + 1] = {1, DrsWire::Chunk, 1, 1, 0};
  assert(DrsWire::valid(chunk, 70) && !DrsWire::valid(chunk, 71));
  assert(!DrsWire::valid(chunk, DrsWire::header));
  uint8_t preset[11] = {1, DrsWire::Preset, 1, 0, 0, 1};
  assert(DrsWire::valid(preset, 10) && !DrsWire::valid(preset, 9) && !DrsWire::valid(preset, 11));
  preset[5] = 0;
  assert(!DrsWire::valid(preset, 10));
  drsApiBle = true;
  drsInboxGeneration = bleFff4ConnectionGeneration;
  drsSession.active = true;
  drsSession.heartbeat = clockMs;
  auto checkFrame = [](uint16_t mtu, bool whole) {
    linkMtu = mtu;
    drsLastFrame = clockMs - 100;
    drsInboxSize = 5;
    const int before = sent, count = wholeFrames;
    waitingForReply = true;
    serviceDrsBle();
    assert(sent - before == (whole ? 2 : 5));
    assert(wholeFrames - count == int(whole));
  };
  checkFrame(23, false);
  uint8_t fragmented[68];
  memcpy(fragmented, payload, sizeof(fragmented));
  checkFrame(72, false);
  drsFrameId = 255;
  checkFrame(73, true);
  assert(!drsFrameId && !memcmp(payload, fragmented, sizeof(fragmented)));
  checkFrame(256, true);
  rejectWhole = true;
  checkFrame(256, false);
  rejectWhole = false;
  checkFrame(256, false);
  ++bleFff4ConnectionGeneration;
  clockMs += 100;
  serviceDrsBle();
  assert(!drsSession.active && wholeFrames == 2);
  drsInboxGeneration = bleFff4ConnectionGeneration;
  drsSession.active = true;
  drsSession.heartbeat = clockMs;
  checkFrame(256, true);
}

void testDrsPriority() {
  drsInboxGeneration = bleFff4ConnectionGeneration;
  for (const auto interval : {100UL, 200UL, 500UL}) {
    int broadcasts = 0;
    for (unsigned long tick = 1; tick <= 50; ++tick) broadcasts += drsWebsocketWeightDue(tick, interval);
    assert(broadcasts == 10);
  }
  for (const int failure : {BLE_HS_EAGAIN, BLE_HS_ENOMEM, BLE_HS_EBUSY, 0}) {
    const int commands = processed, accepted = replies;
    const uint8_t frame = drsFrameId;
    waitingForReply = true;
    sendError = failure;
    failAllocation = !failure;
    drsInboxSize = 5;
    clockMs += 100;
    serviceDrsBle();
    assert(!drsWebsocketWeightDue(10, 100));
    sendError = 0;
    failAllocation = false;
    clockMs += 19;
    serviceDrsBle();
    assert(drsFrameId == frame && accepted == replies);
    ++clockMs;
    serviceDrsBle();
    assert(processed == commands + 1 && replies == accepted + 1 && drsFrameId == frame + 1);
    assert(drsWebsocketWeightDue(10, 100) && !drsWebsocketWeightDue(11, 100));
  }
  const int accepted = replies;
  sendError = BLE_HS_EBUSY;
  drsInboxSize = 5;
  serviceDrsBle();
  sendError = 0;
  clockMs += 150;
  serviceDrsBle();
  assert(replies == accepted && drsWebsocketWeightDue(10, 100));
  sendError = 7;
  drsInboxSize = 5;
  serviceDrsBle();
  sendError = 0;
  clockMs += 20;
  serviceDrsBle();
  assert(replies == accepted);
  failAllocation = true;
  drsInboxSize = 5;
  serviceDrsBle();
  failAllocation = false;
  ++drsSubscription;
  clockMs += 20;
  serviceDrsBle();
  assert(!drsSession.active && replies == accepted && drsWebsocketWeightDue(11, 100));
  drsSession.active = true;
  drsSession.heartbeat = clockMs;
  assert(!drsWebsocketWeightDue(11, 100));
  sendError = BLE_HS_ENOMEM;
  drsInboxSize = 5;
  serviceDrsBle();
  sendError = 0;
  ++bleFff4ConnectionGeneration;
  clockMs += 20;
  serviceDrsBle();
  assert(replies == accepted && drsWebsocketWeightDue(11, 100));
  drsSession.active = true;
  drsSession.heartbeat = clockMs;
  clockMs += 5000;
  assert(drsWebsocketWeightDue(11, 100) && !drsWebsocketWeightDue(11, 200));
  assert(drsWebsocketWeightDue(12, 200));
}

void testBleDiagnostics() {
  millisStep = 0;
  clockMs = 10000;
  drsApiBle = true;
  serviceDrsBle();
  assert(!sent);
  drsSubscriber = connId;
  serviceDrsBle();
  assert(!sent);
  drsSession.heartbeat = clockMs;
  drsSession.active = true;
  serviceDrsBle();
  assert(sent == 4);
  clockMs += 100;
  serviceDrsBle();
  assert(sent == 8);
  assert((payload[59] & 16) && payload[67] == DrsWire::fastTransfer);
  assert(!payload[52] && !payload[53]);

  for (auto *blocked : {&b_adc_recovery_active, &scaleSignal.invalid, &b_bootTare}) {
    *blocked = true;
    clockMs += 100;
    serviceDrsBle();
    assert(sent == 8 && drsSession.active);
    *blocked = false;
  }
  serviceDrsBle();
  assert(sent == 12);
  failAllocation = true;
  clockMs += 100;
  serviceDrsBle();
  assert(sent == 12);
  failAllocation = false;
  sendError = 1;
  drsInbox[0] = 1;
  drsInbox[1] = 2;
  drsInbox[2] = 5;
  drsInboxSize = 5;
  serviceDrsBle();
  assert(sent == 13);
  for (int i = 0; i < 260; ++i) {
    drsInboxSize = 5;
    serviceDrsBle();
  }
  sendError = 0;
  clockMs += 1300;
  serviceDrsBle();
  clockMs += 100;
  serviceDrsBle();
  assert(payload[52] == 255 && payload[53] == 1);
  ++bleFff4ConnectionGeneration;
  clockMs += 100;
  serviceDrsBle();
  assert(!drsSession.active);
  drsSession.active = true;
  drsSession.heartbeat = clockMs;
  serviceDrsBle();
  assert(payload[67] == DrsWire::fastTransfer && payload[52] == 255 && payload[53] == 1);
  testDrsPriority();
  drsApiBle = false;
  const int before = sent;
  clockMs += 2000;
  serviceDrsBle();
  assert(sent == before);
  testDrsWholeFrames();
}
