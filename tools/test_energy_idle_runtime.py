from firmware_host import runCpp, section
from test_energy_stage0_contract import BLE, ENERGY_IDLE_WAKE, FIRMWARE, body


def function(source, signature):
    return signature + " {" + body(source, signature) + "}\n"


def checkPower():
    runCpp(
        r"""
        #include <atomic>
        #include <initializer_list>
        #include <cassert>
        #include <cstdint>
        #include "energy_policy.h"
        #define HDS_ENABLE_ENERGY_MENU 1
        #define HDS_ENABLE_GRINDER 1
        #define IRAM_ATTR
        #define USB_DET 8
        using esp_err_t = int;
        using gpio_num_t = int;
        using TaskHandle_t = void *;
        using TickType_t = unsigned long;
        constexpr bool pdTRUE = true;
        constexpr int ESP_OK = 0, ESP_PM_CPU_FREQ_MAX = 1, ESP_PM_NO_LIGHT_SLEEP = 2;
        constexpr int BUTTON_CIRCLE = 1, BUTTON_SQUARE = 2, SCALE_DOUT = 11;
        constexpr int BATTERY_CHARGING = 10, LOW = 0, HIGH = 1, INPUT = 0, INPUT_PULLUP = 1;
        constexpr int ESP_SLEEP_WAKEUP_EXT1 = 1, ESP_SLEEP_WAKEUP_TIMER = 2;
        constexpr unsigned long ENERGY_BUTTON_RESPONSE_BOOST_MS = 50;
        struct esp_pm_config_t {
          int max_freq_mhz, min_freq_mhz;
          bool light_sleep_enable;
        } hw;
        struct Lock { int type; bool held; } locks[4];
        using esp_pm_lock_handle_t = Lock *;
        int count, failAcquire, failRelease;
        int esp_pm_configure(esp_pm_config_t *config) { hw = *config; return 0; }
        int esp_pm_lock_create(int type, int, const char *, Lock **handle) {
          assert(count < 4);
          *handle = &locks[count++];
          **handle = {type, false};
          return 0;
        }
        int esp_pm_lock_acquire(Lock *lock) {
          assert(!lock->held);
          if (failAcquire) { --failAcquire; return 1; }
          lock->held = true;
          return 0;
        }
        int esp_pm_lock_release(Lock *lock) {
          assert(lock->held);
          if (failRelease) { --failRelease; return 1; }
          lock->held = false;
          return 0;
        }
        void esp_pm_lock_delete(Lock *lock) { assert(!lock->held); }
        bool held(int type) {
          for (auto lock : locks) if (lock.type == type && lock.held) return true;
          return false;
        }
        """,
        section("include/energy_power_management.h", "class EnergyPowerManagement", "\n#else"),
        section("include/parameter.h", "struct EnergyIdleState", "portMUX_TYPE energyActivityMux"),
        r"""
        EnergyPolicy energyPolicy;
        EnergyPowerManagement energyPowerManagement;
        struct { void println(const char *) {} } Serial;
        bool b_softSleep, b_ota, b_pullOtaRunning, b_menu, b_calibration, b_showChargingUI;
        bool b_is_charging, b_usbLinked, attached, grinder, pending, failOnWake, badPins;
        int GPIO_power_on_with = 1, activeButton, cause, extMask, waits, restores, notifications;
        unsigned long now = 10000, timeout = 100;
        unsigned long millis() { return now; }
        bool grinderRuntimeKeepsAwake() { return grinder; }
        void xTaskNotifyGive(TaskHandle_t task) { assert(task == energyIdle.mainTask); ++notifications; }
        int digitalRead(int pin) {
          assert(!energyIdle.wakePinsNeedRestore);
          return ((pin == USB_DET && attached) || pin == activeButton) ? LOW : HIGH;
        }
        void pinMode(int, int) {}
        int esp_sleep_get_wakeup_cause() { return cause; }
        int esp_sleep_get_ext1_wakeup_status() { return extMask; }
        uint64_t energyLightSleepWakePinMask(int pin) { return 1ULL << pin; }
        bool restoreEnergyLightSleepWakePins(uint64_t mask) {
          assert(mask == 0x806);
          ++restores;
          return !badPins;
        }
        bool setEnergyLightSleepEnabled(bool on) {
          assert(!energyIdle.wakePinsNeedRestore);
          return energyPowerManagement.applyLightSleepSetting(on);
        }
        bool clearEnergyLightSleepProfileSelection() {
          energyPolicy.settings.select(EnergyFeature::LightSleep, false);
          return true;
        }
        bool energyMainLoopHasPendingWork() { return pending; }
        unsigned long energyMainLoopWaitMs(unsigned long) { return timeout; }
        TickType_t pdMS_TO_TICKS(unsigned long ms) { return ms; }
        """,
        function(ENERGY_IDLE_WAKE, "static esp_err_t IRAM_ATTR energyMainLoopWakeAfterLightSleep(int64_t sleptUs, void *context)"),
        function(FIRMWARE, "bool anyScaleButtonPressed()"),
        function(FIRMWARE, "bool energyLightSleepButtonWake(uint64_t wakeMask)"),
        function(FIRMWARE, "bool serviceEnergyLightSleepWakeRestore()"),
        function(FIRMWARE, "bool energySerialTransportActive()"),
        function(FIRMWARE, "bool energyLightSleepAllowedByUsbPolicy()"),
        function(FIRMWARE, "bool energyUsbSleepTestActive()"),
        function(FIRMWARE, "bool energyMainLoopCanBlock()"),
        function(FIRMWARE, "bool energyResponsiveButtonBoostActive(unsigned long now)"),
        function(FIRMWARE, "bool setEnergyPerformanceCritical(bool required)"),
        function(FIRMWARE, "void serviceEnergyPowerManagement()"),
        r"""
        void ulTaskNotifyTake(bool clear, TickType_t ticks) {
          assert(clear && ticks == timeout);
          assert(held(ESP_PM_NO_LIGHT_SLEEP) == energyIdle.buttonGestureActive);
          assert(held(ESP_PM_CPU_FREQ_MAX) == energyIdle.buttonGestureActive);
          ++waits;
          if (failOnWake) {
            energyMainLoopWakeAfterLightSleep(2000, &energyIdle);
            failAcquire = 1;
          }
        }
        """,
        function(FIRMWARE, "void waitForEnergyMainLoopWork()"),
        r"""
        void checkWait(bool eligible) {
          serviceEnergyPowerManagement();
          assert(held(ESP_PM_NO_LIGHT_SLEEP));
          const int before = waits;
          waitForEnergyMainLoopWork();
          assert(waits == before + eligible);
          assert(held(ESP_PM_NO_LIGHT_SLEEP));
        }
        void enable() {
          energyPolicy.settings.select(EnergyFeature::LightSleep, true);
          assert(setEnergyLightSleepEnabled(true));
        }
        int main() {
          energyIdle.mainTask = &energyIdle;
          energyIdle.rtcWakeMask = 0x806;
          assert(energyPowerManagement.begin() && !hw.light_sleep_enable);
          assert(setEnergyLightSleepEnabled(false));
          checkWait(false);
          enable();
          assert(hw.light_sleep_enable && hw.min_freq_mhz == 80 && count == 4);
          checkWait(true);
          b_softSleep = true;
          checkWait(true);
          b_softSleep = false;
          for (bool *busy : {&b_ota, &b_pullOtaRunning, &b_menu, &b_calibration, &grinder,
                             &attached, &b_showChargingUI, &b_is_charging, &pending}) {
            *busy = true;
            checkWait(false);
            *busy = false;
          }
          attached = true;
          energyPolicy.settings.select(EnergyFeature::UsbSleepTest, true);
          checkWait(true);
          energyPolicy.settings.select(EnergyFeature::UsbSleepTest, false);
          attached = false;
          timeout = 0;
          checkWait(false);
          timeout = 2;
          energyIdle.buttonGestureActive = true;
          energyIdle.lastButtonActivityAt = now;
          checkWait(true);
          energyIdle.buttonGestureActive = false;
          cause = ESP_SLEEP_WAKEUP_EXT1;
          extMask = 2;
          energyMainLoopWakeAfterLightSleep(10000, &energyIdle);
          energyMainLoopWakeAfterLightSleep(0, &energyIdle);
          assert(notifications == 1 && serviceEnergyLightSleepWakeRestore());
          assert(restores == 1 && energyIdle.lightSleepButtonWakeCount == 1);
          energyMainLoopWakeAfterLightSleep(0, &energyIdle);
          assert(!serviceEnergyLightSleepWakeRestore() && restores == 1 && notifications == 1);
          cause = ESP_SLEEP_WAKEUP_TIMER;
          activeButton = BUTTON_SQUARE;
          energyMainLoopWakeAfterLightSleep(5000, &energyIdle);
          assert(serviceEnergyLightSleepWakeRestore() && energyIdle.lightSleepButtonWakeCount == 2);
          assert(energyIdle.lastLightSleepWakeMask == 0);
          activeButton = 0;
          energyIdle.buttonGestureActive = false;
          energyMainLoopWakeAfterLightSleep(5000, &energyIdle);
          assert(!serviceEnergyLightSleepWakeRestore() && restores == 3);
          failRelease = 1;
          checkWait(false);
          assert(!energyMainLoopCanBlock());
          enable();
          failOnWake = true;
          checkWait(true);
          assert(restores == 4 && !energyMainLoopCanBlock());
          enable();
          badPins = true;
          energyMainLoopWakeAfterLightSleep(5000, &energyIdle);
          assert(!serviceEnergyLightSleepWakeRestore() && !energyMainLoopCanBlock());
        }
        """,
    )


