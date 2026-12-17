from firmware_host import runCpp, section


if __name__ == "__main__":
    runCpp(
        """
        #include <cassert>
        #include <climits>
        #include <initializer_list>
        #include <cmath>
        #include <cstdint>
        #include <string>
        using String = std::string;
        struct Log {
          template<typename... Args> void print(Args...) {}
          template<typename... Args> void println(Args...) {}
        } Serial;
        #define DEFAULT_SIGNAL_TIMEOUT_MS 300
        #define BUTTON_CIRCLE 7
        #define BUTTON_SQUARE 2
        bool b_menu, b_calibration, b_weight_quick_zero, b_tareByButton, b_btnFuncWhileConnected;
        float f_current_raw_value;
        unsigned long t_quickZeroStart, t_tareByButton, t_menuExitTime, clockValue;
        uint32_t millis() { return clockValue; }
        bool bleHasLiveClient() { return false; }
        int usb, timer;
        void sendUsbButton(int number, int) { usb += number == 1 ? BUTTON_CIRCLE : BUTTON_SQUARE; }
        void sendBleButton(int, int) { assert(false); }
        void scaleTimer() { ++timer; }
        """,
        section("include/finger_detection.h", "#define TOTAL_SAMPLES", "\n}\n\n#endif") + "\n}",
        """
        void trace(int button, int rate, int hold, float finalWeight, bool accepted,
                   int gapStart = 0, int gapEnd = 0, int sampleOffset = 0) {
          clockValue = ULONG_MAX == UINT32_MAX ? UINT32_MAX - 100 : 10000;
          t_menuExitTime = millis() - 2000;
          f_current_raw_value = 0;
          timer = usb = 0;
          b_tareByButton = false;
          startPressSampling(button);
          for (int ms = 1; ms < hold + 900; ++ms) {
            ++clockValue;
            if (ms == hold) onButtonReleased(button);
            if (ms > gapStart && ms < gapEnd) continue;
            const int sampleMs = ms + sampleOffset;
            if (sampleMs * rate / 1000 != (sampleMs - 1) * rate / 1000) {
              f_current_raw_value = ms < hold ? 6.0f : finalWeight;
              updatePressSampling();
            }
          }
          assert(usb == (accepted ? button : 0));
          assert(b_tareByButton == (accepted && button == BUTTON_CIRCLE));
          assert(timer == (accepted && button == BUTTON_SQUARE));
        }
        int main() {
          for (int button : {BUTTON_CIRCLE, BUTTON_SQUARE}) {
            trace(button, 10, 80, 0, true, 0, 0, 95);
            for (int rate : {10, 40, 80}) {
              trace(button, rate, 200, 0, true);
              trace(button, rate, 700, 0, true);
              trace(button, rate, 200, 4, false);
              trace(button, rate, 900, 0, false);
              trace(button, rate, 400, 0, false, 200, 600);
              trace(button, rate, 400, 0, false, 700, 1200);
              trace(button, rate, 400, 0, true);
            }
          }
        }
        """,
    )
    print("button sampling checks passed")
