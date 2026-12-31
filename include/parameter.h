#ifndef PARAMETER_H
#define PARAMETER_H
//declaration
#include <Arduino.h>
#include <atomic>
#include <Preferences.h>
#include <math.h>
#include <mutex>
#include "calibration_validation.h"
#include "integration_state.h"

IntegrationMode activeIntegration = IntegrationMode::None;
IntegrationMode selectedIntegration = IntegrationMode::None;
#include "app_prompt_state.h"
#include "app_prompt_scroll.h"
#if defined(CONFIG_NIMBLE_ENABLED)
#include <nimble/nimble_npl.h>
#include "ble_fff4_queue.h"
#endif

portMUX_TYPE appPromptMux = portMUX_INITIALIZER_UNLOCKED;
volatile AppPromptState appPromptState;
volatile bool appTextEnabled = false;
AppPromptScrollState appPromptScrollState;
#if HDS_FEATURE_WIFI
#include "wifi_setup.h"

portMUX_TYPE wifiSetupMux = portMUX_INITIALIZER_UNLOCKED;
StaticSemaphore_t wifiRadioMutexStorage;
StaticSemaphore_t wifiSettingsMutexStorage;
SemaphoreHandle_t wifiRadioMutex = nullptr;
SemaphoreHandle_t wifiSettingsMutex = nullptr;
volatile std::atomic<TaskHandle_t> wifiWorkerTask{nullptr};
volatile bool wifiWorkerStarting = false;
volatile bool wifiWorkerStartRequested = false;
volatile std::atomic<bool> wifiWorkerStopRequested{false};
volatile bool wifiOperationReserved = false;
volatile WifiSetupRequest wifiPendingRequest;
volatile WifiSetupStatus wifiSetupStatus;
volatile WifiScanResult wifiScanResult;
volatile uint32_t wifiGotIpGeneration = 0;
volatile uint32_t wifiDisconnectGeneration = 0;
volatile uint16_t wifiDisconnectReason = 0;
volatile bool wifiStaAssociated = false;
WifiSetupRuntime wifiSetupRuntime;
#endif

#include "auto_off_activity.h"
#include "energy_runtime_policy.h"
#include "pull_ota_target.h"
#include "fuel_gauge.h"
#if HDS_ENABLE_ENERGY_MENU
#include "energy_policy.h"
#include "energy_power_management.h"
#endif

Preferences settingsPreferences;
struct PowerCadenceState {
  CadenceGate autoOff;
  CadenceGate chargeCheck;
  uint32_t fuelGaugeSampleSequence = 0;
  BatterySampleGate batterySamples;
  uint32_t batterySampleSequence = 0;
  uint8_t batteryReadFailures = 0;
};
PowerCadenceState powerCadence;
struct ScaleSignalState {
  unsigned long lastSampleAt = 0;
  unsigned long lastWeightAt = 0;
  uint32_t lastConversionSequence = 0;
  bool invalid = false;
  bool tareConfirmed = false;
  bool hasDisplayWeight = false;
};
ScaleSignalState scaleSignal;
static inline void rejectScaleSignal();
AutoOffWeightActivityTracker autoOffWeightActivity;
#if HDS_ENABLE_ENERGY_MENU
EnergyPolicy energyPolicy;
EnergyPowerManagement energyPowerManagement;
struct EnergyRuntimeState {
  OledFrameGate oledFrames;
  CadenceGate oledIdle;
  DisplayIdleMode displayMode = DisplayIdleMode::Active;
  volatile std::atomic<bool> explicitDisplayOff{false};
  volatile std::atomic<uint8_t> requestedDisplayContrast{255};
};
EnergyRuntimeState energyRuntime;
struct EnergyIdleState {
  TaskHandle_t mainTask = nullptr;
  bool wakeInterruptsAttached = false;
  bool lightSleepCallbackRegistered = false;
  bool scaleWakeEnabled = true;
  bool usbWakeEnabled = true;
  bool scaleWakeFallback = false;
  bool circleButtonWakeFallback = false;
  bool squareButtonWakeFallback = false;
  bool usbWakeFallback = false;
  uint64_t rtcWakeMask = 0;
  volatile std::atomic<uint32_t> wakePinsNeedRestore{0};
  bool buttonGestureActive = false;
  unsigned long lastButtonActivityAt = 0;
  unsigned long lastButtonPoll = 0;
  unsigned long lastScaleData = 0;
  unsigned long lastScaleRecovery = 0;
  unsigned long lastWeightTick = 0;
  uint64_t lastLightSleepWakeMask = 0;
  unsigned long lastLightSleepButtonWakeAt = 0;
  unsigned long lastLightSleepButtonPollAt = 0;
  unsigned long lastLightSleepButtonEventAt = 0;
  uint32_t lightSleepButtonWakeCount = 0;
  bool lightSleepButtonTracePending = false;
};
EnergyIdleState energyIdle;
portMUX_TYPE energyActivityMux = portMUX_INITIALIZER_UNLOCKED;
volatile bool energyActivityPending = false;

inline void notifyEnergyMainLoop() {
  TaskHandle_t mainTask = energyIdle.mainTask;
  if (mainTask != nullptr) {
    xTaskNotifyGive(mainTask);
  }
}

inline void clearPendingEnergyActivity() {
  portENTER_CRITICAL(&energyActivityMux);
  energyActivityPending = false;
  portEXIT_CRITICAL(&energyActivityMux);
}

