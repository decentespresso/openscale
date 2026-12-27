#pragma once

#include "hds_drs_guide_http.h"

class DrsCallbacks : public BLECharacteristicCallbacks {
  void onRead(BLECharacteristic *c) override {
    uint8_t info[20] = {DrsWire::version, uint8_t(drsApiBle)};
    memcpy(info + 2, HDS_FIRMWARE_VERSION, min(sizeof(info) - 2, strlen(HDS_FIRMWARE_VERSION)));
    c->setValue(info, sizeof(info));
  }

  void onWrite(BLECharacteristic *c, ble_gap_conn_desc *desc) override {
    if (!desc || desc->role != BLE_GAP_ROLE_SLAVE) return;
    const auto *data = c->getData();
    const auto n = c->getLength();
    if (!DrsWire::valid(data, n) || (n > 20 && ble_att_mtu(desc->conn_handle) < DrsWire::maxWrite + 3)) return;
    portENTER_CRITICAL(&bleFff4Mux);
    if (drsApiBle && desc->conn_handle == connId && desc->conn_handle == drsSubscriber &&
        (!drsInboxSize || drsInboxGeneration != bleFff4ConnectionGeneration)) {
      for (size_t i = 0; i < n; ++i) drsInbox[i] = data[i];
      drsInboxSize = n;
      drsInboxGeneration = bleFff4ConnectionGeneration;
    }
    portEXIT_CRITICAL(&bleFff4Mux);
#if HDS_ENABLE_ENERGY_MENU
    notifyEnergyMainLoop();
#endif
  }

  void onSubscribe(BLECharacteristic *, ble_gap_conn_desc *desc, uint16_t value) override {
    if (!desc || desc->role != BLE_GAP_ROLE_SLAVE) return;
    portENTER_CRITICAL(&bleFff4Mux);
    if (desc->conn_handle == connId) {
      drsSubscriber = (value & 1) ? desc->conn_handle : 0xffff;
      drsInboxSize = 0;
      drsSubscription = drsSubscription + 1;
    }
    portEXIT_CRITICAL(&bleFff4Mux);
  }
};

inline void setupDrsCharacteristic(BLEService *service) {
  drsCharacteristic = service->createCharacteristic("8b8dc7c0-6bf7-4bdf-9a2c-0ba9cb9a4a02",
    BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_WRITE | BLECharacteristic::PROPERTY_NOTIFY);
  drsCharacteristic->setCallbacks(new DrsCallbacks());
}

inline bool drsBleButtons() {
  portENTER_CRITICAL(&bleFff4Mux);
  const bool connected = drsSubscriber == connId && connId != 0xffff &&
    drsSubscription == drsActiveSubscription && bleFff4ConnectionGeneration == drsSession.generation;
  portEXIT_CRITICAL(&bleFff4Mux);
  return connected && drsApiBle && hdsDrsIsActive() && drsSession.live(drsSession.generation, millis());
}

enum class DrsSend { Sent, Retry, Dropped };

inline DrsSend drsNotify(const uint8_t *bytes, uint16_t count) {
  portENTER_CRITICAL(&bleFff4Mux);
  const uint16_t handle = connId;
  const bool current = handle != 0xffff && handle == drsSubscriber && drsSubscription == drsActiveSubscription &&
    bleFff4ConnectionGeneration == drsSession.generation;
  portEXIT_CRITICAL(&bleFff4Mux);
  if (!current || !drsCharacteristic) return DrsSend::Dropped;
  auto *buffer = ble_hs_mbuf_from_flat(bytes, count);
  if (!buffer) {
    if (drsSession.bufferFailures < UINT8_MAX) ++drsSession.bufferFailures;
    return DrsSend::Retry;
  }
  const int status = ble_gatts_notify_custom(handle, drsCharacteristic->getHandle(), buffer);
  if (!status) return DrsSend::Sent;
  if (drsSession.notifyFailures < UINT8_MAX) ++drsSession.notifyFailures;
  return status == BLE_HS_ENOMEM || status == BLE_HS_EAGAIN || status == BLE_HS_EBUSY
      ? DrsSend::Retry : DrsSend::Dropped;
}

inline bool drsWebsocketWeightDue(unsigned long tick, unsigned long interval) {
  if (drsSession.active && drsBleButtons()) {
    if (drsSession.reply.pending) return false;
    if (interval < WEBSOCKET_2HZ_NOTIFY_INTERVAL_MS) interval = WEBSOCKET_2HZ_NOTIFY_INTERVAL_MS;
  }
  const unsigned long ticks = interval / WEIGHT_BASE_INTERVAL_MS;
  return !ticks || tick % ticks == 0;
}

struct DrsJsonReader {
  const uint8_t *data;
  size_t left;
  int read() {
    if (!left) return -1;
    --left;
    return *data++;
  }
};

