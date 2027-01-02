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
        #include "mdns_name.h"
        """,
        section("include/webserver.h", "static const char *parseDeviceNameRequest", "void startWebServer"),
        r"""
        void checkName(const char *body, const char *expected) {
          JsonDocument document;
          assert(!deserializeJson(document, body));
          JsonVariant json = document.as<JsonVariant>();
          const char *requested = parseDeviceNameRequest(json);
          if (!expected) {
            assert(requested == nullptr);
            return;
          }
          char normalized[MDNS_NAME_BUFFER_BYTES];
          assert(requested && mdnsNameNormalize(requested, normalized, sizeof(normalized)));
          assert(strcmp(normalized, expected) == 0);
        }

        int main() {
          checkName(R"({"name":" Kitchen-2 "})", "kitchen-2");
          checkName(R"({"name":""})", "hds");
          checkName(R"({"name":null})", nullptr);
          checkName(R"({"name":42})", nullptr);
          checkName(R"({"name":"\u0000x"})", nullptr);
          checkName(R"({"name":"Ki\u0000tchen"})", nullptr);
          checkName(R"({"name":"hds\u0000"})", nullptr);
        }
        """,
        includeDirs=(arduinoJson,),
    )
    print("Device name JSON checks passed")