inline void recordEnergyActivity() {
  portENTER_CRITICAL(&energyActivityMux);
  energyActivityPending = true;
  portEXIT_CRITICAL(&energyActivityMux);
}

inline void processEnergyActivities(unsigned long now) {
  portENTER_CRITICAL(&energyActivityMux);
  const bool pending = energyActivityPending;
  energyActivityPending = false;
  portEXIT_CRITICAL(&energyActivityMux);
  if (pending && energyPolicy.settings.enabled(EnergyFeature::OledIdle)) energyPolicy.recordActivity(now);
}

inline void invalidateEnergyOledFrame() {
  if (!energyPolicy.settings.enabled(EnergyFeature::OledRedraw)) return;
  energyRuntime.oledFrames.invalidate();
}
#else
inline void recordEnergyActivity() {}
inline void invalidateEnergyOledFrame() {}
#endif

//ble
volatile std::atomic<bool> b_ble_enabled{false};
volatile uint16_t bleFff4SubscriptionHandle = 0xFFFF;
volatile std::atomic<uint16_t> bleStatusResponsesPending{0};
volatile std::atomic<uint16_t> bleVoltageResponsesPending{0};
volatile unsigned long bleStatusRequestAt = 0;
volatile bool bleNotifyFailureLogged = false;
volatile bool bleDirectNotifyRequired = false;
volatile uint32_t bleFff4ConnectionGeneration = 0;
#if defined(CONFIG_NIMBLE_ENABLED)
volatile BleFff4Queue bleFff4Queue;
ble_npl_event bleFff4Event{};
#endif
volatile bool bleGyroResponsePending = false;
volatile std::atomic<bool> bleDisconnectWorkPending{false};
portMUX_TYPE bleFff4Mux = portMUX_INITIALIZER_UNLOCKED;
volatile bool b_usbweight_enabled = false;
unsigned long weightBleNotifyInterval = 100;  // BLE notify interval (ms). Fixed at 100ms (10Hz); not runtime-configurable over BLE.
volatile unsigned long weightUsbNotifyInterval = 100;  // USB binary notify interval (ms)
unsigned long weightTextNotifyInterval = 1000;  // USB text/debug line interval (ms)
// Base period of the unified weight-output tick. One grid timer drives every
// interface; each sends every (its NotifyInterval / base) ticks. All the
// per-interface intervals above (and the WS ones below) are multiples of this.
const unsigned long WEIGHT_BASE_INTERVAL_MS = 100;
const unsigned long WEBSOCKET_2HZ_NOTIFY_INTERVAL_MS = 500;
const unsigned long WEBSOCKET_5HZ_NOTIFY_INTERVAL_MS = 200;
const unsigned long WEBSOCKET_10HZ_NOTIFY_INTERVAL_MS = 100;
const unsigned long WEBSOCKET_DEFAULT_NOTIFY_INTERVAL_MS = WEBSOCKET_2HZ_NOTIFY_INTERVAL_MS;
volatile std::atomic<unsigned long> weightWebsocketNotifyInterval{WEBSOCKET_DEFAULT_NOTIFY_INTERVAL_MS};
volatile std::atomic<bool> b_websocketEventsEnabled{false};
volatile std::atomic<bool> b_websocketLowPowerEnabled{false};
std::atomic<uint8_t> g_websocketClientCount{0};

inline bool websocketHasClients() {
  return g_websocketClientCount.load(std::memory_order_relaxed) > 0;
}

#if HDS_FEATURE_WEBSOCKET
volatile std::atomic<uint32_t> wsBroadcastHeapSkips{0};
volatile std::atomic<unsigned long> wsBroadcastLastLog{0};
struct WebsocketReadings {
  float grams;
  float voltage;
  float maxDrift;
  int percent;
  bool timerRunning;
  unsigned long timerSeconds;
};
portMUX_TYPE websocketReadingsMux = portMUX_INITIALIZER_UNLOCKED;
volatile WebsocketReadings websocketReadings{};
#endif

#if HDS_ENABLE_HDS_DRS
#include "hds_drs_wire.h"
class BLECharacteristic;
BLECharacteristic *drsCharacteristic = nullptr;
DrsWire::Session drsSession;
unsigned long drsLastFrame = 0;
uint8_t drsFrameId = 0;
volatile uint8_t drsInbox[DrsWire::maxWrite]{};
volatile uint8_t drsInboxSize = 0;
volatile uint32_t drsInboxGeneration = 0;
volatile uint16_t drsSubscriber = 0xffff;
volatile uint32_t drsSubscription = 0;
uint32_t drsActiveSubscription = 0;
#include "hds_drs_guide_transfer_types.h"
volatile std::atomic<bool> drsApiBle{false};
#include "hds_drs_controls.h"
DrsControls drsUi{};
DrsGuideRecipe drsGuideCustomRecipe{};
const DrsGuideRecipe *drsGuideActiveRecipe = nullptr;
uint8_t drsGuideBrewChoice = 0;
uint32_t drsGuideRevision = 0;
DrsGuideGhost drsGuideGhost{};
DrsGuideRun drsGuideRun{};
AppPromptScrollState drsGuideCueScroll;
volatile DrsGuideTransferStatus drsGuideTransferShared{};
DrsGuideTransferPayload *volatile drsGuidePendingPayload = nullptr;
portMUX_TYPE drsGuideTransferMux = portMUX_INITIALIZER_UNLOCKED;

