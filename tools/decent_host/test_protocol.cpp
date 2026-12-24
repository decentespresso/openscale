#include <cassert>
#include <cstring>
#include "decent_protocol.h"

struct TestSink {
  int tares = 0, displays = 0, timers = 0, resets = 0, debug = 0;
  int calibration = -1;
  bool usb = false;
  const char *transportName() { return usb ? "USB" : "BLE"; }
  void requestTare() { ++tares; }
  void displayOn() { ++displays; }
  void timerStart() { ++timers; }
  void adsDebug(int mode) { debug = mode; }
  bool supportsAdsReset() { return usb; }
  void adsReset(int) { ++resets; }
  void displayOff() { assert(false); }
  void powerOff() { assert(false); }
  void lowPowerOn() { assert(false); }
  void lowPowerOff() { assert(false); }
  void softSleepOn() { assert(false); }
  void softSleepOff() { assert(false); }
  void timerStop() { assert(false); }
  void timerZero() { assert(false); }
  void wifiUpdate(const PullOtaTargetVersion &) { assert(false); }
  void buzzerOn() { assert(false); }
  void buzzerOff() { assert(false); }
  void buzzerBeep() { assert(false); }
  void setSamplesInUse(int) { assert(false); }
  void reset() { assert(false); }
  void sendGyro() { assert(false); }
  void sendVoltage() { assert(false); }
  void startCalibration(uint8_t mode) { calibration = mode; }
};

static void checkUsbFrames() {
  byte weight[] = {3, 0x20, 1, 5};
  assert(decentCommandFrameLength({}, 0, true) == 0);
  assert(decentCommandFrameLength(weight, sizeof(weight) + 1, true) == 0);
  assert(decentPacketChecksum({}) == 0);
  assert(!decentHasChecksummedFrame({}, 0));
  for (size_t len = 0; len < 3; ++len) {
    assert(decentCommandFrameLength(weight, len, true) == 0);
  }
  assert(decentCommandFrameLength(weight, 3, false) == 0);
  assert(decentCommandFrameLength(weight, 3, true) == 3);
  assert(decentCommandFrameLength(weight, 4, false) == 4);
  weight[2] = 0;
  assert(decentCommandFrameLength(weight, 4, false) == 3);

  byte led[] = {3, 0x0a, 1, 0, 0, 0, 8};
  assert(decentCommandFrameLength(led, 6, false) == 0);
  assert(decentCommandFrameLength(led, 6, true) == 6);
  assert(decentCommandFrameLength(led, 7, true) == 7);
  byte commands[] = {3, 0x0b, 3, 3, 0x25, 1, 0x27};
  assert(decentCommandFrameLength(commands, 3, false) == 0);
  assert(decentCommandFrameLength(commands, 3, true) == 3);
  TestSink sink;
  sink.usb = true;
  size_t offset = 0;
  while (offset < sizeof(commands)) {
    auto remaining = std::span(commands).subspan(offset);
    const size_t len = decentCommandFrameLength(remaining, remaining.size(), false);
    assert(len == (offset == 0 ? 3 : 4));
    handleDecentBinaryCommand(sink, commands + offset, len);
    offset += len;
  }
  assert(sink.timers == 1 && sink.debug == 1);
}

