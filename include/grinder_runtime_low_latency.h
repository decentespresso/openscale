#ifndef GRINDER_RUNTIME_LOW_LATENCY_H
#define GRINDER_RUNTIME_LOW_LATENCY_H

#define GRINDER_CONFIRM_MIN_DURATION_MS 750
#define GRINDER_CONFIRM_MIN_RISE_GRAMS 1.0f
#define GRINDER_CONFIRM_MIN_POSITIVE_SAMPLES 3
#define GRINDER_CONFIRM_MIN_STEP_GRAMS 0.03f

static inline bool grinderActivePlugValidated() {
  return grinderIsMac(grinderSettings.selectedMac) &&
         strcmp(grinderRuntime.activePlugMac, grinderSettings.selectedMac) == 0;
}

static inline bool grinderWriteFastOff() {
  if (!grinderBleConnected() || !grinderActivePlugValidated()) {
    return false;
  }
  return grinderSendCommand("!", 1, GRINDER_COMMAND_OFF);
}

static inline bool grinderSendOff() {
  if (!grinderBleConnected()) {
    return false;
  }
  if (grinderWriteFastOff()) {
    return true;
  }
  return grinderSendSimpleCommand("OFF", GRINDER_COMMAND_OFF);
}

static inline bool grinderRuntimeLocksScaleSampling() {
  return grinderSettings.enabled &&
         (grinderRuntime.state == GRINDER_STATE_GRINDING ||
          grinderRuntime.state == GRINDER_STATE_STOPPING);
}

static inline void grinderResetCutoffGuard() {
  grinderRuntime.cutoffGuard = {};
}

static inline void grinderResetGrindConfirmation() {
  grinderRuntime.grindConfirmed = false;
  grinderRuntime.grindCandidateActive = false;
  grinderRuntime.grindCandidateStartAt = 0;
  grinderRuntime.grindCandidateStartWeight = 0.0f;
  grinderRuntime.grindCandidateLastWeight = 0.0f;
  grinderRuntime.grindCandidatePositiveSamples = 0;
}

static inline void grinderWeightSignalLost() {
  if (!grinderSettings.enabled) return;
  grinderRuntime.zeroTracking = false;
  grinderRuntime.tarePending = false;
  grinderRuntime.tareRequestArmsGrinder = false;
  grinderRuntime.tareRearmRequested = false;
  grinderRuntime.userTareComplete = false;
  grinderRuntime.removalSeen = false;
  grinderRuntime.resumeAfterRecovery = false;
  if (grinderRuntime.state == GRINDER_STATE_ARMED ||
      grinderRuntime.state == GRINDER_STATE_GRINDING ||
      grinderRuntime.state == GRINDER_STATE_STOPPING) {
    grinderEnterError("weight signal");
  } else if (grinderRuntime.state == GRINDER_STATE_AWAIT_ZERO ||
             grinderRuntime.state == GRINDER_STATE_AWAIT_REMOVAL) {
    grinderSetState(GRINDER_STATE_CONNECTED);
    grinderSetStatus("tare to arm");
  }
}

static inline void grinderRuntimeNotifyTareRequested(bool userRequested) {
  if (!grinderSettings.enabled ||
      grinderRuntime.state == GRINDER_STATE_DISABLED ||
      grinderRuntime.state == GRINDER_STATE_ERROR) {
    return;
  }
  if (grinderRuntime.state == GRINDER_STATE_ARMED) {
    grinderEnterError("tare during start");
    return;
  }
  grinderRuntime.tarePending = true;
  grinderRuntime.tareRequestArmsGrinder = grinderRuntime.tareRequestArmsGrinder || userRequested;
  grinderRuntime.zeroTracking = false;
  grinderSetStatus("tare wait");
}

static inline void grinderRuntimeNotifyTareComplete() {
  if (!grinderSettings.enabled) {
    grinderRuntime.tarePending = false;
    return;
  }
  const bool userRequested = grinderRuntime.tareRequestArmsGrinder;
  grinderRuntime.tarePending = false;
  grinderRuntime.tareRequestArmsGrinder = false;
  if (userRequested) {
    grinderRuntime.userTareComplete = true;
  }
  grinderRuntime.grindRateGps = 0.0f;
  grinderRuntime.rateSamples = 0;
  grinderRuntime.lastWeight = 0.0f;
  grinderRuntime.lastWeightAt = millis();
  grinderRuntime.stopWeight = 0.0f;
  grinderResetCutoffGuard();
  grinderResetGrindConfirmation();
  grinderAdaptiveShotReset(&grinderRuntime.adaptiveShot);
  if (grinderRuntime.state == GRINDER_STATE_GRINDING) {
    grinderSetStatus("ready");
  } else if (userRequested && grinderRuntime.state == GRINDER_STATE_STOPPING) {
    grinderRuntime.tareRearmRequested = true;
  } else if (userRequested &&
             (grinderRuntime.state == GRINDER_STATE_AWAIT_REMOVAL || grinderRuntime.state == GRINDER_STATE_AWAIT_ZERO)) {
    grinderRuntime.tareRearmRequested = false;
    grinderSetStatus("zero wait");
    grinderSetState(GRINDER_STATE_CONNECTED);
  } else if (grinderRuntime.state == GRINDER_STATE_CONNECTED) {
    grinderSetStatus(grinderRuntime.userTareComplete ? "zero wait" : "tare to arm");
  } else if (grinderRuntime.state == GRINDER_STATE_ARMED) {
    grinderSetStatus("armed");
  } else if (grinderRuntime.state == GRINDER_STATE_FINDING_PLUG) {
    grinderSetStatus("plug wait");
  }
}