enum class DrsShotPhase : uint8_t { Idle, Waiting, Brewing, Finished };
enum class DrsRecipeStart : uint8_t { Idle, Requested, AwaitingTare, AwaitingWater, Failed, CancelledTare };
enum class DrsBrewStartPhase : uint8_t { Idle, Taring, AwaitingWater, AwaitingDrop, TareFailed };
enum class DrsGuideDisplayPhase : uint8_t { None, Setup, Taring, Ready, Pour, Wait, Drawdown, Finished, TareFailed, AwaitingWater };
enum class DrsGuidePaceState : uint8_t { None, Below, InRange, Above };

struct DrsGuideSnapshot {
  char name[drsGuideNameSize];
  char cue[drsGuideCueSize];
  DrsGuideDisplayPhase phase;
  uint8_t step;
  uint8_t count;
  uint16_t targetDg;
  uint16_t doseDg;
  uint16_t nextDg;
  uint16_t paceRateDg;
  int16_t paceDg;
  DrsGuidePaceState paceState;
  uint16_t previousTargetDg;
  uint32_t remainingMs;
  bool reached;
  bool overshot;
  bool missedAny;
};

struct DrsBrewResult {
  float weight, ratio, averageFlow, peakFlow;
  unsigned long seconds;
  bool valid;
};

struct DrsShotTiming {
  uint32_t id;
  uint32_t originMs;
  uint32_t sampleMs;
  uint32_t timerStartMs;
  bool sampleValid;
  bool timerStarted;
  bool fallingSample;
};

inline bool drsHasTraceSample(const DrsShotTiming &timing) {
  return timing.sampleValid || timing.fallingSample;
}

inline uint32_t drsBleSampleMs(const DrsShotTiming &timing) {
  return drsHasTraceSample(timing) ? timing.sampleMs : UINT32_MAX;
}

struct DrsStatusSnapshot {
  bool enabled;
  bool extraction;
  int mode;
  float weight;
  float flow;
  float ratio;
  float dose;
  unsigned long timer;
  bool timerRunning;
  DrsShotPhase shotPhase;
  DrsShotTiming shotTiming;
  uint32_t firstDropMs;
  bool firstDropSeen;
  float shotDose;
  float shotTarget;
  uint8_t precision;
  DrsBrewResult result;
  DrsGuideSnapshot guide;
  DrsBrewStartPhase start;
  int shotMode;
  uint32_t guideRevision;
};
volatile DrsStatusSnapshot drsStatusSnapshot{};
portMUX_TYPE drsStatusMux = portMUX_INITIALIZER_UNLOCKED;
DrsRecipeStart drsRecipeStart = DrsRecipeStart::Idle;
unsigned long drsRecipeStartAt = 0;
DrsGuideSignal drsRecipeWater{}, drsRecipeLift{};
bool drsWebTarePending = false;
float drsPourLastWeight = 0.0f;
float drsPourStableWeight = 0.0f;
unsigned long drsPourStableSince = 0;
bool drsPourStable = false;
float drsExtractionWeight = 0.0f;
struct DrsFlowWindow {
  struct Sample {
    unsigned long at;
    float weight;
  };
  static constexpr unsigned int capacity = 12;
  Sample samples[capacity];
  unsigned int next;
  unsigned int count;
};
struct {
  unsigned long since;
  unsigned long last;
  float peak;
} drsPourStart{};
struct DrsBrewCapture {
  DrsWire::EspressoProfile profile;
  float startWeight;
  float lastWeight;
  float dose;
  float targetWeight;
  float firstFlowWeight;
  float lastFlowWeight;
  float peakFlow;
  float fallingWeight;
  unsigned long firstFlowAt;
  unsigned long lastFlowAt;
  unsigned long fallStableSince;
  bool hasDrink;
  bool falling;
  uint8_t mode;
  uint8_t precision;
};
enum class DrsTargetState { None, Near, Reached };
DrsFlowWindow drsFlowWindow{};
DrsBrewCapture drsBrewCapture{};
DrsBrewResult drsBrewResult{};
DrsShotTiming drsShotTiming{};
struct {
  float cupWeight;
  unsigned long settledSince;
  unsigned long lastSampleAt;
  bool waiting;
  bool settling;
} drsEspressoRearm{};
uint32_t drsShotSequence = 0;
bool drsUseDefaultDose = true;
bool drsEspressoPrimeTarePending = false;
bool drsEspressoAwaitingDrop = false;
unsigned long drsEspressoCupTaredAt = 0;
int drsBrewMode = 0;
float drsPourDose = 16.0f;
float drsEspressoDose = 18.0f;
constexpr uint8_t drsTargetRatioDefault = 20;
uint8_t drsEspressoTargetRatio = drsTargetRatioDefault;
bool drsEspressoTargetEnabled = false;
#endif

