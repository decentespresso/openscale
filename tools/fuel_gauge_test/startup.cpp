#include "fuel_gauge.h"
#include "config.h"
#include <Wire.h>
#include <algorithm>

volatile bool b_hasFuelGauge = false;
volatile bool b_batteryProtect = true;
FuelGaugeRuntime fuelGaugeRuntime;
bool fuelGaugeStoreReseal(bool) { return true; }
bool fuelGaugeStoreCapacity(uint16_t) { return true; }
bool b_u8g2Sleep = true;
bool b_screenFlipped = false;
bool storedScreenFlip = false;
constexpr const char *KEY_SCREEN_FLIP = "screen_flip";
constexpr int FONT_M = 1, U8G2_R0 = 0, U8G2_R2 = 2;
constexpr int u8g2_font_logisoso22_tf = 2;
constexpr int LCDWidth = 128, LCDHeight = 64;
#define AC(text) 0

bool storageGetBool(const char *, bool) { return storedScreenFlip; }
void invalidateEnergyOledFrame() {}
void yield() { delay(1); }

struct FakeOled {
  int frames = 0, rotation = -1, operations = 0;
  bool initialized = false;
  void begin() { initialized = true; }
  void enableUTF8Print() {}
  void setContrast(int) {}
  void setFont(int) {}
  void setDisplayRotation(int value) { rotation = value; }
  void firstPage() { assert(initialized); ++frames; operations = Wire.operations; }
  void drawStr(int, int, const char *) {}
  void drawBox(int, int, int, int) {}
  bool nextPage() { assert(operations == Wire.operations); return false; }
} u8g2;

struct FakeScale {
  std::vector<unsigned long> updateTimes;
  void update() { updateTimes.push_back(millis()); }
} scale;

#include "boot_startup.h"
#include "usb_low_voltage_policy.h"
static_assert(HDS_OVERLAP_GAUGE_STARTUP == 1);

static void reset() {
  fakeMicros = 0;
  fakeMillisBase = 0;
  millisecondDelayCalls = 0;
  Wire = FakeWire{};
  fuelGaugeRuntime = FuelGaugeRuntime{};
  b_hasFuelGauge = false;
  b_batteryProtect = true;
  b_u8g2Sleep = true;
  storedScreenFlip = false;
  u8g2 = FakeOled{};
  scale = FakeScale{};
  pinWrites.clear();
  pinLevels.fill(0);
  pinModes.fill(-1);
  pinHolds.fill(false);
}

static void checkLogo() {
  reset();
  initializeBootDisplay();
  renderBootLogo();
  assert(!b_u8g2Sleep && u8g2.frames == 1 && u8g2.rotation == U8G2_R2);
  assert(Wire.operations == 0 && pinWrites.empty());
  storedScreenFlip = true;
  renderBootLogo();
  assert(u8g2.frames == 2 && u8g2.rotation == U8G2_R0);
}

static void checkAbsentGauge(bool busFault) {
  reset();
  Wire.present = false;
  if (busFault) Wire.probeResults = {2, 5, 2, 2, 2};
  fuelGaugeStartDetection(700, false);
  stabilizeScaleWithFuelGauge();
  assert(millis() == 900 && Wire.probeTimes.size() == 5);
  assert(fuelGaugeLegacyHardware() == !busFault);
  assert(!b_hasFuelGauge && pinWrites.empty());
  assert(scale.updateTimes.size() >= 899);
  assert(scale.updateTimes.front() == 0 && scale.updateTimes.back() == 899);
  for (size_t index = 1; index < scale.updateTimes.size(); ++index) {
    assert(scale.updateTimes[index] - scale.updateTimes[index - 1] <= 1);
  }
}