static void checkDispatch(bool usb) {
  TestSink sink;
  sink.usb = usb;
  byte tare[] = {3, 0x0f, 0, 0, 0, 1, 0x0d};
  for (size_t len = 0; len < sizeof(tare); ++len) {
    handleDecentBinaryCommand(sink, tare, len);
  }
  tare[6] ^= 1;
  handleDecentBinaryCommand(sink, tare, sizeof(tare));
  assert(sink.tares == 0);
  tare[6] ^= 1;
  handleDecentBinaryCommand(sink, tare, sizeof(tare));
  assert(sink.tares == 1);
  byte oversized[] = {3, 0x0f, 0, 0, 0, 1, 0x0d, 0};
  handleDecentBinaryCommand(sink, oversized, sizeof(oversized));
  assert(sink.tares == 1);
  handleDecentBinaryCommand(sink, nullptr, 7);
  assert(sink.tares == 1);
  byte otherModel[] = {4, 0x0f, 0, 0, 0, 1, 0x0a};
  handleDecentBinaryCommand(sink, otherModel, sizeof(otherModel));
  assert(sink.tares == 1);

  byte heartbeat[] = {3, 0x0a, 3, 0xff, 0xff, 0, 0x0a};
  t_heartBeat = 0;
  handleDecentBinaryCommand(sink, heartbeat, 6);
  assert(t_heartBeat == 0);
  handleDecentBinaryCommand(sink, heartbeat, 7);
  assert(t_heartBeat == millis());
  byte led[] = {3, 0x0a, 1, 0, 0, 0};
  b_requireHeartBeat = true;
  if (!usb) {
    handleDecentBinaryCommand(sink, led, 3);
    assert(sink.displays == 1 && b_requireHeartBeat);
  }
  handleDecentBinaryCommand(sink, led, 6);
  assert(sink.displays == (usb ? 1 : 2) && !b_requireHeartBeat);

  byte weight[] = {3, 0x20, 1, 5};
  weightUsbNotifyInterval = 200;
  b_usbweight_enabled = false;
  handleDecentBinaryCommand(sink, weight, 3);
  assert(b_usbweight_enabled && weightUsbNotifyInterval == 200);
  handleDecentBinaryCommand(sink, weight, 4);
  assert(weightUsbNotifyInterval == 500);
  byte reset[] = {3, 0x26, 1};
  handleDecentBinaryCommand(sink, reset, 2);
  assert(sink.resets == 0);
  handleDecentBinaryCommand(sink, reset, 3);
  assert(sink.resets == (usb ? 1 : 0));

  byte menu[] = {3, 0x1e, 0, 1};
  b_menu = false;
  handleDecentBinaryCommand(sink, menu, 3);
  assert(!b_menu);
  handleDecentBinaryCommand(sink, menu, 4);
  assert(b_menu);
  byte calibration[] = {3, 0x1a, 2};
  handleDecentBinaryCommand(sink, calibration, 2);
  handleDecentBinaryCommand(sink, calibration, 3);
  assert(sink.calibration == -1 && b_menu);
  for (uint8_t mode = 0; mode <= 1; ++mode) {
    calibration[2] = mode;
    handleDecentBinaryCommand(sink, calibration, sizeof(calibration));
    assert(sink.calibration == mode && b_menu);
  }
}

static void checkResponses() {
  byte packet[7];
  buildLedResponsePacket(packet);
  const byte led[] = {3, 0x0a, 0, 0xb9, 0xff};
  assert(!memcmp(packet, led, sizeof(led)));
  int major, minor, patch;
  assert(sscanf(LINE1, "FW: %d.%d.%d", &major, &minor, &patch) == 3);
  assert((packet[5] >> 4) * 10 + (packet[5] & 0x0f) == major);
  assert((packet[6] >> 4) == minor);
  assert((packet[6] & 0x0f) == patch);
  buildWeightPacket(packet);
  const byte weight[] = {3, 0xce, 0, 0xb9, 0, 0, 0x74};
  assert(!memcmp(packet, weight, sizeof(weight)));
  buildPowerOffPacket(packet, 1);
  const byte powerOff[] = {3, 0x2a, 0x10, 0, 0, 0, 0x39};
  assert(!memcmp(packet, powerOff, sizeof(powerOff)));
  buildHeartBeatPacket(packet);
  const byte heartbeat[] = {3, 0x0a, 3, 0xff, 0xff, 0, 0x0a};
  assert(!memcmp(packet, heartbeat, sizeof(heartbeat)));
}

int main() {
  checkUsbFrames();
  checkDispatch(false);
  checkDispatch(true);
  checkResponses();
}