// Websocket pending-command mask. Set on the AsyncTCP task by the WS event
// callback; drained on the main loop. Defers hardware-touching ops (u8g2,
// stopWatch, power-rail GPIOs) so they never race the main loop.
const uint32_t WSP_DISPLAY_ON  = 1u << 0;
const uint32_t WSP_DISPLAY_OFF = 1u << 1;
const uint32_t WSP_LOWPWR_ON   = 1u << 2;
const uint32_t WSP_LOWPWR_OFF  = 1u << 3;
const uint32_t WSP_SLEEP_ON    = 1u << 4;
const uint32_t WSP_SLEEP_OFF   = 1u << 5;
const uint32_t WSP_POWER_OFF   = 1u << 6;
const uint32_t WSP_TIMER_START = 1u << 7;
const uint32_t WSP_TIMER_STOP  = 1u << 8;
const uint32_t WSP_TIMER_ZERO  = 1u << 9;
const uint32_t WSP_SET_SAMPLES = 1u << 10;
const uint32_t WSP_WIFI_UPDATE = 1u << 11;
const uint32_t WSP_CALIBRATION_MANUAL = 1u << 26;
const uint32_t WSP_CALIBRATION_SMART  = 1u << 27;
const uint32_t WSP_CALIBRATION = WSP_CALIBRATION_MANUAL | WSP_CALIBRATION_SMART;
const uint32_t WSP_RESET       = 1u << 12;
const uint32_t WSP_BLE_BEEP    = 1u << 25;
const uint32_t WSP_BLE_GYRO    = 1u << 13;
const uint32_t WSP_OTA_RESET   = 1u << 14;
const uint32_t WSP_DISPLAY_RESTORE = 1u << 15;
#if HDS_ENABLE_HDS_DRS
const uint32_t WSP_DRS_EXTRACT_ON     = 1u << 16;
const uint32_t WSP_DRS_EXTRACT_OFF    = 1u << 17;
const uint32_t WSP_DRS_EXTRACT_TOGGLE = 1u << 18;
const uint32_t WSP_DRS_MODE_POUR      = 1u << 19;
const uint32_t WSP_DRS_MODE_ESPRESSO  = 1u << 20;
const uint32_t WSP_DRS_TIMER_START    = 1u << 21;
const uint32_t WSP_DRS_TIMER_STOP     = 1u << 22;
const uint32_t WSP_DRS_TIMER_ZERO     = 1u << 23;
const uint32_t WSP_DRS_TARE           = 1u << 24;
const uint32_t WSP_DRS_RECIPE_START   = 1u << 29;
const uint32_t WSP_DRS_BREW_START     = 1u << 28;
volatile DrsWire::EspressoProfile pendingDrsProfile{};
constexpr uint32_t WSP_DRS_EXTRACTION = WSP_DRS_EXTRACT_ON | WSP_DRS_EXTRACT_OFF | WSP_DRS_EXTRACT_TOGGLE;
constexpr uint32_t WSP_DRS_MODE = WSP_DRS_MODE_POUR | WSP_DRS_MODE_ESPRESSO;
constexpr uint32_t WSP_DRS_TIMER = WSP_DRS_TIMER_START | WSP_DRS_TIMER_STOP | WSP_DRS_TIMER_ZERO |
                                  WSP_DRS_RECIPE_START | WSP_DRS_BREW_START;
static_assert(((WSP_DRS_TIMER | WSP_DRS_EXTRACTION | WSP_DRS_MODE | WSP_DRS_TARE) &
               (WSP_BLE_BEEP | WSP_CALIBRATION)) == 0);
#endif
portMUX_TYPE wsPendingMux = portMUX_INITIALIZER_UNLOCKED;
volatile std::atomic<uint32_t> wsPendingMask{0};
volatile uint8_t pendingSamplesInUse = 0;
volatile uint8_t pendingOtaTargetMajor = 0;
volatile uint8_t pendingOtaTargetMinor = 0;
volatile uint8_t pendingOtaTargetPatch = 0;
volatile bool pendingOtaTargetPresent = false;
volatile bool pendingOtaDispatching = false;
volatile uint8_t requestedOtaTargetMajor = 0;
volatile uint8_t requestedOtaTargetMinor = 0;
volatile uint8_t requestedOtaTargetPatch = 0;
volatile bool requestedOtaTargetPresent = false;
volatile unsigned long pendingResetAt = 0;
volatile unsigned long pendingOtaResetAt = 0;
std::mutex otaDispatchMutex;
#if HDS_FEATURE_ELEGANT_OTA && HDS_FEATURE_LITTLEFS
struct LittleFsUpload;
LittleFsUpload *volatile littleFsUpload = nullptr;
std::mutex littleFsUploadMutex;
volatile std::atomic<bool> littleFsUploadWork{false};
volatile std::atomic<unsigned> webFilesystemReaders{0};
#endif

const uint8_t OTA_DISPLAY_NONE = 0;
const uint8_t OTA_DISPLAY_PROGRESS = 1;
const uint8_t OTA_DISPLAY_SUCCESS = 2;
const uint8_t OTA_DISPLAY_FAILURE = 3;
const uint8_t OTA_DISPLAY_RETRY = 4;
const unsigned long OTA_RUNTIME_PAUSE_TIMEOUT_MS = 10000;
portMUX_TYPE otaDisplayMux = portMUX_INITIALIZER_UNLOCKED;
volatile uint8_t otaDisplayState = OTA_DISPLAY_NONE;
volatile uint8_t otaDisplayPercent = 0;
volatile unsigned long otaActivityAt = 0;
volatile bool otaRuntimePaused = false;
bool elegantOtaUploadClaimed = false;

