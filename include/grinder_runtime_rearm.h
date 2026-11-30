#ifndef GRINDER_RUNTIME_REARM_H
#define GRINDER_RUNTIME_REARM_H

static inline bool grinderWeightIndicatesRemoval(float weight) {
  const float negativeRemoval = grinderSettings.zeroMinGrams - grinderSettings.targetToleranceGrams;
  if (weight <= negativeRemoval) {
    return true;
  }
  if (!grinderWeightInZeroRange(weight)) {
    return false;
  }
  const float observedDoseWeight = grinderRuntime.stopWeight > grinderRuntime.adaptiveShot.finalWeight ? grinderRuntime.stopWeight : grinderRuntime.adaptiveShot.finalWeight;
  return observedDoseWeight > grinderSettings.zeroMaxGrams + grinderSettings.targetToleranceGrams &&
         observedDoseWeight - weight >= GRINDER_ADAPTIVE_MIN_SPAN_GRAMS;
}

static inline void grinderTickAwaitRemoval(float weight) {
  const bool removed = grinderWeightIndicatesRemoval(weight);
  if (removed && !grinderRuntime.adaptiveShot.finalWeightLocked) {
    grinderInvalidateAdaptiveShot(GRINDER_ADAPTIVE_SKIP_REMOVED);
  } else {
    grinderTrackAdaptiveShot(weight);
  }
  grinderLearnAdaptiveSafetyIfReady();
  if (removed) {
    grinderLearnAdaptiveSafety();
    grinderRuntime.removalSeen = true;
    grinderSetStatus("await zero");
    grinderSetState(GRINDER_STATE_AWAIT_ZERO);
  }
}

static inline void grinderTickAwaitZero(float weight) {
  if (!grinderRuntime.userTareComplete || !grinderRuntime.removalSeen ||
      grinderRuntime.tarePending || grinderRuntime.relayOn || grinderRuntime.shutdownUnconfirmed) {
    grinderRuntime.zeroTracking = false;
    return;
  }
  if (!grinderZeroStable(weight) || grinderRuntime.pendingCommand != GRINDER_COMMAND_NONE ||
      !grinderAutoTareScale()) {
    return;
  }
  grinderSetStatus("armed");
  grinderSetState(GRINDER_STATE_ARMED);
  grinderTickArmed();
}

#endif
