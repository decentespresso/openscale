#ifndef GRINDER_RUNTIME_REARM_H
#define GRINDER_RUNTIME_REARM_H

static inline bool grinderReadyToStart(float weight) {
  if (grinderRuntime.tarePending || grinderRuntime.relayOn || grinderRuntime.shutdownUnconfirmed) {
    grinderRuntime.zeroTracking = false;
    return false;
  }
  return grinderCanArmAfterTare(grinderRuntime.userTareComplete, grinderZeroStable(weight)) &&
         grinderRuntime.pendingCommand == GRINDER_COMMAND_NONE;
}

static inline void grinderStartFromZero() {
  if (!(grinderSettings.zeroMaxGrams < grinderCutoffGrams(grinderSettings.targetGrams, grinderSettings.safetyMarginGrams))) {
    grinderEnterError("invalid zero range");
    return;
  }
  grinderResetCutoffGuard();
  grinderSetStatus("armed");
  grinderSetState(GRINDER_STATE_ARMED);
  Serial.println("[grinder] armed send ON");
  if (!grinderSendSimpleCommand("ON", GRINDER_COMMAND_ON)) {
    grinderEnterError("on send failed");
  }
}

static inline void grinderTickConnected(float weight, bool freshSample) {
  if (!grinderRuntime.userTareComplete) {
    grinderSetStatus("tare to arm");
    return;
  }
  if (!freshSample) return;
  if (grinderReadyToStart(weight)) {
    grinderStartFromZero();
  } else if (millis() - grinderRuntime.lastRuntimeLogAt >= 2000) {
    grinderRuntime.lastRuntimeLogAt = millis();
    Serial.printf("[grinder] wait zero weight=%.2f range=%.1f..%.1f\n",
                  weight,
                  grinderSettings.zeroMinGrams,
                  grinderSettings.zeroMaxGrams);
  }
}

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
  if (grinderRuntime.removalSeen && grinderReadyToStart(weight) && grinderAutoTareScale()) {
    grinderStartFromZero();
  }
}

#endif