inline bool otaRuntimeIsPaused() {
  portENTER_CRITICAL(&otaDisplayMux);
  const bool paused = otaRuntimePaused;
  portEXIT_CRITICAL(&otaDisplayMux);
  return paused;
}

inline void setOtaRuntimePaused(bool paused) {
  portENTER_CRITICAL(&otaDisplayMux);
  otaRuntimePaused = paused;
  portEXIT_CRITICAL(&otaDisplayMux);
}

inline void remoteQueueResetAt(unsigned long resetAt) {
  portENTER_CRITICAL(&wsPendingMux);
  pendingResetAt = resetAt;
  wsPendingMask |= WSP_RESET;
  portEXIT_CRITICAL(&wsPendingMux);
#if HDS_ENABLE_ENERGY_MENU
  notifyEnergyMainLoop();
#endif
}

inline void remoteQueueOtaResetAt(unsigned long resetAt) {
  portENTER_CRITICAL(&wsPendingMux);
  pendingOtaResetAt = resetAt;
  wsPendingMask |= WSP_OTA_RESET;
  portEXIT_CRITICAL(&wsPendingMux);
#if HDS_ENABLE_ENERGY_MENU
  notifyEnergyMainLoop();
#endif
}

int i_onWrite_counter = 0;
volatile std::atomic<unsigned long> t_heartBeat{0};
volatile std::atomic<unsigned long> t_firstConnect{0};
volatile std::atomic<bool> b_requireHeartBeat{true};
volatile std::atomic<bool> b_screenFlipped{false};
volatile std::atomic<bool> b_timeOnTop{false};
volatile std::atomic<bool> b_btnFuncWhileConnected{false};
bool b_tapTareEnabled = false;
bool b_tapTimerEnabled = false;
bool b_tapTraceEnabled = false;

//
int windowLength = 5;  // default window length
// define circular buffer
float circularBuffer[5];
int bufferIndex = 0;

//constant 常量
//const int sample[] = { 1, 2, 4, 8, 16, 32, 64, 128 };

const int i_margin_top = 8;
const int i_margin_bottom = 8;

volatile std::atomic<int> b_beep{1};
bool b_about = false;
bool b_debug = false;

volatile std::atomic<bool> b_softSleep{false};
#if defined(ACC_MPU6050) || defined(ACC_BMA400)
bool b_gyroEnabled = true;
#endif

//varables 变量
uint64_t GPIO_reason = 0;
bool b_usbLinked = false;
int GPIO_power_on_with = -1;

unsigned long t_power_on_button = 0;  // Variable to store the timestamp when the button is pressed
bool b_button_pressed = false;        // Boolean flag to indicate whether the button is currently pressed
bool b_buttonChordSuppressUntilRelease = false;
bool usbWakeChordPending = false;
unsigned long usbWakePressedAt = 0;
unsigned long menuChordPressedAt = 0;
#if HDS_ENABLE_HDS_DRS
bool drsMenuDirectEntry = false;
#endif
#if HDS_ENABLE_GRINDER
bool b_grinderMenuDirectEntry = false;
#endif


float INPUTCOFFEEPOUROVER = 20.0;
float INPUTCOFFEEESPRESSO = 20.0;
float f_batteryCalibrationFactor = 0.66;
float f_calibration_value = CALIBRATION_VALUE_DEFAULT;   //称重单元校准值
bool b_calibrationInvalid = false;
char c_calibrationStatus[32] = "ok";
float f_lastCalibrationCandidate = 0.0f;
float f_lastCalibrationVerifiedWeight = 0.0f;
long i_lastCalibrationZeroRaw = 0;
long i_lastCalibrationLoadRaw = 0;
long i_lastCalibrationRawDelta = 0;
long i_lastCalibrationSpread = 0;
float f_up_battery;          //开机时电池电压
unsigned long t_up_battery;  //开机到现在时间

bool b_chargingOLED = true;
bool b_heartBeatIcon = false; //debug ble heart icon
unsigned long t_shutdownFailBle = 0;  //for popping up shut down fail due to ble is connected.
bool b_shutdownFailBle = false;
volatile std::atomic<bool> b_u8g2Sleep{true};

#if HDS_ENABLE_ENERGY_MENU
inline void requestEnergyDisplay(bool enabled) {
  energyRuntime.explicitDisplayOff = !enabled;
  b_u8g2Sleep = !enabled;
  recordEnergyActivity();
}

inline void requestEnergyLowPower(bool enabled) {
  b_websocketLowPowerEnabled = enabled;
  energyRuntime.requestedDisplayContrast = enabled ? 0 : 255;
  recordEnergyActivity();
}

inline void requestEnergyContrast(uint8_t contrast) {
  b_websocketLowPowerEnabled = false;
  energyRuntime.requestedDisplayContrast = contrast;
  recordEnergyActivity();
}
#endif

