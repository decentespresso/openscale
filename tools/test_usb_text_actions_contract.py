from pathlib import Path

from firmware_host import runCpp


ROOT = Path(__file__).resolve().parents[1]
USB_HEADER = ROOT / "include" / "usbcomm.h"
HDS_SOURCE = ROOT / "src" / "hds.ino"


def block_after(text, marker):
    start = text.index(marker)
    opening = text.index("{", start)
    depth = 0
    for index in range(opening, len(text)):
        if text[index] == "{":
            depth += 1
        elif text[index] == "}":
            depth -= 1
            if depth == 0:
                return text[opening + 1:index]
    raise AssertionError(f"unterminated block: {marker}")


def checkRuntime(usb, hds):
    start = usb.index("void handleStringCommand(")
    prologue = usb[usb.index("{", start) + 1:usb.index('Serial.printf("handling', start)]
    branches = []
    for command in ("oledon", "oledoff", "reset", "cal0", "cal1", "tare", "set", "beep", "tui "):
        condition = f'if (inputString == "{command}")'
        if condition not in usb:
            condition = f'if (inputString.startsWith("{command}"))'
        branches.append(condition + " {" + block_after(usb, condition) + "}")
    callback = usb[usb.index("  void (*setTrackingUpdateInterval)"):].splitlines()[0]
    setter = hds[hds.index("void setTrackingUpdateInterval("):hds.index("void setTrackingEnabled(")].strip()
    runCpp(
        r"""
        #include <cassert>
        #include <climits>
        #include <cstdlib>
        #include <cstring>
        #include <string>
        class String : public std::string {
        public:
          using std::string::string;
          String() = default;
          String(std::string value) : std::string(value) {}
          bool startsWith(const char *prefix) const { return find(prefix) == 0; }
          bool operator==(const char *text) const { return strcmp(c_str(), text) == 0; }
          String substring(size_t start) const { return substr(start); }
          float toFloat() const { return static_cast<float>(atof(c_str())); }
          void trim() {
            const auto first = find_first_not_of(" \r\n\t");
            if (first == npos) { clear(); return; }
            erase(find_last_not_of(" \r\n\t") + 1);
            erase(0, first);
          }
        };
        bool b_menu, b_calibration, charging, b_beep;
        int i_cal_weight, i_button_cal_status, i_calibration;
        int tares, timers, menuTares, menuSets, reboots, writes;
        unsigned long TRACKING_UPDATE_INTERVAL = 1000;
        bool chargingUiActive() { return charging; }
        void requestRemoteTare() { ++tares; }
        void pressCircle() { ++menuTares; }
        void pressSquare() { ++menuSets; }
        void changeTimer() { ++timers; }
        void leaveMenu() { b_menu = false; }
        void reset() { ++reboots; }
        constexpr int KEY_BEEP = 0;
        void storagePutInt(int, bool) { ++writes; }
        struct { int value = -1; void setPowerSave(int next) { value = next; } } u8g2;
        struct {
          template <class... T> void println(T...) {}
          void print(const char *) {}
        } Serial;
        """,
        setter,
        "struct UsbText {",
        callback,
        r"""
          void (*buttonCircle_Pressed)() = pressCircle;
          void (*buttonSquare_Pressed)() = pressSquare;
          void (*toggleTimer)() = changeTimer;
          void dispatch(String inputString) {
        """,
        prologue, *branches,
        r"""
          }
        };
        int main() {
          UsbText usb{&setTrackingUpdateInterval};
          for (const String command : {String("tare off"), String("setup"), String("resetting"),
              String("cal01"), String("cal1 extra"), String("beeping"), String("oledon extra"),
              String("oledoff extra"), String("tare\0suffix", 11)}) {
            usb.dispatch(command);
            assert(!tares && !timers && !reboots && !b_calibration && !writes && u8g2.value == -1);
          }
          usb.dispatch(" \ttare\r\n");
          usb.dispatch("set");
          assert(tares == 1 && timers == 1);
          for (int mode = 0; mode < 3; ++mode) {
            b_menu = mode == 0;
            b_calibration = mode == 1;
            charging = mode == 2;
            usb.dispatch("tare");
            usb.dispatch("set");
            assert(menuTares == mode + 1 && menuSets == mode + 1);
          }
          charging = false;
          usb.dispatch("reset");
          assert(reboots == 1);
          usb.dispatch("cal0");
          assert(b_calibration && i_calibration == 0);
          usb.dispatch("cal1");
          assert(b_calibration && i_calibration == 1);
          usb.dispatch("beep");
          assert(b_beep && writes == 1);
          usb.dispatch("oledon");
          assert(u8g2.value == 0);
          usb.dispatch("oledoff");
          assert(u8g2.value == 1);
          for (const String command : {String("tui "), String("tui nan"), String("tui inf"),
               String("tui -1"), String("tui 1e40"), String("tui 250junk"),
               String("tui 250\0junk", 12)}) {
            usb.dispatch(command);
            assert(TRACKING_UPDATE_INTERVAL == 1000);
          }
          usb.dispatch(" \ttui 250.5 \r\n");
          assert(TRACKING_UPDATE_INTERVAL == 250);
          usb.dispatch("tui 0");
          assert(TRACKING_UPDATE_INTERVAL == 0);
          usb.dispatch("tui 4294967040");
          assert(TRACKING_UPDATE_INTERVAL == 4294967040ul);
          if (ULONG_MAX == 4294967295ul) {
            usb.dispatch("tui 4294967296");
            assert(TRACKING_UPDATE_INTERVAL == 4294967040ul);
          }
        }
        """,
    )


def main():
    usb = USB_HEADER.read_text(encoding="utf-8")
    hds = HDS_SOURCE.read_text(encoding="utf-8")

    tare = block_after(usb, 'if (inputString == "tare")')
    if "requestRemoteTare();" not in tare:
        raise AssertionError("USB text tare does not request a remote tare")
    if "b_menu || b_calibration || chargingUiActive()" not in tare:
        raise AssertionError("USB text tare lost non-weighing button behavior")

    timer = block_after(usb, 'if (inputString == "set")')
    if "toggleTimer();" not in timer:
        raise AssertionError("USB text set does not toggle the timer")
    if "b_menu || b_calibration || chargingUiActive()" not in timer:
        raise AssertionError("USB text set lost non-weighing button behavior")

    if "usbCallbacks.toggleTimer = scaleTimerLegacy;" not in hds:
        raise AssertionError("USB timer callback is not wired")

    wake = block_after(usb, 'if (inputString == "wakeinfo")')
    for value in ("esp_reset_reason()", "esp_sleep_get_wakeup_cause()",
                  "esp_sleep_get_ext1_wakeup_status()", "i_wow_interval",
                  "digitalRead(BATTERY_CHARGING)", "digitalRead(USB_DET)"):
        assert value in wake
    for mutation in ("reset();", "digitalWrite(", "pinMode(", "storagePut"):
        assert mutation not in wake

    checkRuntime(usb, hds)
    print("USB exact text actions, button routing and interval validation passed")


if __name__ == "__main__":
    main()