static void checkAcknowledgedGauge(size_t attempt, bool configFails) {
  reset();
  Wire.probeResults = std::vector<uint8_t>(attempt - 1, 2);
  Wire.probeResults.push_back(0);
  if (configFails) Wire.deviceType = 0;
  fuelGaugeStartDetection(700, false);
  stabilizeScaleWithFuelGauge();
  assert(Wire.probeTimes.size() == attempt);
  assert(b_hasFuelGauge && !fuelGaugeLegacyHardware());
  assert(!fuelGaugeRuntime.ready);
  assert(millis() == 900 && scale.updateTimes.back() == 899);
  assert(Wire.operations == static_cast<int>(attempt));
  assert(Wire.commands.empty());
  assert(scale.updateTimes.size() >= 899);
  assert(pinModes[6] == OUTPUT && pinLevels[6] == HIGH && pinModes[14] == INPUT);
  assert(pinWrites.size() == 1 && pinWrites.front() == 6);
  assert(std::find(pinWrites.begin(), pinWrites.end(), 14) == pinWrites.end());
}

static void checkSlowBus() {
  reset();
  Wire.present = false;
  Wire.probeDelayMs = 100;
  fuelGaugeStartDetection(700, false);
  stabilizeScaleWithFuelGauge();
  assert(Wire.probeTimes.size() == 5 && fuelGaugeLegacyHardware());
  assert(millis() >= 1300 && millis() <= 1301);
}

static void checkUsbLowVoltagePolicy() {
  using namespace UsbLowVoltagePolicy;
  assert(shouldCheck(true, false));
  assert(!shouldCheck(false, false));
  assert(shouldCheck(false, true));
  assert(shouldCheck(true, true));
  const uint64_t usb = 1ULL << USB_DET;
  const uint64_t chrg = 1ULL << BATTERY_CHARGING;
  const uint64_t button = 1ULL << BUTTON_CIRCLE;
  for (const uint64_t mask : {uint64_t(0), button, usb, chrg, usb | chrg, button | usb, button | chrg}) {
    assert(!externalWakeMask(false, mask, usb | chrg));
    const bool rawExternal = externalWakeMask(true, mask, usb | chrg);
    assert(rawExternal == ((mask & (usb | chrg)) != 0));
    assert(skipExternalDebounce(rawExternal, true, false) == rawExternal);
    assert(skipExternalDebounce(rawExternal, false, true) == rawExternal);
    assert(skipExternalDebounce(rawExternal, true, true) == rawExternal);
    assert(!skipExternalDebounce(rawExternal, false, false));
  }
  for (uint16_t mv : {uint16_t(3299), uint16_t(3300), uint16_t(3301)}) {
    reset();
    fuelGaugeStartDetection(700, false);
    assert(fuelGaugePollDetection());
    Wire.words[0x04] = mv;
    uint16_t observed = 0;
    assert(fuelGaugeReadStartupVoltage(observed) && observed == mv);
    assert(shouldSleep(true, true, observed) == (mv <= 3300));
    assert(!shouldSleep(false, true, mv));
    assert(Wire.commands.empty() && !u8g2.initialized);
    assert(!fuelGaugeRuntime.ready && !fuelGaugeRuntime.chargeEnabled);
  }
  for (int fault : {0, 1, 2, 3}) {
    reset();
    fuelGaugeStartDetection(700, false);
    assert(fuelGaugePollDetection());
    if (fault == 0) Wire.shortReg = 0x04;
    if (fault == 1) Wire.negativeReg = 0x04;
    if (fault == 2) Wire.nackReg = 0x04;
    if (fault == 3) Wire.words[0x04] = 65535;
    uint16_t observed = 6000;
    assert(!fuelGaugeReadStartupVoltage(observed) && observed == 0);
    assert(shouldSleep(true, false, observed));
    assert(!u8g2.initialized && !fuelGaugeRuntime.chargeEnabled);
  }
  reset();
  uint16_t observed = 1;
  assert(!fuelGaugeReadStartupVoltage(observed) && observed == 0 && Wire.operations == 0);
  assert(!shouldSleep(false, false, 0));
  for (int bits = 0; bits < 16; ++bits) {
    assert(allowHeldCharging(bits & 1, bits & 2, bits & 4, bits & 8) == (bits == 15));
  }
}

int main() {
  checkUsbLowVoltagePolicy();
  checkLogo();
  checkAbsentGauge(false);
  checkAbsentGauge(true);
  for (size_t attempt = 1; attempt <= 5; ++attempt) {
    checkAcknowledgedGauge(attempt, false);
    checkAcknowledgedGauge(attempt, true);
  }
  checkSlowBus();
}