unsigned long t_bootTare = 0;
bool b_bootTare = false;
int i_bootTareDelay = 1000;
bool b_bootFreshTarePending = false;
uint8_t i_bootFreshTareSamplesInUse = 1;
unsigned long t_bootFreshTare = 0;
const uint8_t BOOT_FRESH_TARE_SAMPLES = 4;
const unsigned long BOOT_FRESH_TARE_TIMEOUT = 3000;
const unsigned long BOOT_FRESH_TARE_INPUT_SETTLE = 1000;
//int i_tareDelay = 200;             //tare delay for button
int i_tareDelay = 0;             //tare delay 0ms for finger detection
unsigned long t_tareByButton = 0;  //tare time stamp used by button to mimic delay
unsigned long t_quickZeroStart = 0;
bool b_tareByButton = false;
uint8_t i_remoteTareRequests = 0;
portMUX_TYPE remoteTareMux = portMUX_INITIALIZER_UNLOCKED;
unsigned long t_tareStatus = 0;  //tare done time stamp
unsigned long t_power_off;       //关机倒计时
// volatile: set in processWsPendingCmds (main loop) and read in loop's top
// guard; main loop also writes it from other paths. Keep volatile defensively.
volatile bool b_powerOff = false;
#if defined(ACC_MPU6050) || defined(ACC_BMA400)
unsigned long t_power_off_gyro = 0;  //侧放关机倒计时
#endif
unsigned long t_button_pressed;  //进入萃取模式的时间点
unsigned long t_temp;            //上次更新温度和度数时间
float f_temp_tare = 0;

void requestRemoteTare() {
  portENTER_CRITICAL(&remoteTareMux);
  if (i_remoteTareRequests < 255) {
    i_remoteTareRequests++;
  }
  portEXIT_CRITICAL(&remoteTareMux);
#if HDS_ENABLE_ENERGY_MENU
  notifyEnergyMainLoop();
  recordEnergyActivity();
#endif
}

bool hasRemoteTareRequest() {
  bool hasRequest;
  portENTER_CRITICAL(&remoteTareMux);
  hasRequest = i_remoteTareRequests > 0;
  portEXIT_CRITICAL(&remoteTareMux);
  return hasRequest;
}

uint8_t consumeRemoteTareRequests() {
  uint8_t requests;
  portENTER_CRITICAL(&remoteTareMux);
  requests = i_remoteTareRequests;
  i_remoteTareRequests = 0;
  portEXIT_CRITICAL(&remoteTareMux);
  return requests;
}
// int i_sample = 0;       //采样数0-7
// int i_sample_step = 0;  //设置采样数的第几步
int i_icon = 0;  //充电指示电量数字0-6
int i_setContainerWeight = 0;
float f_filtered_temperature = 0;
volatile std::atomic<bool> b_wifiOnBoot{false};
volatile std::atomic<bool> b_autoSleep{true};
volatile std::atomic<bool> b_quickBoot{false};
int i_wow_interval = 0;
#if defined(ESP32) && defined(USB_DET)
RTC_DATA_ATTR bool usbLowVoltageRetryArmed = false;
RTC_DATA_ATTR bool usbLowVoltageKnownGauge = false;
#endif
#ifdef ADS1232ADC
struct WowRtcState {
  uint32_t magic;
  uint8_t armed;
  int32_t baselineRaw;
  int32_t thresholdRaw;
  uint32_t intervalUs;
};
RTC_DATA_ATTR WowRtcState wowRtc;
bool wowTimerArmedThisBoot = false;
bool wowButtonWake = false;
struct WowWakeDiagnostics {
  uint8_t samplesRead = 0;
  int32_t raw[3] = {};
};
WowWakeDiagnostics wowWakeDiagnostics;
#endif
unsigned int i_buttonBootDelay = 500;
bool b_showChargingUI = false;
#if HDS_ENABLE_GRINDER
struct GrinderSettings;
struct GrinderRuntime;
extern GrinderSettings grinderSettings;
extern GrinderRuntime grinderRuntime;
#include "grinder_ble_transport_state.h"
GrinderBleTransport grinderBleTransport;
portMUX_TYPE grinderBleMux = portMUX_INITIALIZER_UNLOCKED;
enum class GrinderPlugPicker : uint8_t { Idle, Disconnecting, Scanning, Choosing };
GrinderPlugPicker grinderPlugPicker = GrinderPlugPicker::Idle;
unsigned long grinderPlugPickerStartedAt = 0;
uint8_t grinderPlugPickerIndex = 0;
#endif

//电子秤参数和计时点
// Enhanced tracking system global variables
static float f_tracking_offset = 0.0;              // Current tracking offset
static float f_tracking_target = 0.0;              // Current tracking target weight
static unsigned long t_last_tracking_update = 0;   // Last tracking update time
static unsigned long TRACKING_UPDATE_INTERVAL = 1000; // Tracking update interval 1 seconds
static float TRACKING_THRESHOLD = 0.1;      // Tracking stability threshold
static const int i_STABLE_COUNT_THRESHOLD = 5;     // Stable count threshold
static const float MAX_TRACKING_ADJUSTMENT = 0.5;  // Maximum single adjustment

static unsigned long t_last_status_display = 0;
static const unsigned long STATUS_DISPLAY_INTERVAL = 5000;
static bool b_weight_in_serial = false;

static int i_stable_count = 0;                     // Stable state counter
static bool b_tracking_enabled = true;          // Tracking enable flag
static bool b_tracking_active = false;          // Whether tracking is currently active