template<typename Apply>
inline DrsWire::Error drsCommitGuide(Apply apply) {
  using namespace DrsWire;
  if (!drsBleButtons() || !hdsDrsGuideCanTransfer(true) || !wifiReserveExternalOperation()) return Busy;
  const bool applied = apply();
  if (applied && b_extraction) hdsDrsExitExtraction(true);
  wifiReleaseExternalOperation();
  if (!applied) return Storage;
  portENTER_CRITICAL(&drsGuideTransferMux);
  hdsDrsGuidePublishBrew();
  portEXIT_CRITICAL(&drsGuideTransferMux);
  hdsDrsRefreshSnapshots();
  return Ok;
}

inline DrsWire::Error drsApplyUpload() {
  using namespace DrsWire;
  std::unique_ptr<DrsGuideTransferPayload> payload;
  {
    auto &upload = drsSession.upload;
    auto bytes = std::move(upload.bytes);
    DrsJsonReader reader{bytes.get(), upload.size};
    JsonDocument doc;
    payload.reset(new (std::nothrow) DrsGuideTransferPayload{});
    if (!payload) return Busy;
    if (deserializeJson(doc, reader, DeserializationOption::NestingLimit(6)) || reader.left ||
        !hdsDrsGuideParseTransfer(doc.as<JsonVariantConst>(), *payload) ||
        std::holds_alternative<DrsGuideDefaultDose>(*payload)) return Invalid;
  }
  return drsCommitGuide([&]() { return hdsDrsGuideApplyTransfer(*payload); });
}

inline DrsWire::Error drsHandlePacket(const uint8_t *p, size_t n, unsigned long now) {
  using namespace DrsWire;
  const auto op = p[1];
  if (!hdsDrsIsActive() || !drsApiBle) return Disabled;
  if (op == Hello) {
    drsSession.upload.bytes.reset();
    drsSession.active = true;
  } else if (!drsBleButtons()) return Expired;
  drsSession.heartbeat = now;
  t_heartBeat = now;
  if (op == Ping || op == Hello) return Ok;
  if (b_menu || b_calibration || b_softSleep || chargingUiActive() || b_ota) return Busy;
  if (op == Cancel) {
    drsSession.upload.bytes.reset();
    return Ok;
  }
  if (op == Stop) {
    drsSession.upload.bytes.reset();
    drsDispatch(WSP_DRS_TIMER_STOP);
    hdsDrsRefreshSnapshots();
    return Ok;
  }
  if (!hdsDrsGuideCanTransfer(true)) return Busy;
  if (op == Begin || op == Chunk || op == Commit) {
    const auto result = drsSession.upload.receive(p, n, now);
    return result == Ok && op == Commit ? drsApplyUpload() : result;
  }
  if (drsSession.upload.bytes) return Busy;
  switch (op) {
    case Preset: {
      const auto choice = p[5];
      const uint32_t fingerprint = read16(p + 6) | (uint32_t(read16(p + 8)) << 16);
      const auto index = drsGuidePresetIndex(choice);
      if (index == drsGuidePresetCount ||
          fingerprint != hdsDrsPresetFingerprint(drsGuidePresets[index])) return Invalid;
      return drsCommitGuide([choice]() { hdsDrsGuideChoose(choice); return true; });
    }
    case Start:
      drsDispatch(p[5] ? WSP_DRS_MODE_ESPRESSO : WSP_DRS_MODE_POUR);
      drsDispatch(WSP_DRS_BREW_START, startProfile(p, n));
      return hdsDrsBrewStartBusy() ? Ok : Busy;
    case Tare:
      drsDispatch(WSP_DRS_TARE);
      return Ok;
    case Dose:
      if (!hdsDrsSetModeDose(p[5], read16(p + 6) / 10.0f)) return Storage;
      hdsDrsGuideRefreshDoses();
      break;
    case Target:
      if (!hdsDrsTargetRatioValid(p[6])) return Invalid;
      if (!hdsDrsStoreEspressoTarget(p[6], p[5])) return Storage;
      drsEspressoTargetRatio = p[6];
      drsEspressoTargetEnabled = p[5];
      break;
    default: return Invalid;
  }
  hdsDrsRefreshSnapshots();
  return Ok;
}

struct __attribute__((packed)) DrsFrame {
  uint32_t boot, now, id, origin, sample, timerStart, drop, remaining;
  int32_t weight;
  int16_t flow;
  uint16_t dose, target, next;
  int16_t pace;
  uint16_t timer, pourDose, espressoDose;
  uint8_t notifyFailures, bufferFailures;
  uint8_t phase, start, stepPhase, step, choice, flags, ratio, paceState;
  int16_t peak, average;
  uint8_t count;
  uint8_t reserved;
};

