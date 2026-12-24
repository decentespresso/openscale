#ifndef HDS_SCALE_SIGNAL_H
#define HDS_SCALE_SIGNAL_H

#include "scale_sample.h"

static inline bool scaleRangeFaultActive() {
  const auto info = scale.getDebugInfo();
  return !info.signalTimeout && millis() - info.lastConversionTimestamp <= DEFAULT_SIGNAL_TIMEOUT_MS &&
         scaleLastConversionOutOfRange(info);
}

static inline void discardScaleGestures() {
  circle_press_data = {};
  square_press_data = {};
  b_tareByButton = false;
  b_weight_quick_zero = false;
  tapDetectionGated = true;
  if (hasRemoteTareRequest()) consumeRemoteTareRequests();
}

static inline void rejectScaleSignal() {
  scaleSignal.invalid = true;
  scaleSignal.tareConfirmed = false;
  b_adc_recovery_active = true;
  discardScaleGestures();
#if HDS_ENABLE_GRINDER
  grinderWeightSignalLost();
#endif
}

static inline void discardScaleSamples() {
  scale.setSamplesInUse(scale.getSamplesInUse());
  rejectScaleSignal();
}

static inline void checkScaleSignalBeforeTare() {
  if (millis() - scaleSignal.lastSampleAt > DEFAULT_SIGNAL_TIMEOUT_MS) {
    if (!b_adc_recovery_active) scale.setSamplesInUse(scale.getSamplesInUse());
    rejectScaleSignal();
  } else if (scaleSignal.invalid) {
    discardScaleGestures();
  }
}

static inline bool recordScaleConversion(const ADS1232DebugInfo &info) {
  if (!scaleSampleFresh(info) || !scaleConversionInRange(info)) return false;
  if (info.conversionSequence == scaleSignal.lastConversionSequence &&
      info.lastConversionTimestamp == scaleSignal.lastSampleAt) return false;
  scaleSignal.lastSampleAt = info.lastConversionTimestamp;
  scaleSignal.lastConversionSequence = info.conversionSequence;
  return true;
}

static inline bool acceptScaleReading(float weight) {
  if (!isfinite(weight) || !recordScaleConversion(scale.getDebugInfo())) {
    discardScaleSamples();
    return false;
  }
  scaleSignal.invalid = false;
  resetAdcRecoveryState();
  return true;
}

static inline bool refillScaleDataset() {
  const int samples = scale.getSamplesInUse();
  if (b_softSleep || samples <= 0) return false;
  scale.setSamplesInUse(samples);
  const unsigned long startedAt = millis();
  const unsigned long timeout = (samples + 2UL) * ADS1232_DEFAULT_CONVERSION_MS +
                                ADS1232_REFRESH_TIMEOUT_MARGIN_MS;
  int received = 0;
  while (millis() - startedAt <= timeout) {
    if (received && millis() - scaleSignal.lastSampleAt > DEFAULT_SIGNAL_TIMEOUT_MS) return false;
    if (scale.update()) {
      const ADS1232DebugInfo info = scale.getDebugInfo();
      if (info.samplesInUse != samples || info.validSamples != received + 1 ||
          !recordScaleConversion(info)) return false;
      if (++received == samples) return true;
    }
    delay(1);
  }
  return false;
}

#endif