// Stable output system global variables
static float f_previous_stable_value = 0.0;        // Previous stable output value
static float f_current_raw_value = 0.0;            // Current raw input value
static float STABLE_OUTPUT_THRESHOLD = 0.1;       // Minimum change to update output
static bool b_stable_output_enabled = true;     // Stable output enable flag
static unsigned long t_last_stable_change = 0;     // Time of last stable change
static float f_driftCompensation = 0.0;  // Continuous temperature drift compensation
static float f_maxDriftCompensation = 0.05;  // Maximum micro-drift range for temperature compensation (g)
// Range: 0.01g to this value will be considered as temperature drift
// Values above this are considered as real weight changes, not drift
static float stableOutputCandidate = 0.0f;
static float stableOutputCandidateInput = 0.0f;
static float stableOutputInput = 0.0f;
static unsigned long stableOutputCandidateSince = 0;
static bool stableOutputSettling = false;
static const float SCALE_QUIET_THRESHOLD = 0.01f;
static const unsigned long SCALE_SETTLING_INTERVAL_MS = 3 * WEIGHT_BASE_INTERVAL_MS;

struct ScaleDriftState {
  float referenceWeight;
  float previousWeight;
  float lastResidual;
  unsigned long lastSample;
  uint8_t quietSamples;
  uint8_t similarSamples;
  bool ready;
};

static ScaleDriftState scaleDriftState = {};
void resetTracking();
void resetStableOutput();
static const unsigned long QUICK_ZERO_HOLD_TIMEOUT = 3000;
static const unsigned long ZERO_DISPLAY_MISMATCH_TIMEOUT = 1500;
static const float ZERO_DISPLAY_MISMATCH_THRESHOLD = 0.5;
static const uint8_t ADC_ERROR_RECOVERY_COUNT = 2;
static bool b_adc_recovery_active = false;
static uint8_t i_adc_recovery_count = 0;

// Raw esp_reset_reason() captured once at boot, surfaced in the ADS1232 debug
// packet (byte 24) so a spontaneous reset (brownout / panic / watchdog) is
// attributable from a serial or BLE capture instead of looking like a clean
// power-on. The IDF enum fits a uint8_t in practice (values <= 18 today).
static uint8_t g_resetReasonCode = 0;
//bool b_tempDisablePowerOff = true;

bool b_negativeWeight = false;

bool b_weight_quick_zero = false;           //Tare后快速显示为0优化
char c_brew_ratio[10];                      //粉水比显示

static inline void resetAdcRecoveryState() {
  b_adc_recovery_active = false;
  i_adc_recovery_count = 0;
}
bool refreshScaleDatasetAfterDiscontinuity(const char *context);
void resetScaleOutputAfterAdcDiscontinuity();
bool tareScaleWhenAdcReady(const char *context, bool userRequested = false);
bool setScaleSamplesInUseWhenReady(uint8_t samplesInUse, const char *context);
bool wakeScaleFromSoftSleep(const char *context);
void consumeScaleTareStatus();
void clearPendingAutomaticTareState();
unsigned long t_extraction_begin = 0;       //开始萃取打点
unsigned long t_extraction_first_drop = 0;  //下液第一滴打点
unsigned long t_extraction_last_drop = 0;   //下液结束打点
unsigned long t_ready_to_brew = 0;          //准备好冲煮的时刻(手冲)
int i_extraction_minimium_timer = 7;        //前7秒不判断停止计时

unsigned long t_PowerDog = 0;             //电源5s看门狗
int tareCounter = 0;                      //不稳计数器
const float f_weight_default_coffee = 0;  //默认咖啡粉重量

float aWeight = 0;         //稳定状态比对值（g）
float aWeightDiff = 0.15;  //稳定停止波动值（g）
float atWeight = 0;        //自动归零比对值（g）
float atWeightDiff = 0.3;  //自动归零波动值（g）
float asWeight = 0;        //下液停止比对值（g）
float asWeightDiff = 0.1;  //下液停止波动值（g）
float f_weight_adc = 0.0;  //原始读出值（g）
float f_weight_smooth;
float f_displayedValue;
#if HDS_ENABLE_GRINDER
float f_grinder_fast_weight = 0.0f;
#endif
float f_flow_rate;
#if HDS_ENABLE_GRINDER
uint32_t grinderFastWeightSequence = 0;
#endif

unsigned long t_auto_tare = 0;        //自动归零打点
unsigned long t_auto_stop = 0;        //下液停止打点
unsigned long t_scale_stable = 0;     //稳定状态打点
unsigned long t_time_out = 0;         //超时打点
unsigned long t_last_weight_adc = 0;  //最后一次重量输出打点
unsigned long t_oled_refresh = 0;     //最后一次oled刷新打点
unsigned long t_esp_now_refresh = 0;  //最后一次espnow刷新打点
unsigned long t_flow_rate = 0;        //上次流量计时
int t_extraction_first_drop_num = 0;
int b_power_off = 0;
struct CoffeeData {
  int b_mode;
  int b_running;
  bool b_extraction;
  float f_flow_rate;
  float f_displayedValue;
  float f_weight_dose;
  unsigned long t_extraction_begin;
  unsigned long t_extraction_first_drop_num;
  unsigned long t_extraction_last_drop;
  unsigned long t_elapsed;
  long dataFlag;    // Flag to identify the type of data
  int b_power_off;  //if 1 then power off.
};

const int autoTareInterval = 500;       //自动归零检测间隔（毫秒）
const int autoStopInterval = 500;       //下液停止检测间隔（毫秒）
const int scaleStableInterval = 500;    //稳定状态监测间隔（毫秒）
const int timeOutInterval = 30 * 1000;  //超时检测间隔（毫秒）
const int i_oled_print_interval = 100;    //oled刷新间隔（毫秒）
const int i_esp_now_interval = 100;     //espnow刷新间隔（毫秒）
const int i_serial_print_interval = 0;  //称重输出间隔（毫秒）
//flags 模式标识
bool b_extraction = false;  //萃取模式标识
int b_mode = 0;             //0 = pourover; 1 = espresso;

