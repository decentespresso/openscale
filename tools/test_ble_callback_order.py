from firmware_host import runCpp, section


if __name__ == "__main__":
    runCpp(
        r"""
        #include <atomic>
        #include <cassert>
        #include <climits>
        #include <cstdint>
        #include <cstdio>
        int bleFff4Mux, disconnects, replies;
        bool locked, publishStatus, publishHeartbeat;
        unsigned long clockMs;
        unsigned long millis() { return clockMs; }
        bool b_requireHeartBeat = true;
        std::atomic<uint16_t> connId{7};
        std::atomic<unsigned long> t_firstConnect{0}, t_heartBeat{0};
        uint16_t bleFff4SubscriptionHandle = 0xffff;
        uint32_t bleFff4ConnectionGeneration = 1;
        unsigned long bleStatusRequestAt = 0;
        std::atomic<uint16_t> bleStatusResponsesPending{0};
        std::atomic<uint16_t> bleVoltageResponsesPending{0};
        bool bleNotifyFailureLogged, bleDirectNotifyRequired, bleGyroResponsePending;
        bool bleHasLiveClient() {
          if (publishHeartbeat) {
            publishHeartbeat = false;
            t_heartBeat = ++clockMs;
          }
          return connId != 0xffff;
        }
        struct Server {
          void disconnect(uint16_t handle, int) {
            assert(!locked && handle == 7);
            ++disconnects;
          }
        } server, *pServer = &server;
        struct {
          template<class T> void print(const T &) { assert(!locked); }
          template<class T> void println(const T &) { assert(!locked); }
        } Serial;
        void sendBleLedResponse(uint32_t generation) {
          assert(!locked && generation == bleFff4ConnectionGeneration);
          ++replies;
        }
        void queueBleStatusResponse();
        void portENTER_CRITICAL(int *) {
          assert(!locked);
          if (publishStatus) {
            publishStatus = false;
            ++clockMs;
            queueBleStatusResponse();
          }
          locked = true;
        }
        void portEXIT_CRITICAL(int *) { assert(locked); locked = false; }
        """,
        section("include/ble.h", "const unsigned long HEARTBEAT_TIMEOUT", "enum DebugMode"),
        section("include/ble.h", "enum DebugMode", "unsigned long t_lastBleDebugNotify"),
        section("include/ble.h", "static bool bleFff4RoomLocked(", "void setBleFff4Connection("),
        section("include/ble.h", "void disconnectBLE() {", "void bleShutdown() {"),
        section("include/ble.h", "void queueBleStatusResponse() {", "#if defined(CONFIG_NIMBLE_ENABLED)"),
        "void serviceHeartbeat() {",
        section("src/hds.ino", "  const unsigned long now = millis();\n  if (bleHasLiveClient()", "#ifdef HEARTBEATICON"),
        "}",
        r"""
        using byte = uint8_t;
        int debugReplies;
        bool bleCanNotifyCurrent(uint32_t *generation) {
          *generation = bleFff4ConnectionGeneration;
          return true;
        }
        void buildAdsDebugPacket(byte *) {}
        void bleNotifyReadPacket(byte *, size_t, uint32_t generation) {
          assert(!locked && generation == bleFff4ConnectionGeneration);
          if (++debugReplies == 1) bleDebugMode = DEBUG_SINGLE;
        }
        """,
        section("include/ble.h", "void sendAdsDebugInfoBLE() {", "#endif"),
        r"""
        int main() {
          clockMs = 10000;
          queueBleStatusResponse();
          publishStatus = true;
          processBleStatusResponse();
          assert(disconnects == 0 && bleStatusResponsesPending == 2);
          bleFff4SubscriptionHandle = 7;
          processBleStatusResponse();
          processBleStatusResponse();
          assert(replies == 2 && bleStatusResponsesPending == 0);

          publishHeartbeat = true;
          serviceHeartbeat();
          assert(disconnects == 0);
          clockMs += HEARTBEAT_TIMEOUT;
          serviceHeartbeat();
          assert(disconnects == 0);
          ++clockMs;
          serviceHeartbeat();
          serviceHeartbeat();
          assert(disconnects == 1);
          clockMs += HEARTBEAT_DISCONNECT_RETRY_INTERVAL;
          serviceHeartbeat();
          assert(disconnects == 2);

          bleFff4SubscriptionHandle = 0xffff;
          clockMs = ULONG_MAX - 100;
          queueBleStatusResponse();
          clockMs += BLE_STATUS_RESPONSE_TIMEOUT - 1;
          processBleStatusResponse();
          assert(disconnects == 2 && bleStatusResponsesPending == 1);
          ++clockMs;
          processBleStatusResponse();
          assert(disconnects == 3 && bleStatusResponsesPending == 0);

          bleDebugMode = DEBUG_SINGLE;
          sendAdsDebugInfoBLE();
          sendAdsDebugInfoBLE();
          sendAdsDebugInfoBLE();
          assert(debugReplies == 2 && bleDebugMode == DEBUG_OFF);
          bleDebugMode = DEBUG_CONTINUOUS;
          sendAdsDebugInfoBLE();
          sendAdsDebugInfoBLE();
          assert(debugReplies == 4 && bleDebugMode == DEBUG_CONTINUOUS);
          resetBleFff4StateLocked(0xffff);
          assert(bleDebugMode == DEBUG_OFF);
        }
        """,
    )
    print("BLE callback ordering, timeout and rollover checks passed")
