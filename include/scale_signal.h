#ifndef HDS_SCALE_SIGNAL_H
#define HDS_SCALE_SIGNAL_H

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
  b_adc_recovery_active = true;
  discardScaleGestures();
#if HDS_ENABLE_GRINDER
  grinderWeightSignalLost();
#endif
}

static inline void checkScaleSignalBeforeTare() {
  if (millis() - scaleSignal.lastSampleAt > DEFAULT_SIGNAL_TIMEOUT_MS) {
    rejectScaleSignal();
  } else if (scaleSignal.invalid) {
    discardScaleGestures();
  }
}

static inline bool acceptScaleReading(float weight) {
  const ADS1232DebugInfo info = scale.getDebugInfo();
  if (!isfinite(weight) || info.signalTimeout || info.dataOutOfRange ||
      (info.rawValue == 0 && digitalRead(SCALE_DOUT) == LOW)) {
    scale.setSamplesInUse(info.samplesInUse);
    rejectScaleSignal();
    return false;
  }
  scaleSignal.lastSampleAt = info.lastConversionTimestamp;
  scaleSignal.invalid = false;
  resetAdcRecoveryState();
  return true;
}

#endif
