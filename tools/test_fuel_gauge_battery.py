import os
from pathlib import Path
import shutil
import subprocess
import tempfile

from test_auto_off_weight_activity import extract_function


ROOT = Path(__file__).resolve().parents[1]
HARNESS = r"""
#include <algorithm>
#include <cassert>
#include <cstdint>
#include <climits>
#include <cmath>
#include <cstddef>

bool b_hasFuelGauge = false;
float f_batteryVoltage = 0;
#ifndef ADS1115ADC
float f_batteryCalibrationFactor = 1;
constexpr float adcResolution = 4095;
constexpr float referenceVoltage = 3.3f;
constexpr float dividerRatio = 2;
#endif
constexpr float showEmptyBatteryBelowVoltage = 3.4f;
constexpr float showFullBatteryAboveVoltage = 4.1f;
unsigned long t_batteryRefresh = 0;
int i_batteryRefreshTareInterval = 30000;
unsigned long currentTime = 123;
float legacyVoltage = 3.75f;
int gaugePercent = 87;
int gaugeReads = 0;
bool gaugeValid = true;
bool legacyHardware = true;
uint32_t gaugeSequence = 1;
int adcReads = 0;
int batteryStateMux = 0;
volatile int batteryPercentCached = 0;
bool locked = false;
constexpr int BATTERY_PIN = 6;
constexpr const char *KEY_BAT_CAPACITY = "bat_capacity", *KEY_BAT_CAPACITY_SET = "bat_cap_set";
constexpr const char *KEY_BAT_RESEAL = "bat_reseal";
bool storageSucceeds = false;
bool capacityFlagSucceeds = true;
bool capacityReadbackSucceeds = true;
bool resealStoreSucceeds = true, storedReseal = false, resealReadbackSucceeds = true;
int capacityWrites = 0, storedCapacity = 0;
struct { bool capacityPersistPending = true; uint16_t desiredCapacity = 1100; } fuelGaugeRuntime;
bool storagePutInt(const char *, int value) {
  ++capacityWrites;
  if (storageSucceeds) storedCapacity = value;
  return storageSucceeds;
}
int storageGetInt(const char *, int fallback) {
  return capacityReadbackSucceeds ? storedCapacity : fallback;
}
bool storagePutBool(const char *key, bool value) {
  if (key != KEY_BAT_RESEAL) return capacityFlagSucceeds;
  if (!resealStoreSucceeds) return false;
  storedReseal = value;
  return true;
}
bool storageGetBool(const char *, bool fallback) {
  return resealReadbackSucceeds ? storedReseal : fallback;
}
struct {
  uint32_t batterySampleSequence = 0;
  uint32_t fuelGaugeSampleSequence = 0;
  uint8_t batteryReadFailures = 0;
} powerCadence;
struct FuelGaugeReading { bool valid; uint32_t sequence; uint16_t voltageMv; };
#define ADS1X15_ADDRESS 0x48
#define ADS1X15_REG_POINTER_CONFIG 1
#define ADS1X15_REG_POINTER_CONVERT 0
#define ADS1X15_REG_CONFIG_OS_SINGLE 0x8000
#define ADS1X15_REG_CONFIG_OS_MASK 0x8000
#define ADS1X15_REG_CONFIG_MUX_SINGLE_0 0x4000
#define GAIN_ONE 0x0200
#define ADS1X15_REG_CONFIG_MODE_SINGLE 0x0100
#define RATE_ADS1115_860SPS 0xe0
#define ADS1X15_REG_CONFIG_CQUE_NONE 3
bool plugged = false;
#ifdef ADS1115ADC
struct { void println(const char *) {} } Serial;
#endif
int shutdowns = 0;
bool usbPowerKeepsAwake() { return plugged; }
void shut_down_now_nobeep() { ++shutdowns; }
unsigned long millis() { return currentTime; }
void delay(unsigned long ms) { currentTime += ms; }
struct Bus {
  int status = 0xc3e3, sample = 15000, conversions = 0;
  int bytes[3], tx = 0, rx = 0;
  bool failWrite = false, failRead = false;
  void beginTransmission(int address) { assert(address == 0x48); tx = 0; }
  void write(int val) { bytes[tx++] = val; }
  int endTransmission() {
    if (tx == 3) {
      assert(bytes[0] == 1 && bytes[1] == 0xc3 && bytes[2] == 0xe3);
      ++conversions;
      ++adcReads;
    }
    return failWrite ? 2 : 0;
  }
  size_t requestFrom(int, size_t) { rx = 0; return failRead ? 1 : 2; }
  int read() {
    int value = bytes[0] ? status : sample;
    return rx++ ? value & 255 : value >> 8;
  }
} Wire;
#include "battery_ads1115.h"

void portENTER_CRITICAL(int *) { assert(!locked); locked = true; }
void portEXIT_CRITICAL(int *) { assert(locked); locked = false; }
int analogRead(int pin) {
  assert(pin == BATTERY_PIN);
  ++adcReads;
  return 2300;
}
void fuelGaugeLoop() { ++gaugeReads; }
bool fuelGaugeLegacyHardware() { return legacyHardware; }
FuelGaugeReading fuelGaugeReading() { return {gaugeValid, gaugeSequence, 3800}; }
int fuelGaugeSocPercent() { return gaugePercent; }
template<typename T> T constrain(T value, T low, T high) {
  return std::clamp(value, low, high);
}
long map(long value, long fromLow, long fromHigh, long toLow, long toHigh) {
  return (value - fromLow) * (toHigh - toLow) / (fromHigh - fromLow) + toLow;
}

FUNCTIONS

int main() {
#ifndef ADS1115ADC
  updateBattery(BATTERY_PIN);
  assert(adcReads == 1 && !Wire.conversions && !gaugeReads);
  assert(std::fabs(f_batteryVoltage - 3.707f) < 0.001f);
  return 0;
#endif
  assert(fuelGaugeStoreReseal(true) && storedReseal);
  resealStoreSucceeds = false;
  assert(!fuelGaugeStoreReseal(false) && storedReseal);
  resealStoreSucceeds = true;
  resealReadbackSucceeds = false;
  assert(!fuelGaugeStoreReseal(false));
  resealReadbackSucceeds = true;
  assert(fuelGaugeStoreReseal(false) && !storedReseal);
  assert(!fuelGaugeStoreCapacity(700) && storedCapacity == 0);
  storageSucceeds = true;
  assert(fuelGaugeStoreCapacity(700) && storedCapacity == 700);
  capacityReadbackSucceeds = false;
  assert(!fuelGaugeStoreCapacity(900));
  capacityReadbackSucceeds = true;
  assert(fuelGaugeStoreCapacity(700) && storedCapacity == 700);
  storageSucceeds = false;
  capacityWrites = 0;
  storedCapacity = 0;
  updateBattery(6);
  assert(batteryPercent() == 50);
  assert(std::fabs(f_batteryVoltage - legacyVoltage) < 0.001f);
  assert(gaugeReads == 0 && adcReads == 1);
  assert(t_batteryRefresh == currentTime);
  assert(powerCadence.batterySampleSequence == 1);

  Wire.sample = 12000;
  updateBattery(6);
  assert(batteryPercent() == 0);
  Wire.sample = 18000;
  updateBattery(6);
  assert(batteryPercent() == 100);

  Wire.failWrite = true;
  updateBattery(6);
  assert(batteryPercent() == 100 && f_batteryVoltage == 4.5f);
  assert(powerCadence.batterySampleSequence == 3 && powerCadence.batteryReadFailures == 1);
  assert(currentTime - t_batteryRefresh == 29000);
  Wire.failWrite = false;
  Wire.sample = 16600;
  updateBattery(6);
  assert(batteryPercent() == 100);
  assert(!powerCadence.batteryReadFailures && gaugeReads == 0 && adcReads == 5);

  b_hasFuelGauge = true;
  currentTime = 456;
  updateBattery(6);
  assert(batteryPercent() == 87);
  assert(f_batteryVoltage == 3.8f);
  assert(gaugeReads == 0 && adcReads == 5);
  assert(t_batteryRefresh == currentTime);
  assert(powerCadence.batterySampleSequence == 5);
  for (int i = 0; i < 100; ++i) assert(batteryPercent() == 87);
  assert(gaugeReads == 0 && adcReads == 5);
  assert(!locked);

  gaugeValid = false;
  updateBattery(6);
  assert(batteryPercent() == 87);
  assert(powerCadence.batterySampleSequence == 5);
  assert(t_batteryRefresh == 456);
  gaugeValid = true;
  currentTime = 999;
  updateBattery(6);
  assert(powerCadence.batterySampleSequence == 5 && t_batteryRefresh == 456);
  ++gaugeSequence;
  gaugePercent = 0;
  updateBattery(6);
  assert(batteryPercent() == 0);
  assert(t_batteryRefresh == 999 && powerCadence.batterySampleSequence == 6);
  b_hasFuelGauge = false;
  legacyHardware = false;
  updateBattery(6);
  assert(adcReads == 5 && powerCadence.batterySampleSequence == 6);
  b_hasFuelGauge = true;
  ++gaugeSequence;
  const int previousGaugeReads = gaugeReads;
  serviceFuelGauge();
  assert(gaugeReads == previousGaugeReads + 1);
  assert(capacityWrites == 1 && fuelGaugeRuntime.capacityPersistPending);
  serviceFuelGauge();
  assert(capacityWrites == 2);
  storageSucceeds = true;
  capacityFlagSucceeds = false;
  serviceFuelGauge();
  assert(capacityWrites == 3 && storedCapacity == 1100);
  assert(fuelGaugeRuntime.capacityPersistPending);
  capacityFlagSucceeds = true;
  serviceFuelGauge();
  assert(capacityWrites == 4);
  assert(!fuelGaugeRuntime.capacityPersistPending);
  serviceFuelGauge();
  assert(capacityWrites == 4);
  b_hasFuelGauge = false;
  const int beforeDetectionService = gaugeReads;
  serviceFuelGauge();
  assert(gaugeReads == beforeDetectionService + 1);
  assert(adcReads == 5);

  legacyHardware = true;
  const auto lastSequence = powerCadence.batterySampleSequence;
  currentTime = ULONG_MAX - 5;
  Wire.status &= 0x7fff;
  updateBattery(6);
  assert(currentTime == 9 && f_batteryVoltage == 3.8f);
  Wire.status |= 0x8000;
  Wire.failRead = true;
  updateBattery(6);
  Wire.failRead = false;
  Wire.sample = 0;
  updateBattery(6);
  assert(powerCadence.batteryReadFailures == 3 && powerCadence.batterySampleSequence == lastSequence);
  plugged = true;
  Wire.failWrite = true;
  for (int i = 0; i < 32; ++i) updateBattery(6);
  assert(!powerCadence.batteryReadFailures && !shutdowns);
  plugged = false;
  for (int i = 0; i < 29; ++i) { currentTime += 1001; updateBattery(6); }
  assert(!shutdowns && powerCadence.batterySampleSequence == lastSequence);
  currentTime += 1001;
  updateBattery(6);
  assert(shutdowns == 1);
}
"""


