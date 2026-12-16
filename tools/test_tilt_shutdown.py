from firmware_host import runCpp, section


if __name__ == "__main__":
    runCpp(
        """
        #include <cassert>
        #include <climits>
        #define V8_0
        #define USB_DET 8
        #define ACC_BMA400
        #define LOW 0
        unsigned long now;
        unsigned long millis() { return now; }
        bool plugged, b_is_charging, b_softSleep;
        char *c_battery;
        int batteryPercent() { return 50; }
        int digitalRead(int) { return !plugged; }
        int idleStops, tiltStops;
        void shut_down_now() { ++idleStops; }
        unsigned long t_power_off_gyro;
        void sendBlePowerOff(int reason) { assert(reason == 4); ++tiltStops; }
        """,
        section("include/power.h", "void power_off_gyro(int sec)", "\n}\n#endif") + "\n}",
        section("include/power.h", "void checkBattery()", "\n}\n#endif") + "\n}",
        """
        void expectFreshTiltTimer() {
          power_off_gyro(10);
          now += 9999;
          power_off_gyro(10);
          assert(!tiltStops && !idleStops);
          now += 1;
          power_off_gyro(10);
          assert(tiltStops == 1 && idleStops == 1);
          tiltStops = idleStops = 0;
        }

        int main() {
          now = 1000;
          idleStops = 0;
          power_off_gyro(-1);
          plugged = true;
          checkBattery();
          now += 30000;
          power_off_gyro(-1);
          power_off_gyro(10);
          plugged = false;
          checkBattery();
          expectFreshTiltTimer();
          power_off_gyro(-1);
          b_softSleep = true;
          checkBattery();
          now += 30000;
          b_softSleep = false;
          checkBattery();
          expectFreshTiltTimer();
          now = ULONG_MAX - 1000;
          power_off_gyro(-1);
          now += 11500;
          power_off_gyro(10);
          assert(tiltStops == 1 && idleStops == 1);
        }
        """,
    )
    print("tilt shutdown timing checks passed")
