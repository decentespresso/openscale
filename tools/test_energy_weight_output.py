from firmware_host import runCpp, section
from test_energy_stage0_contract import BLE, FIRMWARE, WEBSOCKET, ROOT, body
from test_scale_drift_compensation import replaySource


def checkOutput(energy):
    loop = body(FIRMWARE, "void loop()")
    first = loop.index("checkScaleSignalBeforeTare();")
    end = loop.index("if (b_ble_enabled && bleHasLiveClient() && bleDebugMode")
    weighing = loop[first:end]
    assert weighing.index("pureScale();") < weighing.index("sendBleWeight();")
    assert loop.count("pureScale();") == 1
    protocol = (ROOT / "include/decent_protocol.h").read_text(encoding="utf-8")
    header = r"""
    #include <cassert>
    #include <algorithm>
    #include <atomic>
    #include "decent_protocol_frame.h"
    #include "energy_runtime_policy.h"
    #define HDS_FEATURE_WEBSOCKET 1
    using std::max;
    using byte = uint8_t;
    constexpr byte modelByte = 0x03;
    bool b_wifiEnabled = true, b_ble_enabled = true, heapOk = true;
    bool b_tareByButton, remoteTare;
    unsigned long t_tareByButton, i_tareDelay;
    struct { unsigned long lastScaleData, lastScaleRecovery, lastWeightTick; } energyIdle;
    int ble, ws, tares;
    float receivedBle, receivedWs;
    void checkScaleSignalBeforeTare() {}
    void processBootFreshTare() {}
    void tapDetectTick() {}
    bool hasRemoteTareRequest() { return remoteTare; }
    uint8_t consumeRemoteTareRequests() { remoteTare = false; return 1; }
    bool tareScaleWhenAdcReady(const char *, bool user) {
      assert(user);
      ++tares;
      return scale.tareDone = true;
    }
    void recordEnergyActivity() {}
    void sendUsbTextWeight() {}
    void sendUsbWeight() {}
    bool websocketHasClients() { return true; }
    bool wsBroadcastHeapOk() { return heapOk; }
    bool bleCanNotifyCurrent(uint32_t *generation) { *generation = 42; return true; }
    void bleNotifyReadPacket(const byte *data, size_t length, uint32_t generation) {
      assert(generation == 42 && length == 7 && data[1] == 0xCE);
      assert(data[6] == decentPacketChecksum({data, length}));
      receivedBle = int16_t((data[2] << 8) | data[3]) / 10.0f;
      ++ble;
    }
    struct {
      void textAll(const char *text, size_t) {
        unsigned long sent = 0;
        assert(sscanf(text, "{\"grams\":%f,\"ms\":%lu}", &receivedWs, &sent) == 2);
        assert(sent == millis());
        ++ws;
      }
    } websocket;
    """
    header += section("include/parameter.h", "volatile bool b_usbweight_enabled", "volatile std::atomic<bool> b_websocketEventsEnabled").replace(
        "const unsigned long WEIGHT_BASE_INTERVAL_MS = 100;", "")
    for source, signature in (
        (protocol, "static inline void encodeWeight(float weight, byte &byte1, byte &byte2)"),
        (protocol, "static inline void buildWeightPacket(byte (&data)[7])"),
        (BLE, "void sendBleWeight()"),
        (WEBSOCKET, "void sendWebsocketWeightAll(float grams, unsigned long ms)"),
    ):
        header += signature + " {" + body(source, signature) + "}\n"
    test = "void step() {\n" + weighing + "}\n" + r"""
    int main() {
      const auto epoch = clockValue - 100;
      for (int tick = 1; tick <= 10; ++tick) {
        clockValue = epoch + 100 * tick + (tick == 5 ? 1 : 0);
        scaleSignal.lastSampleAt = clockValue;
        scale.raw = tick < 5 ? 0.0f : 12.3f;
        step();
        assert(scaleSignal.hasDisplayWeight && scaleSignal.lastWeightAt == clockValue);
        assert(ble == tick && ws == tick / 5);
        if (tick >= 5) assert(receivedBle == 12.3f && receivedWs == 12.3f);
      }
      clockValue += 100;
      scale.ready = false;
      step();
      assert(ble == 11 && receivedBle == 12.3f);
      clockValue += 100;
      b_adc_recovery_active = true;
      step();
      assert(ble == 11);
      assert(scaleSignal.hasDisplayWeight && f_displayedValue == 12.3f);
      assert(clockValue - scaleSignal.lastWeightAt == 200);
      b_adc_recovery_active = false;
      scaleSignal.invalid = true;
      resetScaleOutputAfterAdcDiscontinuity();
      step();
      assert(!scaleSignal.hasDisplayWeight);
      assert(ble == 11 && receivedBle == 12.3f && ws == 2);
      scaleSignal.invalid = false;
      scale.ready = true;
      step();
      assert(ble == 12 && receivedBle == 12.3f);
      clockValue += 100;
      scale.ready = false;
      b_tareByButton = remoteTare = true;
      step();
      assert(tares == 1 && remoteTare && !b_tareByButton);
      assert(!scaleSignal.hasDisplayWeight);
      assert(ble == 13 && receivedBle == 0);
      clockValue += 100;
      step();
      assert(tares == 2 && !remoteTare);
      heapOk = false;
      clockValue += 100;
      step();
      clockValue += 100;
      step();
      assert(ble == 16 && ws == 2);
      scale.ready = b_bootTare = true;
      step();
      assert(!scaleSignal.hasDisplayWeight);
      b_bootTare = false;
      assert(pureScale(true) && !scaleSignal.hasDisplayWeight);
    }
    """
    runCpp(replaySource(test, header).replace(
        "#define HDS_ENABLE_ENERGY_MENU 0", f"#define HDS_ENABLE_ENERGY_MENU {energy}"), standard="c++20")


if __name__ == "__main__":
    for enabled in (0, 1):
        checkOutput(enabled)
    print("Validated weighing, tare and output order on BLE and WebSocket passed")