def main():
    compiler = os.environ.get("CXX") or shutil.which("g++") or shutil.which("clang++")
    if not compiler:
        raise SystemExit("A C++ compiler is required (g++, clang++, or CXX).")
    power = (ROOT / "include/power.h").read_text(encoding="utf-8")
    functions = "\n".join(extract_function(power, signature) for signature in (
        "bool fuelGaugeStoreReseal(bool required)",
        "bool fuelGaugeStoreCapacity(uint16_t capacity)",
        "int batteryPercent()",
        "void updateBattery(int batteryPin)",
        "void serviceFuelGauge() {",
    ))
    with tempfile.TemporaryDirectory(prefix="fuel-gauge-battery-") as directory:
        cpp = Path(directory) / "battery.cpp"
        binary = Path(directory) / ("battery-test.exe" if os.name == "nt" else "battery-test")
        cpp.write_text(HARNESS.replace("FUNCTIONS", functions), encoding="utf-8")
        for flags in ([], ["-DADS1115ADC"]):
            subprocess.run(
                [compiler, "-std=c++17", "-Wall", "-Wextra", "-Werror", *flags,
                 "-I", str(ROOT / "include"), str(cpp), "-o", str(binary)],
                check=True,
            )
            subprocess.run([str(binary)], check=True)
    print("fuel gauge battery integration tests passed")


if __name__ == "__main__":
    main()
