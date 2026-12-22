from firmware_host import ROOT, runCpp, section


if __name__ == "__main__":
    arduinoJson = ROOT / ".pio.nosync/libdeps/esp32s3/ArduinoJson/src"
    if not (arduinoJson / "ArduinoJson.h").is_file():
        raise SystemExit("Run pio run -e esp32s3 first to install the firmware's ArduinoJson headers")
    runCpp(
        r"""
        #include <ArduinoJson.h>
        #include <cassert>
        #include <cstring>
        #include <string>
        #include <string_view>
        #include "pull_ota_target.h"

        #define HDS_FEATURE_PULL_OTA 1
        #define HDS_ENABLE_ENERGY_MENU 1
        struct AsyncWebSocketClient {};
        struct { void println(const char *) {} } Serial;
        bool b_websocketEventsEnabled, b_pullOtaRunning, b_ota;
        enum {
          WSP_TIMER_START, WSP_TIMER_STOP, WSP_TIMER_ZERO, WSP_DISPLAY_ON, WSP_DISPLAY_OFF,
          WSP_LOWPWR_ON, WSP_LOWPWR_OFF, WSP_SLEEP_ON, WSP_SLEEP_OFF, WSP_POWER_OFF
        };
        std::string effects;
        void recordEnergyActivity() { effects += "activity "; }
        void requestEnergyDisplay(bool) {}
        void requestEnergyLowPower(bool) {}
        void wsReplacePending(int, int) { effects += "pending "; }
        void wsQueuePending(int command) { assert(command == WSP_POWER_OFF); effects += "power "; }
        void requestRemoteTare() { effects += "tare "; }
        void sendWebsocketPowerOff(int) {}
        void sendWebsocketStatus(AsyncWebSocketClient *, const char *status) { effects += status; }
        void sendWebsocketError(AsyncWebSocketClient *, const char *code, const char *) { effects += code; }
        bool remoteQueueWifiUpdate(PullOtaTargetVersion target) {
          effects += target.present ? "target " : "latest ";
          return true;
        }
        void sendWebsocketRateInfo(AsyncWebSocketClient *, const char *) {}
        unsigned long websocketIntervalForLabel(std::string_view) { return 0; }
        bool setWebsocketRateFromInterval(AsyncWebSocketClient *, unsigned long) { return false; }
        bool setWebsocketRateFromHz(AsyncWebSocketClient *, float) { return false; }
        bool setWebsocketRateFromValue(AsyncWebSocketClient *, std::string_view) { return false; }
        """,
        section("include/websocket.h", "std::string_view websocketTrimView", "unsigned long websocketIntervalForRate"),
        section("include/websocket.h", "bool handleWebsocketControlCommand(", "void setupWebsocketEvents()"),
        r"""
        void check(std::string msg, std::string_view expected) {
          effects.clear();
          const bool handled = handleWebsocketRateCommand(
              nullptr, reinterpret_cast<uint8_t *>(msg.data()), msg.size());
          if (!handled) effects += "unknown_command";
          if (effects != expected) {
            fprintf(stderr, "%s: unexpected effects: %s\n", msg.c_str(), effects.c_str());
          }
          assert(effects == expected);
        }

        int main() {
          check("tare", "tare ");
          check(R"({"command":"tare"})", "activity tare ok");
          check(R"({"cmd":"TARE"})", "activity tare ok");
          check(R"({"tare":true})", "activity tare ok");
          check(R"({"tare":"on"})", "activity tare ok");
          check(R"({"display":false})", "activity pending ok");
          check(R"({"command":"power","action":"off"})", "activity power ok");
          check(R"({"command":"wifi_update"})", "activity latest ok");
          check(R"({"command":"wifi_update","action":"3.1.18"})", "activity target ok");
          check(R"({"tare":false})", "unknown_command");
          check(R"({"tare":"off"})", "unknown_command");
          check(R"({"tare":""})", "unknown_command");
          check(R"({"cmd":"tare","action":"off"})", "unknown_command");
          check("tare off", "unknown_command");
          check("tare junk", "unknown_command");
          check(std::string("tare\0", 5), "unknown_command");
          check(R"({"command":"tare\u0000suffix"})", "unknown_command");
          check(R"({"cmd":"power","action":"off\u0000suffix"})", "unknown_command");
          check(R"({"power":"off\u0000suffix"})", "unknown_command");
          check(R"({"tare\u0000":true})", "unknown_command");
          check(R"({"command":"wifi_update","action":"\u0000bad"})", "unknown_command");
          check(R"({"command":"wifi_update","action":"3.1.18\u0000"})", "unknown_command");
        }
        """,
        includeDirs=(arduinoJson,),
    )
    print("WebSocket command checks passed")