def checkResponses():
    runCpp(
        r"""
        #include <cassert>
        #include <initializer_list>
        #include "energy_runtime_policy.h"
        #include "ble_fff4_queue.h"
        #define HDS_ENABLE_ENERGY_MENU 1
        #define CONFIG_NIMBLE_ENABLED 1
        BleFff4Queue bleFff4Queue;
        int bleFff4Mux, responses, disconnects, notifications;
        void portENTER_CRITICAL(int *lock) { assert(!*lock); *lock = 1; }
        void portEXIT_CRITICAL(int *lock) { assert(*lock); *lock = 0; }
        unsigned long now = 10000, t_firstConnect, t_heartBeat, bleStatusRequestAt;
        unsigned long millis() { return now; }
        uint16_t bleStatusResponsesPending, bleVoltageResponsesPending;
        uint16_t connId, bleFff4SubscriptionHandle;
        uint32_t bleFff4ConnectionGeneration;
        bool bleNotifyFailureLogged, bleDirectNotifyRequired, deviceConnected;
        int bleState;
        constexpr int BLE_GAP_ROLE_SLAVE = 1, CONNECTED = 1;
        struct ble_gap_conn_desc { int role; uint16_t conn_handle; };
        using BLECharacteristic = int;
        struct {
          uint16_t getConnId() { return 4; }
          void removePeerDevice(int, bool) {}
          void disconnect(int connection, int) {
            assert(!bleFff4Mux && connection == connId);
            ++disconnects;
          }
        } server, *pServer = &server;
        struct {
          template<typename ...A> void printf(A...) {}
          template<typename ...A> void print(A...) {}
          template<typename ...A> void println(A...) {}
        } Serial;
        void sendBleLedResponse(uint32_t generation) {
          assert(!bleFff4Mux && generation == bleFff4ConnectionGeneration);
          ++responses;
        }
        void syncAppPromptConnection(int) {}
        bool bleHasLiveClient() { return connId != 0xFFFF; }
        void notifyEnergyMainLoop() { assert(!bleFff4Mux); ++notifications; }
        """,
        section("include/ble.h", "const unsigned long BLE_STATUS_RESPONSE_TIMEOUT", "unsigned long t_lastDisconnectAttempt"),
        function(BLE, "static bool bleFff4RoomLocked()"),
        function(BLE, "static bool bleUncountedPeerOnHost(uint16_t handle)"),
        function(BLE, "void adoptBleFff4ConnectionFromSubscription(uint16_t connectionHandle)"),
        function(BLE, "void onSubscribe(BLECharacteristic *pCharacteristic, ble_gap_conn_desc *desc, uint16_t subValue)"),
        function(BLE, "void queueBleStatusResponse()"),
        function(BLE, "unsigned long bleResponseWaitMs(unsigned long now)"),
        function(BLE, "void processBleStatusResponse()"),
        r"""
        int main() {
          for (bool adopted : {false, true}) {
            connId = adopted ? 0xFFFF : 4;
            bleFff4SubscriptionHandle = 0xFFFF;
            notifications = responses = 0;
            queueBleStatusResponse();
            assert(bleResponseWaitMs(now) == 2000);
            now += 1999;
            processBleStatusResponse();
            assert(!disconnects && !responses && bleResponseWaitMs(now) == 1);
            ble_gap_conn_desc client{BLE_GAP_ROLE_SLAVE, 4};
            onSubscribe(nullptr, &client, 1);
            assert(notifications == 2 && bleResponseWaitMs(now) == 0);
            bleFff4Queue.count = BleFff4Queue::capacity;
            processBleStatusResponse();
            assert(!responses && bleStatusResponsesPending == 1);
            bleFff4Queue.clear();
            processBleStatusResponse();
            assert(responses == 1 && !disconnects && bleResponseWaitMs(now) == UINT32_MAX);
            bleFff4Queue.count = 1;
            onSubscribe(nullptr, &client, 0);
            assert(!bleFff4Queue.count && bleFff4SubscriptionHandle == 0xffff);
          }
          bleFff4SubscriptionHandle = 0xFFFF;
          queueBleStatusResponse();
          now += 2000;
          assert(bleResponseWaitMs(now) == 0);
          processBleStatusResponse();
          assert(disconnects == 1 && bleResponseWaitMs(now) == UINT32_MAX);
          bleVoltageResponsesPending = 1;
          assert(bleResponseWaitMs(now) == 0);
        }
        """,
    )


if __name__ == "__main__":
    checkPower()
    checkResponses()
    print("Light Sleep PM locks, wake restoration and BLE response scheduling passed")
