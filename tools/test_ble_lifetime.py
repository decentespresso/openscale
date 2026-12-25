from firmware_host import runCpp, section


if __name__ == "__main__":
    runCpp(
        r"""
        #include <atomic>
        #include <cassert>
        #include <cstring>
        #include <vector>
        #include "ble_fff4_queue.h"
        #include "app_prompt_state.h"
        #define CONFIG_NIMBLE_ENABLED 1
        #define ACC_BMA400
        using byte = uint8_t;
        using Bytes = std::vector<byte>;
        constexpr int HEX = 16, KEY_APP_TEXT = 1, BLE_HS_ENOMEM = 6, BLE_GAP_ROLE_SLAVE = 1;
        unsigned long millis() { return 100; }
        bool locked, onHost, posted, stopped, released, failStop, failAlloc, injectPacket;
        void portENTER_CRITICAL(int *) { assert(!locked); locked = true; }
        void portEXIT_CRITICAL(int *) { assert(locked); locked = false; }
        void delay(int) {}
        struct {
          template<class... T> void print(const T &...) {}
          template<class... T> void println(const T &...) {}
          template<class... T> void printf(const T &...) {}
        } Serial;
        int appPromptMux, bleFff4Mux, i_onWrite_counter, commands, direct;
        bool b_ble_enabled = true, b_ota, deviceConnected, appTextEnabled = true;
        bool bleNotifyFailureLogged, bleDirectNotifyRequired, bleGyroResponsePending;
        uint16_t bleFff4SubscriptionHandle = 0xffff, bleStatusResponsesPending, bleVoltageResponsesPending;
        uint32_t bleFff4ConnectionGeneration;
        unsigned long t_firstConnect, t_heartBeat, bleStatusRequestAt;
        volatile AppPromptState appPromptState;
        volatile BleFff4Queue bleFff4Queue;
        bool storagePutBool(int, bool) { return true; }
        struct ble_npl_event {} bleFff4Event;
        int nimble_port_get_dflt_eventq() { return 1; }
        void ble_npl_eventq_put(int, ble_npl_event *event) {
          assert(!locked && !posted && event == &bleFff4Event && !released);
          posted = true;
        }
        int nimble_port_stop() {
          assert(!released && !locked);
          if (failStop) return 1;
          stopped = true;
          return 0;
        }
        void ble_npl_event_deinit(ble_npl_event *) { assert(stopped && !released); }
        struct BLEDevice {
          static void deinit(bool) { assert(stopped && !released); released = true; }
        };
        struct Server {
          uint16_t getConnId() { assert(onHost && !locked); return 9; }
          void disconnect(uint16_t, int) { assert(!locked && !released); }
          void removePeerDevice(uint16_t, bool) { assert(onHost && !locked); }
        } server, *pServer = &server;
        struct Advertising {
          void stop() { assert(!released); }
          void start() { assert(!released); }
        } advertising, *pAdvertising = &advertising;
        struct ble_gap_conn_desc { uint16_t conn_handle; uint8_t role; };
        struct BLECharacteristic;
        struct BLECharacteristicCallbacks {
          enum Status { SUCCESS_NOTIFY, SUCCESS_INDICATE };
          virtual void onWrite(BLECharacteristic *) {}
          virtual void onRead(BLECharacteristic *) {}
          virtual void onWrite(BLECharacteristic *, ble_gap_conn_desc *) {}
          virtual void onSubscribe(BLECharacteristic *, ble_gap_conn_desc *, uint16_t) {}
        };
        std::vector<Bytes> delivered;
        void sendBleWeight();
        struct BLECharacteristic {
          enum { PROPERTY_READ = 1, PROPERTY_WRITE = 2 };
          Bytes value;
          BLECharacteristicCallbacks *callbacks;
          void setCallbacks(BLECharacteristicCallbacks *c) { callbacks = c; }
          void setValue(const byte *data, size_t length) {
            assert(onHost && !locked && !released);
            value.assign(data, data + length);
          }
          size_t getLength() { return value.size(); }
          const byte *getData() { return value.data(); }
          int getHandle() { return 123; }
          void notify() {
            assert(onHost && !locked && !released);
            delivered.push_back(value);
            if (injectPacket) {
              injectPacket = false;
              sendBleWeight();
            }
          }
        } reader, writer, prompt, *pReadCharacteristic = &reader, *pWriteCharacteristic = &writer;
        struct BLEService {
          BLECharacteristic *createCharacteristic(const char *, int) { return &prompt; }
        } service, *pService = &service;
        struct os_mbuf { Bytes value; } mbuf;
        os_mbuf *ble_hs_mbuf_from_flat(const byte *data, size_t len) {
          if (failAlloc) return nullptr;
          mbuf.value.assign(data, data + len);
          return &mbuf;
        }
        int ble_gatts_notify_custom(uint16_t handle, int attr, os_mbuf *packet) {
          assert(onHost && !locked && handle == 9 && attr == 123 && packet == &mbuf);
          ++direct;
          delivered.push_back(packet->value);
          return 0;
        }
        struct BleDecentCommandSink {};
        void handleDecentBinaryCommand(BleDecentCommandSink &, const byte *, size_t) { ++commands; }
        void buildVoltagePacket(byte *data) { memset(data, 1, 7); }
        void buildHeartBeatPacket(byte *data) { memset(data, 2, 7); }
        void buildGyroPacket(byte *data) { memset(data, 3, 7); }
        void buildWeightPacket(byte *data) { memset(data, 4, 7); }
        void buildButtonPacket(byte *data, int, int) { memset(data, 5, 7); }
        void buildPowerOffPacket(byte *data, int) { memset(data, 6, 7); }
        void buildLedResponsePacket(byte *data) { memset(data, 7, 7); }
        void buildAdsDebugPacket(byte *data) { memset(data, 8, 41); }
        """,
        section("include/ble.h", "enum BleState", "void restoreDisplayAfterBleDisconnect()"),
        section("include/ble.h", "class MyCallbacks", "void ble_init()"),
        section("include/ble.h", "void bleShutdown() {", "void sendAdsDebugInfoBLE() {"),
        section("include/ble.h", "void sendAdsDebugInfoBLE() {", "#endif"),
        r"""
        void drain() {
          assert(posted);
          posted = false;
          onHost = true;
          drainBleFff4OnHost(&bleFff4Event);
          onHost = false;
        }
        int main() {
          MyCallbacks writeCallbacks;
          Fff4Callbacks readCallbacks;
          reader.setCallbacks(&readCallbacks);
          writer.setCallbacks(&writeCallbacks);
          setupAppPromptCharacteristic(&service);
          ble_gap_conn_desc client{7, 1}, stale{8, 1}, outgoing{7, 0}, fallback{9, 1};
          onHost = true;
          setBleFff4Connection(7, 0xffff);
          prompt.value = {1, 'O', 'K'};
          writer.value = {3, 0x22};
          for (auto *peer : {&stale, &outgoing}) {
            writer.callbacks->onWrite(&writer, peer);
            prompt.callbacks->onWrite(&prompt, peer);
          }
          assert(!snapshotAppPrompt().active && commands == 0);
          writer.callbacks->onWrite(&writer, &client);
          prompt.callbacks->onWrite(&prompt, &client);
          prompt.value.assign(3, 'X');
          assert(commands == 1 && strcmp(snapshotAppPrompt().text, "OK") == 0);
          reader.callbacks->onSubscribe(&reader, &client, 1);
          onHost = false;

          byte source[] = {0, 1, 2, 0, 4, 5, 6};
          bleNotifyReadPacket(nullptr, 7, bleFff4ConnectionGeneration);
          bleNotifyReadPacket(source, 0, bleFff4ConnectionGeneration);
          bleNotifyReadPacket(source, 42, bleFff4ConnectionGeneration);
          assert(!posted && !bleFff4Queue.count);
          bleNotifyReadPacket(source, sizeof(source), bleFff4ConnectionGeneration);
          memset(source, 0xff, sizeof(source));
          bleDebugMode = DEBUG_CONTINUOUS;
          sendAdsDebugInfoBLE();
          assert(delivered.empty());
          injectPacket = true;
          drain();
          assert(delivered.size() == 2 && delivered[0] == Bytes({0, 1, 2, 0, 4, 5, 6}));
          assert(delivered[1] == Bytes(41, 8));
          drain();
          assert(delivered.size() == 3 && delivered.back() == Bytes(7, 4));
          sendBleWeight();
          const uint32_t oldGeneration = bleFff4ConnectionGeneration;
          bleGyroResponsePending = true;
          onHost = true;
          assert(!clearBleFff4Connection(8));
          assert(bleDebugMode == DEBUG_CONTINUOUS && bleGyroResponsePending);
          assert(clearBleFff4Connection(7));
          assert(!snapshotAppPrompt().active && reader.value.empty());
          setBleFff4Connection(7, 0xffff);
          reader.callbacks->onSubscribe(&reader, &client, 1);
          onHost = false;
          sendBleLedResponse(oldGeneration);
          sendBleVoltage(oldGeneration);
          sendAdsDebugInfoBLE();
          sendBleGyro();
          drain();
          assert(delivered.size() == 3 && !posted);
          bleGyroResponsePending = true;
          sendBleGyro();
          sendBleGyro();
          drain();
          assert(delivered.size() == 4 && delivered.back() == Bytes(7, 3));

          sendBleWeight();
          onHost = true;
          reader.callbacks->onSubscribe(&reader, &client, 0);
          reader.callbacks->onSubscribe(&reader, &client, 1);
          onHost = false;
          drain();
          assert(delivered.size() == 4);
          for (size_t i = 0; i < BleFff4Queue::capacity; ++i) sendBleWeight();
          queueBleStatusResponse();
          queueBleVoltageResponse();
          bleDebugMode = DEBUG_SINGLE;
          processBleStatusResponse();
          processBleVoltageResponse();
          sendAdsDebugInfoBLE();
          assert(bleStatusResponsesPending == 1 && bleVoltageResponsesPending == 1 && bleDebugMode == DEBUG_SINGLE);
          drain();
          assert(delivered.size() == 4 + BleFff4Queue::capacity && direct == 0);
          delivered.clear();
          processBleStatusResponse();
          processBleVoltageResponse();
          sendAdsDebugInfoBLE();
          drain();
          assert(delivered == std::vector<Bytes>({Bytes(7, 7), Bytes(7, 1), Bytes(41, 8)}));

          onHost = true;
          assert(clearBleFff4Connection(7));
          writer.callbacks->onWrite(&writer, &stale);
          reader.callbacks->onSubscribe(&reader, &stale, 1);
          assert(commands == 1 && !bleHasLiveClient());
          writer.callbacks->onWrite(&writer, &fallback);
          assert(commands == 2);
          queueBleStatusResponse();
          assert(!clearBleFff4Connection(8) && bleStatusResponsesPending == 1);
          assert(!clearBleFff4Connection(9) && bleStatusResponsesPending == 0);
          queueBleStatusResponse();
          reader.callbacks->onSubscribe(&reader, &fallback, 1);
          onHost = false;
          processBleStatusResponse();
          drain();
          assert(direct == 1 && delivered.back() == Bytes(7, 7));
          failAlloc = true;
          sendBleWeight();
          drain();
          assert(direct == 1 && bleNotifyFailureLogged);
          failAlloc = false;
          sendBleWeight();
          b_ota = true;
          assert(blePauseForOta());
          drain();
          assert(direct == 1);
          failStop = true;
          bleShutdown();
          assert(!released && pServer != nullptr);
          failStop = false;
          bleShutdown();
          bleShutdown();
          sendBleWeight();
          assert(released && !posted && !bleHasLiveClient() && !pServer && !pService &&
                 !pReadCharacteristic && !pWriteCharacteristic && !pAdvertising);
        }
        """,
    )
    print("BLE buffer ownership, connection reuse, delivery and shutdown checks passed")
