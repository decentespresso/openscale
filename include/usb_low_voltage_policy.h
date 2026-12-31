#ifndef USB_LOW_VOLTAGE_POLICY_H
#define USB_LOW_VOLTAGE_POLICY_H

#include <stdint.h>

namespace UsbLowVoltagePolicy {
constexpr uint16_t minimumBootMv = 3300;
constexpr uint64_t retryIntervalUs = 60000000ULL;
constexpr bool externalWakeMask(bool ext1Wake, uint64_t wakeMask, uint64_t externalMask) {
  return ext1Wake && (wakeMask & externalMask) != 0;
}
constexpr bool skipExternalDebounce(bool rawExternalWake, bool usbPresent, bool chargingActive) {
  return rawExternalWake && (usbPresent || chargingActive);
}
constexpr bool shouldCheck(bool usbWake, bool retryWake) {
  return retryWake || usbWake;
}
constexpr bool shouldSleep(bool gaugePresent, bool valid, uint16_t voltageMv) {
  return gaugePresent && (!valid || voltageMv <= minimumBootMv);
}
constexpr bool allowHeldCharging(bool usbPresent, bool configurationReady, bool freshReading, bool chargeEnabled) {
  return usbPresent && configurationReady && freshReading && chargeEnabled;
}
}

#endif
