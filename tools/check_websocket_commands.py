from firmware_host import ROOT, runCpp, section


if __name__ == "__main__":
    arduinoJson = ROOT / ".pio.nosync/libdeps/esp32s3/ArduinoJson/src"
    if not (arduinoJson / "ArduinoJson.h").is_file():
        raise SystemExit("Run pio run -e esp32s3 first to install the firmware's ArduinoJson headers")
    runCpp(
        r"""
        #include <ArduinoJson.h>
        #include <cassert>
        #include <cmath>
        #include <cstring>
        #include <limits>
        #include <string>
        #include <string_view>
        #include "pull_ota_target.h"

        #define HDS_FEATURE_PULL_OTA 1
        #define HDS_ENABLE_ENERGY_MENU 1
        struct AsyncWebSocketClient {};
        struct {
          template<class T> void print(T) {}
          template<class T> void println(T) {}
        } Serial;
        bool b_websocketEventsEnabled, b_pullOtaRunning, b_ota;
        constexpr unsigned long WEBSOCKET_2HZ_NOTIFY_INTERVAL_MS = 500;
        constexpr unsigned long WEBSOCKET_5HZ_NOTIFY_INTERVAL_MS = 200;
        constexpr unsigned long WEBSOCKET_10HZ_NOTIFY_INTERVAL_MS = 100;
        unsigned long weightWebsocketNotifyInterval;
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
        void sendWebsocketRateInfo(AsyncWebSocketClient *, const char *status) { effects += status; }
        """,
        section("include/websocket.h", "std::string_view websocketTrimView", "const char *websocketButtonName"),
        section("include/websocket.h", "bool setWebsocketRateFromInterval(", "void setupWebsocketEvents()"),
        r"""
        void check(std::string msg, std::string_view expected, unsigned long interval = 500) {
          effects.clear();
          weightWebsocketNotifyInterval = 500;
          const bool handled = handleWebsocketRateCommand(
              nullptr, reinterpret_cast<uint8_t *>(msg.data()), msg.size());
          if (!handled) effects += "unknown_command";
          if (effects != expected) {
            fprintf(stderr, "%s: unexpected effects: %s\n", msg.c_str(), effects.c_str());
          }
          assert(effects == expected);
          assert(weightWebsocketNotifyInterval == interval);
        }

        int main() {
          check("tare", "tare ");
          check(R"({"command":"tare"})", "activity tare ok");
          check(R"({"cmd":"TARE"})", "activity tare ok");
          check(R"({"tare":true})", "activity tare ok");
          check(" \t{\"tare\":true}\r\n ", "activity tare ok");
          check("\x01{\"tare\":true}", "unknown_command");
          check("{\"tare\":true}\x01", "unknown_command");
          check(R"({"tare":true,"note":"} \" value","details":{"values":[1,2]}})", "activity tare ok");
          check(R"({"tare":true} trailing text)", "unknown_command");
          check(R"({"tare":true}{"tare":false})", "unknown_command");
          check(R"({"command":"wifi_update"} {})", "unknown_command");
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
          check("rate 10hz", "activity ok", 100);
          check("rate 10.0", "activity ok", 100);
          check("interval 200", "activity ok", 200);
          check(R"({"cmd":"rate","value":"5k"})", "activity ok", 200);
          check("rate 10junk", "invalidunknown_command");
          check("interval 200junk", "invalidunknown_command");
          check("interval -" + std::to_string(std::numeric_limits<unsigned long>::max() - 199),
                "invalidunknown_command");
          check(R"({"cmd":"rate","value":"10junk"})", "invalidunknown_command");
        }
        """,
        includeDirs=(arduinoJson,),
    )
    print("WebSocket command checks passed")