inline void drsSendFrame(unsigned long now, uint16_t handle) {
  const auto s = hdsDrsReadSnapshot();
  const auto &t = s.shotTiming;
  const auto &g = s.guide;
  const auto &r = s.result;
  const auto cg = [](float f) { return int16_t(lroundf(fmaxf(-327, fminf(327, f)) * 100)); };
  const auto dg = [](float f) { return uint16_t(lroundf(f * 10)); };
  const uint8_t flags = s.shotMode | s.extraction << 1 | s.timerRunning << 2 | drsEspressoTargetEnabled << 3 |
    1 << 4 | g.missedAny << 5 | g.reached << 6 | g.overshot << 7;
  portENTER_CRITICAL(&drsGuideTransferMux);
  const uint32_t boot = drsGuideTransferShared.bootId;
  portEXIT_CRITICAL(&drsGuideTransferMux);
  const DrsFrame frame{
    boot, uint32_t(now), t.id, t.originMs, drsBleSampleMs(t),
    t.timerStarted ? t.timerStartMs : UINT32_MAX, s.firstDropSeen ? s.firstDropMs : UINT32_MAX, g.remainingMs,
    int32_t(lroundf((r.valid ? r.weight : s.weight) * 100)), cg(s.flow), dg(t.id ? s.shotDose : s.dose),
    g.targetDg ? g.targetDg : dg(s.shotTarget), g.nextDg, g.paceDg, uint16_t(r.valid ? r.seconds : s.timer),
    dg(drsPourDose), dg(drsEspressoDose), drsSession.notifyFailures, drsSession.bufferFailures,
    uint8_t(s.shotPhase), uint8_t(s.start),
    uint8_t(g.phase), g.step, drsGuideBrewChoice, flags, drsEspressoTargetRatio, uint8_t(g.paceState),
    cg(r.peakFlow), cg(r.averageFlow), g.count, DrsWire::fastTransfer
  };
  static_assert(sizeof(frame) == 68);
  const uint8_t id = ++drsFrameId;
  constexpr size_t wholeSize = 2 + sizeof(frame);
  if (!drsSession.fragmentsOnly && ble_att_mtu(handle) >= wholeSize + 3) {
    uint8_t whole[wholeSize] = {DrsWire::Whole, id};
    memcpy(whole + 2, &frame, sizeof(frame));
    if (drsNotify(whole, sizeof(whole)) != DrsSend::Dropped) return;
    drsSession.fragmentsOnly = true;
  }
  uint8_t fragment[20] = {DrsWire::Live, id};
  for (uint8_t i = 0; i < 4; ++i) {
    fragment[2] = i;
    memcpy(fragment + 3, reinterpret_cast<const uint8_t *>(&frame) + 17 * i, 17);
    if (drsNotify(fragment, sizeof(fragment)) != DrsSend::Sent) break;
  }
}

inline void serviceDrsBle() {
  if (!drsApiBle) return;
  const unsigned long now = millis();
  uint8_t packet[DrsWire::maxWrite]{};
  portENTER_CRITICAL(&bleFff4Mux);
  const uint32_t generation = bleFff4ConnectionGeneration;
  const uint16_t handle = connId;
  const bool connected = handle != 0xffff && handle == drsSubscriber;
  const uint32_t subscription = drsSubscription;
  const uint8_t length = connected && generation == drsInboxGeneration ? drsInboxSize : 0;
  for (uint8_t i = 0; i < length; ++i) packet[i] = drsInbox[i];
  drsInboxSize = 0;
  portEXIT_CRITICAL(&bleFff4Mux);
  if (subscription != drsActiveSubscription || !connected || !hdsDrsIsActive() || b_ota) drsSession.active = false;
  drsActiveSubscription = subscription;
  drsSession.service(generation, now);
  if (!connected || b_ota) return;
  auto &reply = drsSession.reply;
  if (length) {
    const auto result = drsHandlePacket(packet, length, now);
    reply = {{DrsWire::version, DrsWire::Ack, packet[2], packet[3], packet[4], result, packet[1]}, millis(), 0, true};
  } else if (reply.pending) {
    if (now - reply.started >= 150) reply.pending = false;
    else if (now - reply.attempted < 20) return;
  }
  if (reply.pending) {
    reply.attempted = length ? reply.started : now;
    reply.pending = drsNotify(reply.bytes, sizeof(reply.bytes)) == DrsSend::Retry && drsSession.active;
    if (reply.pending) return;
  }
  if (drsSession.active && !b_bootTare && !b_adc_recovery_active && !scaleSignal.invalid &&
      now - drsLastFrame >= 100) {
    drsLastFrame += 100;
    if (now - drsLastFrame >= 100) drsLastFrame = now;
    drsSendFrame(now, handle);
  }
}