volatile std::atomic<bool> b_menu{false};
volatile std::atomic<bool> b_showAbout{false};
bool b_showLogo = false;
bool b_showNumber = false;
bool b_showWifiData = false;
bool b_showStatusData = false;
volatile std::atomic<bool> menuInfoPageClearPending{false};
volatile bool b_menuRestartRequired = false;
bool b_menuCirclePressPending = false;
bool b_menuSquarePressPending = false;
bool b_menuCircleLongHandled = false;
bool b_menuSquareLongHandled = false;
unsigned long t_menuExitTime = 0;

inline void markMenuRestartRequired() {
  portENTER_CRITICAL(&wsPendingMux);
  b_menuRestartRequired = true;
  portEXIT_CRITICAL(&wsPendingMux);
}

inline void leaveMenu() {
  b_menu = false;
  menuInfoPageClearPending = true;
  portENTER_CRITICAL(&wsPendingMux);
  const bool restartRequired = b_menuRestartRequired;
  b_menuRestartRequired = false;
  portEXIT_CRITICAL(&wsPendingMux);
  if (restartRequired) {
    remoteQueueResetAt(millis());
  }
}
// Timestamp recording when the menu exit process started
// Used to implement a protection period preventing unintended operations

bool b_calibration = false;  //Calibration flag
inline bool chargingUiActive() {
  return !b_menu && !b_calibration &&
    (GPIO_power_on_with == BATTERY_CHARGING || b_showChargingUI);
}

bool calibrationReturnToMenu = false;
volatile std::atomic<bool> b_ota{false};
volatile std::atomic<bool> b_pullOtaRunning{false};
volatile std::atomic<bool> filesystemRecoveryActive{false};
volatile std::atomic<bool> webFilesystemReady{false};
int i_calibration = 0;       //0 for manual cal, 1 for smart cal
//bool b_set_sample = false;              //开机菜单 设置采样数
bool b_show_info = false;               //开机菜单 显示信息
bool b_set_container = false;           //开机菜单 设置称豆容器重量
bool b_minus_container = false;         //是否减去称豆容器
bool b_minus_container_button = false;  //是否减去称豆容器
bool b_ready_to_brew = false;           //准备冲煮并计时
bool b_is_charging = false;             //正在充电标识
bool b_espnow = false;
volatile bool b_hasFuelGauge = false;   //BQ27427 电量计存在(9.0.5)
volatile bool b_batteryProtect = false; //电池保护:充电上限 80%(9.0.5)
FuelGaugeRuntime fuelGaugeRuntime;
volatile int batteryPercentCached = 0;
portMUX_TYPE batteryStateMux = portMUX_INITIALIZER_UNLOCKED;
//bool b_debug = DEBUG;                                //debug信息显示
#if DEBUG_BATTERY
bool b_debug_battery = false;  //debug电池信息
#endif                         //DEBUG_BATTERY

//电子秤校准参数
int i_button_cal_status = 0;     //校准的不同阶段
int i_cal_weight = 0;            //the weight to select
float f_weight_dose = 0.0;       //咖啡粉重量
float f_weight_container = 0.0;  //咖啡手柄重量

int i_decimal_precision = 1;          //小数精度 0.1g/0.01g
char c_flow_rate[10];                 //流速文字
float f_flow_rate_last_weight = 0.0;  //流速上次记重

char* c_battery = (char*)"0";               //电池字符 0-5有显示 6是充电图标
char* c_batteryTemp = (char*)"0";           //临时暂存电池状态 以便电量显示不跳跃
unsigned long t_battery = 0;                //电池充电循环判断打点
int i_battery = 0;                          //电池充电循环变量
int i_batteryRefreshTareInterval = 30 * 1000;  //Refresh battery every 30 seconds
unsigned long t_batteryRefresh = 0;         //Battery refresh timestamp
float f_batteryVoltage = 0;
int i_lowBatteryCount = 0;
int i_lowBatteryCountTotal = 0;
#ifdef AVR
float f_vref = 4.72;                  //5V pin true reading
float f_true_battery_reading = 4.72;  //需测量usb vcc电压（不一定是usb，可以是电池电压）
float f_adc_battery_reading = 4.72;   //mcu读取的电压
float f_divider_factor = f_true_battery_reading / f_adc_battery_reading * 4.07 / 4.38;
#endif
#if defined(ESP8266) || defined(ESP32) || defined(ARDUINO_ARCH_RP2040) || defined(ARDUINO_ARCH_MBED_RP2040)
float f_vref = 3.3;                                                                     //3.3V pin true reading
float f_true_battery_reading = 4.24;                                                    //Measure usb vcc voltage（could not be usb，but can be battery voltage）
float f_adc_battery_reading = 1.99;                                                     //mcu adc reading voltage
float f_divider_factor = f_true_battery_reading / f_adc_battery_reading * 4.07 / 4.38;  //for 3.3v board use 2x100k resistor
#endif

int i_display_rotation = 0;  //rotation 0 1 2 3 : 0 90 180 270

#endif
