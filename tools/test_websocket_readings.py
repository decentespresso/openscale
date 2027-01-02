from firmware_host import ROOT, runCpp, section


if __name__ == "__main__":
    loop = (ROOT / "src/hds.ino").read_text(encoding="utf-8").split("void loop() {", 1)[1]
    assert loop.index("processWsPendingCmds();") < loop.index("publishWebsocketReadings();")
    status = section("include/websocket.h", "void sendWebsocketStatus(", "void sendWebsocketWeightAll(")
    for field in ("grams", "voltage", "maxDrift", "percent", "timerRunning", "timerSeconds"):
        assert "readings." + field in status
    for raw in ("stopWatch.", "f_displayedValue", "f_batteryVoltage", "f_maxDriftCompensation", "batteryPercent("):
        assert raw not in status
    runCpp(
        r"""
        #include <atomic>
        #include <cassert>
        #include <mutex>
        #include <thread>

        using portMUX_TYPE = std::mutex;
        #define portMUX_INITIALIZER_UNLOCKED {}
        thread_local bool locked = false;
        void portENTER_CRITICAL(std::mutex *mux) {
          assert(!locked);
          mux->lock();
          locked = true;
        }
        void portEXIT_CRITICAL(std::mutex *mux) {
          assert(locked);
          locked = false;
          mux->unlock();
        }
        float f_displayedValue, f_batteryVoltage, f_maxDriftCompensation;
        unsigned long sequence;
        int batteryPercent() { assert(!locked); return sequence % 101; }
        struct {
          bool isRunning() { assert(!locked); return (sequence & 1) != 0; }
          unsigned long elapsed() { assert(!locked); return sequence; }
        } stopWatch;
        """,
        section("include/parameter.h", "struct WebsocketReadings {", "#endif"),
        section("include/websocket.h", "void publishWebsocketReadings()", "#endif"),
        r"""
        int main() {
          std::atomic<bool> ready{false};
          std::thread writer([&] {
            while (!ready) std::this_thread::yield();
            for (sequence = 1; sequence <= 50000; ++sequence) {
              f_displayedValue = sequence;
              f_batteryVoltage = sequence * 2;
              f_maxDriftCompensation = sequence * 3;
              publishWebsocketReadings();
            }
          });
          ready = true;
          unsigned long last = 0;
          do {
            const auto view = readWebsocketReadings();
            assert(!locked && view.timerSeconds >= last);
            last = view.timerSeconds;
            assert(view.timerRunning == ((last & 1) != 0));
            assert(view.grams == last && view.voltage == last * 2 && view.maxDrift == last * 3);
            assert(view.percent == static_cast<int>(last % 101));
          } while (last < 50000);
          writer.join();
        }
        """,
    )
    print("WebSocket status reads coherent weight, battery and timer samples")