static inline void grinderStartGrindCandidate(float weight, uint32_t now) {
  grinderRuntime.grindCandidateActive = true;
  grinderRuntime.grindCandidateStartAt = now;
  grinderRuntime.grindCandidateStartWeight = weight;
  grinderRuntime.grindCandidateLastWeight = weight;
  grinderRuntime.grindCandidatePositiveSamples = 0;
}

static inline bool grinderTrackGrindConfirmation(float weight, uint32_t now) {
  if (grinderRuntime.grindConfirmed) {
    return true;
  }
  if (!grinderWeightInPositiveDoseRange(weight)) {
    return false;
  }
  if (!grinderRuntime.grindCandidateActive) {
    grinderStartGrindCandidate(weight, now);
    return false;
  }
  if (weight > grinderRuntime.grindCandidateLastWeight + GRINDER_CONFIRM_MIN_STEP_GRAMS &&
      grinderRuntime.grindCandidatePositiveSamples < 255) {
    grinderRuntime.grindCandidatePositiveSamples++;
  }
  grinderRuntime.grindCandidateLastWeight = weight;
  const uint32_t duration = now - grinderRuntime.grindCandidateStartAt;
  const float rise = weight - grinderRuntime.grindCandidateStartWeight;
  if (duration < GRINDER_CONFIRM_MIN_DURATION_MS ||
      rise < GRINDER_CONFIRM_MIN_RISE_GRAMS ||
      grinderRuntime.grindCandidatePositiveSamples < GRINDER_CONFIRM_MIN_POSITIVE_SAMPLES) {
    return false;
  }
  if (grinderRiseExceedsRate(rise, grinderSettings.maxRateGps, duration)) {
    return false;
  }
  grinderRuntime.grindConfirmed = true;
  grinderSetStatus("grinding");
  return true;
}

static inline bool grinderObserveCutoff(float weight, uint32_t sampleAt, float cutoff) {
  return grinderCutoffShouldStop(grinderRuntime.cutoffGuard,
                                 weight,
                                 grinderSettings.zeroMinGrams,
                                 grinderSettings.zeroMaxGrams,
                                 cutoff,
                                 grinderSettings.maxRateGps,
                                 grinderRuntime.tarePending,
                                 sampleAt,
                                 DEFAULT_SIGNAL_TIMEOUT_MS);
}

static inline void grinderTickGrindingCutoff(float weight, uint32_t sampleAt) {
  const bool armed = grinderRuntime.state == GRINDER_STATE_ARMED;
  if (!armed && grinderRuntime.state != GRINDER_STATE_GRINDING) return;
  if (grinderRuntime.cutoffGuard.setupMassBlocked) {
    if (grinderZeroStable(weight)) {
      grinderResetCutoffGuard();
      grinderResetGrindConfirmation();
      if (!armed) grinderSetStatus("ready");
    } else if (!armed) {
      grinderSetStatus("zero wait");
    }
    return;
  }
  const float cutoff = grinderCutoffGrams(grinderSettings.targetGrams, grinderSettings.safetyMarginGrams);
  if (armed) {
    grinderObserveCutoff(weight, sampleAt, cutoff);
    return;
  }
  grinderUpdateRate(weight, sampleAt);
  const float rate = grinderRuntime.rateSamples > 0 ? grinderRuntime.grindRateGps : 0.0f;
  if (!grinderWeightInPositiveDoseRange(weight)) {
    grinderResetGrindConfirmation();
  } else {
    grinderTrackGrindConfirmation(weight, sampleAt);
  }
  if (!grinderObserveCutoff(weight, sampleAt, cutoff)) {
    if (grinderRuntime.cutoffGuard.setupMassBlocked) {
      grinderSetStatus("zero wait");
    }
    return;
  }
  const uint32_t guardAge = sampleAt - grinderRuntime.cutoffGuard.zeroExitAt;
  grinderRuntime.stopWeight = weight;
  if (!grinderSendOff()) {
    grinderEnterError("off send failed");
    return;
  }
  grinderSetStatus("stopping");
  grinderSetState(GRINDER_STATE_STOPPING);
  Serial.printf("[grinder] cutoff weight=%.2f target=%.2f rate=%.2f cutoff=%.2f safety=%.2f guard=%lu\n",
                weight,
                grinderSettings.targetGrams,
                rate,
                cutoff,
                grinderSettings.safetyMarginGrams,
                (unsigned long)guardAge);
}

static inline void grinderRuntimeFreshWeightTick(float weight, uint32_t sampleSequence, uint32_t sampleAt) {
  if (sampleSequence == 0 || grinderRuntime.lastFastWeightSequence == sampleSequence) {
    return;
  }
  grinderRuntime.lastFastWeightSequence = sampleSequence;
  if (!grinderSettings.enabled) return;
  if (grinderRuntime.state == GRINDER_STATE_GRINDING && grinderPlugConnectionStale(millis())) {
    grinderCheckConnectionLoss();
    return;
  }
  grinderTickGrindingCutoff(weight, sampleAt);
}

#endif
