#ifndef HDS_DRS_H
#define HDS_DRS_H

#include "config.h"

#if HDS_ENABLE_HDS_DRS

#include "declare.h"
#include "hds_drs_storage.h"
#include "parameter.h"

inline bool hdsDrsIsActive() {
  return activeIntegration == IntegrationMode::Drs;
}

constexpr float HDS_DRS_POUR_START_MIN_G = 1.0f;
constexpr unsigned long HDS_DRS_POUR_CONFIRM_MS = 400;
constexpr unsigned long HDS_DRS_POUR_START_DELAY_MS = 3000;
constexpr float HDS_DRS_POUR_STABLE_G = 0.2f;
constexpr unsigned long HDS_DRS_POUR_STABLE_MS = 1000;
constexpr float HDS_DRS_POUR_CUP_REMOVED_G = 50.0f;
constexpr float HDS_DRS_MIN_MEASURED_DOSE_G = 3.0f;
constexpr float HDS_DRS_ESPRESSO_CUP_MIN_G = 30.0f;
constexpr float HDS_DRS_ESPRESSO_STABLE_G = 0.5f;
constexpr float HDS_DRS_ESPRESSO_FLOW_STABLE_G = 0.2f;
constexpr float HDS_DRS_ESPRESSO_NEGATIVE_TARE_G = -0.5f;
constexpr unsigned long HDS_DRS_ESPRESSO_SETTLED_MS = 1000;
constexpr unsigned long HDS_DRS_FLOW_WINDOW_MS = 700;
constexpr unsigned long HDS_DRS_FLOW_MIN_SPAN_MS = 200;
constexpr unsigned long HDS_DRS_FLOW_GAP_MS = 350;
constexpr float HDS_DRS_MIN_BREW_GAIN_G = 0.5f;
constexpr float HDS_DRS_FLOW_GAIN_STEP_G = 0.1f;
constexpr float HDS_DRS_BREW_FALL_TOLERANCE_G = 0.5f;
constexpr unsigned long HDS_DRS_BREW_FALL_SETTLE_MS = 350;
constexpr float HDS_DRS_ESPRESSO_LIFT_FALL_G = 15.0f;
constexpr float HDS_DRS_ESPRESSO_LIFT_NEGATIVE_G = -5.0f;
constexpr float HDS_DRS_ESPRESSO_EMPTY_TOLERANCE_G = 2.0f;
constexpr float HDS_DRS_TARGET_WARNING_G = 2.0f;
constexpr unsigned long HDS_DRS_RECIPE_TARE_TIMEOUT_MS = 5000;

inline void hdsDrsResetPourDetection() {
  drsPourLastWeight = 0.0f;
  drsPourStableWeight = 0.0f;
  drsPourStableSince = 0;
  drsPourStable = false;
}

inline void hdsDrsResetExtractionStamps() {
  drsEspressoCupTaredAt = 0;
  t_extraction_begin = 0;
  t_extraction_first_drop = 0;
  t_extraction_last_drop = 0;
  t_scale_stable = millis();
  aWeight = drsExtractionWeight;
}

inline float hdsDrsBrewRatio() {
  return b_extraction && f_weight_dose > 0.0f && drsExtractionWeight > 0.0f
             ? drsExtractionWeight / f_weight_dose : 0.0f;
}

inline float hdsDrsDefaultDose() {
  return drsBrewMode ? drsEspressoDose : drsPourDose;
}

inline bool hdsDrsSetModeDose(int mode, float updated) {
  if ((mode != 0 && mode != 1) || !hdsDrsDoseValid(updated)) return false;
  float &dose = mode ? drsEspressoDose : drsPourDose;
  if (updated != dose && !hdsDrsStoreDose(mode, updated)) return false;
  dose = updated;
  if (b_extraction && !drsBrewResult.valid && drsUseDefaultDose &&
      drsBrewMode == mode && (mode || !drsGuideActiveRecipe)) {
    f_weight_dose = updated;
  }
  return true;
}

inline bool hdsDrsAdjustModeDose(int mode, float delta) {
  const float dose = mode ? drsEspressoDose : drsPourDose;
  return hdsDrsSetModeDose(mode, fminf(100.0f, fmaxf(1.0f, dose + delta)));
}

inline bool hdsDrsAdjustTargetRatio(int delta) {
  const uint8_t ratio = drsEspressoTargetRatio;
  uint8_t next = ratio;
  if (delta > 0 && ratio < drsTargetRatioMax) ++next;
  if (delta < 0 && ratio > drsTargetRatioMin) --next;
  if (next == ratio) return true;
  if (!hdsDrsStoreEspressoTarget(next, drsEspressoTargetEnabled)) return false;
  drsEspressoTargetRatio = next;
  return true;
}

inline DrsTargetState hdsDrsTargetState() {
  const float target = drsBrewCapture.targetWeight;
  if (!drsBrewMode || !stopWatch.isRunning() || target <= 0.0f) return DrsTargetState::None;
  if (drsExtractionWeight >= target) return DrsTargetState::Reached;
  if (drsExtractionWeight >= target - HDS_DRS_TARGET_WARNING_G) return DrsTargetState::Near;
  return DrsTargetState::None;
}

inline const DrsGuideRecipe *hdsDrsSelectedRecipe() {
  return drsBrewMode ? nullptr : drsGuideActiveRecipe;
}

inline bool hdsDrsRecipeStartPending() {
  return drsRecipeStart == DrsRecipeStart::Requested || drsRecipeStart == DrsRecipeStart::AwaitingTare;
}

inline bool hdsDrsRecipeArming() {
  return hdsDrsRecipeStartPending() || drsRecipeStart == DrsRecipeStart::AwaitingWater;
}

inline bool hdsDrsBrewStartBusy() {
  return hdsDrsRecipeArming() || drsEspressoAwaitingDrop;
}

inline DrsBrewStartPhase hdsDrsBrewStartStatus() {
  if (!hdsDrsIsActive()) return DrsBrewStartPhase::Idle;
  if (drsRecipeStart == DrsRecipeStart::Failed) return DrsBrewStartPhase::TareFailed;
  if (hdsDrsRecipeStartPending()) return DrsBrewStartPhase::Taring;
  if (drsRecipeStart == DrsRecipeStart::AwaitingWater || drsEspressoAwaitingDrop) {
    return drsBrewMode ? DrsBrewStartPhase::AwaitingDrop : DrsBrewStartPhase::AwaitingWater;
  }
  return DrsBrewStartPhase::Idle;
}

inline bool hdsDrsRecipeTareReady() {
  return b_ready_to_brew && fabsf(drsExtractionWeight) <= HDS_DRS_POUR_STABLE_G;
}

inline DrsGuideSnapshot hdsDrsGuideStatus(unsigned long now) {
  const auto *recipe = hdsDrsIsActive() ? hdsDrsSelectedRecipe() : nullptr;
  DrsGuideSnapshot guide{};
  if (!recipe) return guide;
  for (uint8_t i = 0; i < drsGuideNameSize; ++i) guide.name[i] = recipe->name[i];
  guide.doseDg = recipe->doseDg;
  guide.count = recipe->count;
  guide.paceDg = -1;
  guide.missedAny = drsGuideRun.missedAny;
  if (drsRecipeStart == DrsRecipeStart::Failed) guide.phase = DrsGuideDisplayPhase::TareFailed;
  else if (hdsDrsRecipeStartPending()) guide.phase = DrsGuideDisplayPhase::Taring;
  else if (drsRecipeStart == DrsRecipeStart::AwaitingWater) {
    guide.phase = DrsGuideDisplayPhase::AwaitingWater;
    guide.step = 1;
    guide.targetDg = recipe->steps[0].targetDg;
  } else if (!b_extraction) guide.phase = DrsGuideDisplayPhase::Setup;
  else if (drsBrewResult.valid) guide.phase = DrsGuideDisplayPhase::Finished;
  else if (drsGuideRun.phase == DrsGuidePhase::Done) {
    guide.phase = DrsGuideDisplayPhase::Drawdown;
    guide.targetDg = drsGuidePreviousTargetDg(*recipe, recipe->count);
  } else if (drsGuideRunning(drsGuideRun)) {
    const bool pour = drsGuideRun.phase == DrsGuidePhase::Pour;
    guide.phase = pour ? DrsGuideDisplayPhase::Pour : DrsGuideDisplayPhase::Wait;
    guide.step = drsGuideRun.step + 1;
    uint8_t pourStep = drsGuideRun.step;
    while (pourStep && !recipe->steps[pourStep].targetDg) --pourStep;
    guide.targetDg = recipe->steps[pourStep].targetDg;
    guide.previousTargetDg = drsGuidePreviousTargetDg(*recipe, pourStep);
    guide.remainingMs = drsGuideRemainingMs(drsGuideRun, *recipe, now);
    guide.reached = drsGuideRun.reached;
    guide.overshot = drsGuideRun.overshot;
    if (pour) {
      guide.paceDg = drsGuidePaceDg(*recipe, drsGuideRun, now);
      guide.paceRateDg = drsGuidePaceRateDg(*recipe, drsGuideRun.step);
      if (guide.paceDg >= 0 && drsShotTiming.sampleValid &&
          static_cast<uint32_t>(drsShotTiming.sampleMs - drsGuideRun.stepAt) < 0x80000000UL &&
          static_cast<uint32_t>(now - drsShotTiming.sampleMs) <= HDS_DRS_FLOW_GAP_MS) {
        guide.paceDg = drsGuidePaceDg(*recipe, drsGuideRun, drsShotTiming.sampleMs);
        const auto difference = lroundf(drsExtractionWeight * 10) - guide.paceDg;
        guide.paceState = difference < -20 ? DrsGuidePaceState::Below :
                          difference > 20 ? DrsGuidePaceState::Above : DrsGuidePaceState::InRange;
      }
    } else {
      for (uint8_t i = guide.step; i < recipe->count && !guide.nextDg; ++i) guide.nextDg = recipe->steps[i].targetDg;
    }
  } else guide.phase = hdsDrsRecipeTareReady() ? DrsGuideDisplayPhase::Ready : DrsGuideDisplayPhase::Setup;
  if (guide.step) {
    const auto &cue = recipe->steps[guide.step - 1].cue;
    for (uint8_t i = 0; i < drsGuideCueSize && cue[i]; ++i) guide.cue[i] = cue[i];
  }
  return guide;
}

inline void hdsDrsCopyGuideSnapshot(volatile DrsGuideSnapshot &target, const volatile DrsGuideSnapshot &source) {
  for (uint8_t i = 0; i < drsGuideNameSize; ++i) target.name[i] = source.name[i];
  for (uint8_t i = 0; i < drsGuideCueSize; ++i) target.cue[i] = source.cue[i];
  target.phase = source.phase;
  target.step = source.step;
  target.count = source.count;
  target.targetDg = source.targetDg;
  target.previousTargetDg = source.previousTargetDg;
  target.doseDg = source.doseDg;
  target.nextDg = source.nextDg;
  target.paceRateDg = source.paceRateDg;
  target.paceDg = source.paceDg;
  target.paceState = source.paceState;
  target.remainingMs = source.remainingMs;
  target.reached = source.reached;
  target.overshot = source.overshot;
  target.missedAny = source.missedAny;
}

inline DrsShotPhase hdsDrsShotPhase(bool extraction) {
  if (drsBrewResult.valid) return DrsShotPhase::Finished;
  if (!extraction) return DrsShotPhase::Idle;
  if (!stopWatch.isRunning() && !drsEspressoAwaitingDrop &&
      !(drsBrewMode && drsRecipeStart == DrsRecipeStart::AwaitingWater)) return DrsShotPhase::Idle;
  if (drsBrewMode && !drsBrewCapture.hasDrink) return DrsShotPhase::Waiting;
  return DrsShotPhase::Brewing;
}

inline void hdsDrsRefreshSnapshots() {
  const bool enabled = hdsDrsIsActive();
  const bool extraction = enabled && b_extraction;
  const float weight = extraction ? drsExtractionWeight : f_displayedValue;
  const float flow = extraction ? f_flow_rate : 0.0f;
  const float ratio = extraction ? hdsDrsBrewRatio() : 0.0f;
  const float dose = extraction ? f_weight_dose : hdsDrsDefaultDose();
  const auto shotPhase = enabled ? hdsDrsShotPhase(extraction) : DrsShotPhase::Idle;
  const bool hasShot = shotPhase != DrsShotPhase::Idle;
  const auto shot = hasShot ? drsShotTiming : DrsShotTiming{};
  const int shotMode = hasShot ? drsBrewCapture.mode : drsBrewMode;
  const bool firstDropSeen = hasShot && shotMode && drsBrewCapture.hasDrink;
  const DrsStatusSnapshot snapshot{
    enabled,
    extraction,
    drsBrewMode,
    isfinite(weight) ? weight : 0.0f,
    isfinite(flow) ? flow : 0.0f,
    isfinite(ratio) ? ratio : 0.0f,
    isfinite(dose) ? dose : 0.0f,
    stopWatch.elapsed(),
    stopWatch.isRunning(),
    shotPhase,
    shot,
    firstDropSeen ? static_cast<uint32_t>(t_extraction_first_drop) - shot.originMs : 0,
    firstDropSeen,
    hasShot && isfinite(drsBrewCapture.dose) ? drsBrewCapture.dose : 0.0f,
    hasShot && isfinite(drsBrewCapture.targetWeight) ? drsBrewCapture.targetWeight : 0.0f,
    hasShot && !extraction ? drsBrewCapture.precision : static_cast<uint8_t>(i_decimal_precision == 2 ? 2 : 1),
    hasShot ? drsBrewResult : DrsBrewResult{},
    hdsDrsGuideStatus(millis()), hdsDrsBrewStartStatus(), shotMode, drsGuideRevision
  };
  portENTER_CRITICAL(&drsStatusMux);
  drsStatusSnapshot.enabled = snapshot.enabled;
  drsStatusSnapshot.extraction = snapshot.extraction;
  drsStatusSnapshot.mode = snapshot.mode;
  drsStatusSnapshot.weight = snapshot.weight;
  drsStatusSnapshot.flow = snapshot.flow;
  drsStatusSnapshot.ratio = snapshot.ratio;
  drsStatusSnapshot.dose = snapshot.dose;
  drsStatusSnapshot.timer = snapshot.timer;
  drsStatusSnapshot.timerRunning = snapshot.timerRunning;
  drsStatusSnapshot.shotPhase = snapshot.shotPhase;
  drsStatusSnapshot.shotTiming.id = snapshot.shotTiming.id;
  drsStatusSnapshot.shotTiming.originMs = snapshot.shotTiming.originMs;
  drsStatusSnapshot.shotTiming.sampleMs = snapshot.shotTiming.sampleMs;
  drsStatusSnapshot.shotTiming.timerStartMs = snapshot.shotTiming.timerStartMs;
  drsStatusSnapshot.shotTiming.sampleValid = snapshot.shotTiming.sampleValid;
  drsStatusSnapshot.shotTiming.timerStarted = snapshot.shotTiming.timerStarted;
  drsStatusSnapshot.shotTiming.fallingSample = snapshot.shotTiming.fallingSample;
  drsStatusSnapshot.firstDropMs = snapshot.firstDropMs;
  drsStatusSnapshot.firstDropSeen = snapshot.firstDropSeen;
  drsStatusSnapshot.shotDose = snapshot.shotDose;
  drsStatusSnapshot.shotTarget = snapshot.shotTarget;
  drsStatusSnapshot.precision = snapshot.precision;
  drsStatusSnapshot.result.weight = snapshot.result.weight;
  drsStatusSnapshot.result.ratio = snapshot.result.ratio;
  drsStatusSnapshot.result.averageFlow = snapshot.result.averageFlow;
  drsStatusSnapshot.result.peakFlow = snapshot.result.peakFlow;
  drsStatusSnapshot.result.seconds = snapshot.result.seconds;
  drsStatusSnapshot.result.valid = snapshot.result.valid;
  hdsDrsCopyGuideSnapshot(drsStatusSnapshot.guide, snapshot.guide);
  drsStatusSnapshot.start = snapshot.start;
  drsStatusSnapshot.shotMode = snapshot.shotMode;
  drsStatusSnapshot.guideRevision = snapshot.guideRevision;
  portEXIT_CRITICAL(&drsStatusMux);
}

inline DrsStatusSnapshot hdsDrsReadSnapshot() {
  portENTER_CRITICAL(&drsStatusMux);
  DrsStatusSnapshot snapshot{
    drsStatusSnapshot.enabled, drsStatusSnapshot.extraction,
    drsStatusSnapshot.mode, drsStatusSnapshot.weight, drsStatusSnapshot.flow,
    drsStatusSnapshot.ratio, drsStatusSnapshot.dose, drsStatusSnapshot.timer,
    drsStatusSnapshot.timerRunning,
    drsStatusSnapshot.shotPhase,
    {drsStatusSnapshot.shotTiming.id, drsStatusSnapshot.shotTiming.originMs,
     drsStatusSnapshot.shotTiming.sampleMs, drsStatusSnapshot.shotTiming.timerStartMs,
     drsStatusSnapshot.shotTiming.sampleValid, drsStatusSnapshot.shotTiming.timerStarted,
     drsStatusSnapshot.shotTiming.fallingSample},
    drsStatusSnapshot.firstDropMs,
    drsStatusSnapshot.firstDropSeen,
    drsStatusSnapshot.shotDose,
    drsStatusSnapshot.shotTarget,
    drsStatusSnapshot.precision,
    {drsStatusSnapshot.result.weight, drsStatusSnapshot.result.ratio,
     drsStatusSnapshot.result.averageFlow, drsStatusSnapshot.result.peakFlow,
     drsStatusSnapshot.result.seconds, drsStatusSnapshot.result.valid}, {}, drsStatusSnapshot.start,
    drsStatusSnapshot.shotMode, drsStatusSnapshot.guideRevision
  };
  hdsDrsCopyGuideSnapshot(snapshot.guide, drsStatusSnapshot.guide);
  portEXIT_CRITICAL(&drsStatusMux);
  return snapshot;
}

inline void hdsDrsResetFlow() {
  drsPourStart = {};
  f_flow_rate = 0.0f;
  drsFlowWindow.count = 0;
  drsShotTiming.sampleValid = drsShotTiming.fallingSample = false;
}

inline void hdsDrsClearProfile() {
  if (!drsBrewCapture.profile.doseDg) return;
  drsBrewCapture.profile = {};
  drsUseDefaultDose = true;
  if (!drsBrewResult.valid && drsBrewMode) f_weight_dose = hdsDrsDefaultDose();
}

inline void hdsDrsStopTimer() {
  hdsDrsClearProfile();
  stopWatch.stop();
  drsRecipeStart = hdsDrsRecipeStartPending() || drsRecipeStart == DrsRecipeStart::CancelledTare
    ? DrsRecipeStart::CancelledTare : DrsRecipeStart::Idle;
  drsRecipeWater = drsRecipeLift = {};
  b_ready_to_brew = false;
  drsEspressoAwaitingDrop = false;
  drsEspressoRearm.waiting = false;
  drsEspressoRearm.settling = false;
  hdsDrsResetPourDetection();
  hdsDrsResetFlow();
  recordEnergyActivity();
}

inline void hdsDrsTimerStop() {
  if (stopWatch.isRunning() && drsBrewCapture.hasDrink) {
    const float weight = drsBrewCapture.lastWeight;
    const unsigned long flowMs = drsBrewCapture.lastFlowAt - drsBrewCapture.firstFlowAt;
    const float gain = drsBrewCapture.lastFlowWeight - drsBrewCapture.firstFlowWeight;
    const float dose = drsBrewCapture.dose;
    drsBrewResult = {weight, dose > 0.0f ? weight / dose : 0.0f,
                    flowMs ? gain * (1000.0f / flowMs) : 0.0f, drsBrewCapture.peakFlow,
                    stopWatch.elapsed(), true};
  }
  hdsDrsStopTimer();
  if (!drsBrewResult.valid) drsGuideReset(drsGuideRun);
}

inline void hdsDrsTimerReset() {
  hdsDrsStopTimer();
  drsGuideReset(drsGuideRun);
  stopWatch.reset();
  hdsDrsResetExtractionStamps();
  if (drsBrewResult.valid && drsUseDefaultDose && !hdsDrsSelectedRecipe()) f_weight_dose = hdsDrsDefaultDose();
  drsBrewCapture = {};
  drsBrewResult = {};
  drsShotTiming = {};
}

inline void hdsDrsResetForNextShot() {
  const bool wasReady = b_ready_to_brew;
  hdsDrsTimerReset();
  if (!drsBrewMode) return;
  b_ready_to_brew = wasReady;
  drsEspressoRearm.waiting = drsEspressoRearm.cupWeight > 0.0f;
}

inline void hdsDrsPrepareBrew(DrsWire::EspressoProfile profile = {}) {
  hdsDrsTimerReset();
  if (drsBrewMode && profile.valid()) {
    drsBrewCapture.profile = profile;
    drsUseDefaultDose = false;
    f_weight_dose = profile.doseDg / 10.0f;
  }
  if (++drsShotSequence == 0) ++drsShotSequence;
  drsShotTiming.id = drsShotSequence;
  drsShotTiming.originMs = t_scale_stable;
  drsBrewCapture.startWeight = drsExtractionWeight;
  drsBrewCapture.lastWeight = drsExtractionWeight;
  drsBrewCapture.dose = f_weight_dose;
  drsBrewCapture.mode = drsBrewMode;
  const auto ratio = drsBrewCapture.profile.ratio;
  if (drsBrewMode && (ratio || drsEspressoTargetEnabled)) {
    drsBrewCapture.targetWeight = f_weight_dose * (ratio ? ratio : drsEspressoTargetRatio) / 10.0f;
  }
}

inline void hdsDrsStartClock(uint32_t now) {
  const auto *recipe = hdsDrsSelectedRecipe();
  const bool armed = drsRecipeStart == DrsRecipeStart::AwaitingWater;
  if (recipe && !armed) return;
  if (recipe) f_weight_dose = recipe->doseDg / 10.0f;
  if (!drsEspressoAwaitingDrop && !(drsBrewMode && armed)) {
    hdsDrsPrepareBrew();
    if (drsBrewMode) drsEspressoCupTaredAt = t_scale_stable;
  }
  if (armed) drsRecipeStart = DrsRecipeStart::Idle;
  drsRecipeWater = {};
  drsEspressoAwaitingDrop = false;
  if (armed && !drsBrewMode) {
    drsShotTiming.originMs = now;
    drsBrewCapture.startWeight = 0.0f;
  }
  if (recipe) drsGuideBegin(drsGuideRun, *recipe, now);
  drsShotTiming.timerStartMs = now - drsShotTiming.originMs;
  drsShotTiming.timerStarted = true;

  if (drsBrewMode) t_extraction_begin = now;
  stopWatch.start();
}

inline void hdsDrsArmRecipe() {
  if (drsBrewMode) {
    hdsDrsPrepareBrew(drsBrewCapture.profile);
    drsEspressoCupTaredAt = t_scale_stable;
  } else {
    hdsDrsTimerReset();
  }
  drsRecipeStart = DrsRecipeStart::AwaitingWater;
}

inline void hdsDrsPrepareManualTare() {
  if (!b_extraction && !drsBrewResult.valid) return;
  drsRecipeStart = DrsRecipeStart::Idle;
  drsEspressoPrimeTarePending = false;
  drsEspressoRearm = {};
  hdsDrsTimerReset();
}

inline void hdsDrsApplyEspressoPrimeTare() {
  if (!drsEspressoPrimeTarePending) return;
  drsEspressoPrimeTarePending = false;
  tareScaleWhenAdcReady("DRS espresso setup tare");
}

inline void hdsDrsEnterExtraction(bool legacy = true) {
  if (!hdsDrsIsActive() || b_extraction || b_menu ||
      b_calibration || b_ota || b_softSleep || chargingUiActive() || b_bootTare ||
      b_adc_recovery_active || !isfinite(f_displayedValue) || f_displayedValue > OVER_WEIGHT) return;
  b_extraction = true;
  const float dose = f_displayedValue;
  drsUseDefaultDose = !legacy || dose < HDS_DRS_MIN_MEASURED_DOSE_G;
  const auto *recipe = hdsDrsSelectedRecipe();
  f_weight_dose = recipe ? recipe->doseDg / 10.0f :
    drsUseDefaultDose ? hdsDrsDefaultDose() : dose;
  drsEspressoPrimeTarePending = legacy && drsBrewMode != 0;
  drsExtractionWeight = drsEspressoPrimeTarePending ? 0.0f : f_displayedValue;
  drsRecipeStart = DrsRecipeStart::Idle;
  hdsDrsTimerReset();
  hdsDrsRefreshSnapshots();
}

inline void hdsDrsExitExtraction(bool keepFinished = false) {
  if (!b_extraction && (!drsBrewResult.valid || keepFinished)) return;
  b_extraction = false;
  drsExtractionWeight = 0.0f;
  drsUseDefaultDose = true;
  drsEspressoPrimeTarePending = false;
  drsEspressoRearm = {};
  f_weight_dose = hdsDrsDefaultDose();
  if (keepFinished && drsBrewResult.valid) {
    drsBrewCapture.precision = i_decimal_precision == 2 ? 2 : 1;
    hdsDrsStopTimer();
    drsGuideReset(drsGuideRun);
    stopWatch.reset();
  } else hdsDrsTimerReset();
  hdsDrsRefreshSnapshots();
}

#include "hds_drs_brew_start.h"

inline void hdsDrsToggleExtraction() {
  if (b_extraction) {
    hdsDrsExitExtraction();
  } else {
    hdsDrsEnterExtraction();
  }
}

inline bool hdsDrsSetMode(int mode, bool persist = true) {
  if (!hdsDrsIsActive()) return false;
  mode = mode ? 1 : 0;
  if (mode != drsBrewMode && b_extraction && (hdsDrsBrewStartBusy() || stopWatch.isRunning())) return false;
  if (persist && !hdsDrsStoreMode(mode)) return false;
  if (drsBrewMode == mode) return true;
  if (drsRecipeStart != DrsRecipeStart::CancelledTare) drsRecipeStart = DrsRecipeStart::Idle;
  drsBrewMode = mode;
  const auto *recipe = hdsDrsSelectedRecipe();
  drsUseDefaultDose = true;
  f_weight_dose = recipe && b_extraction ? recipe->doseDg / 10.0f : hdsDrsDefaultDose();
  if (b_extraction) {
    drsEspressoRearm = {};
    drsEspressoPrimeTarePending = false;
    hdsDrsTimerReset();
  }
  hdsDrsRefreshSnapshots();
  return true;
}

inline bool hdsDrsToggleMode() {
  return hdsDrsSetMode(drsBrewMode ? 0 : 1);
}

inline void hdsDrsOnTareComplete(bool espressoCupTared) {
  if (!b_extraction) return;
  const bool requested = hdsDrsRecipeStartPending();
  drsEspressoRearm = {};
  if ((espressoCupTared || (requested && drsBrewMode)) && drsExtractionWeight > HDS_DRS_ESPRESSO_CUP_MIN_G &&
      drsExtractionWeight <= OVER_WEIGHT) {
    drsEspressoRearm.cupWeight = drsExtractionWeight;
  }
  drsExtractionWeight = 0.0f;
  aWeight = 0.0f;
  if (drsRecipeStart == DrsRecipeStart::CancelledTare) {
    drsRecipeStart = DrsRecipeStart::Idle;
  } else if (drsRecipeStart == DrsRecipeStart::Failed) {
    return;
  } else if (requested) {
    hdsDrsArmRecipe();
  } else if (espressoCupTared) {
    hdsDrsPrepareBrew();
    drsEspressoCupTaredAt = t_scale_stable;
    drsEspressoAwaitingDrop = true;
  } else if (!drsBrewResult.valid || !hdsDrsSelectedRecipe()) {
    hdsDrsTimerReset();
    b_ready_to_brew = true;
    t_ready_to_brew = millis();
    t_scale_stable = t_ready_to_brew;
  }
}

inline void hdsDrsUpdateFlow(unsigned long now, bool collectOnly = false) {
  constexpr auto capacity = DrsFlowWindow::capacity;
  auto &window = drsFlowWindow;
  if (window.count) {
    const auto last = window.samples[(window.next + capacity - 1) % capacity];
    const unsigned long elapsed = now - last.at;
    if (!elapsed) return;
    if (elapsed > HDS_DRS_FLOW_GAP_MS) hdsDrsResetFlow();
  }
  window.samples[window.next] = {now, drsExtractionWeight};
  window.next = (window.next + 1) % capacity;
  if (window.count < capacity) ++window.count;
  while (now - window.samples[(window.next + capacity - window.count) % capacity].at >
         HDS_DRS_FLOW_WINDOW_MS) {
    --window.count;
  }
  const auto oldest = window.samples[(window.next + capacity - window.count) % capacity];
  if (collectOnly || now - oldest.at < HDS_DRS_FLOW_MIN_SPAN_MS) {
    f_flow_rate = 0.0f;
    return;
  }
  float sumX = 0.0f, sumY = 0.0f, sumXX = 0.0f, sumXY = 0.0f;
  for (unsigned int i = 0; i < window.count; ++i) {
    const auto sample = window.samples[(window.next + capacity - window.count + i) % capacity];
    const float x = sample.at - oldest.at;
    const float y = sample.weight - oldest.weight;
    sumX += x;
    sumY += y;
    sumXX += x * x;
    sumXY += x * y;
  }
  const float count = window.count;
  f_flow_rate = fmaxf(0.0f, 1000.0f * (count * sumXY - sumX * sumY) /
                             (count * sumXX - sumX * sumX));
}

inline void hdsDrsRecordBrewSample(unsigned long now) {
  auto &brew = drsBrewCapture;
  brew.lastWeight = drsExtractionWeight;
  if (!brew.hasDrink) {
    if (brew.lastWeight - brew.startWeight < HDS_DRS_MIN_BREW_GAIN_G) return;
    brew.hasDrink = true;
    brew.firstFlowAt = brew.lastFlowAt = now;
    brew.firstFlowWeight = brew.lastFlowWeight = brew.lastWeight;
    if (drsBrewMode) {
      t_extraction_first_drop = now;
      aWeight = brew.lastWeight;
    }
  } else if (brew.lastWeight - brew.lastFlowWeight >= HDS_DRS_FLOW_GAIN_STEP_G) {
    brew.lastFlowWeight = brew.lastWeight;
    brew.lastFlowAt = now;
  }
  brew.peakFlow = fmaxf(brew.peakFlow, f_flow_rate);
}

inline bool hdsDrsBrewWeightSettled(float fall, unsigned long now) {
  auto &brew = drsBrewCapture;
  if (fall <= HDS_DRS_BREW_FALL_TOLERANCE_G) {
    brew.falling = false;
    return true;
  }
  if (drsBrewMode || drsExtractionWeight < 0.0f) hdsDrsResetFlow();
  else f_flow_rate = 0.0f;
  if (drsExtractionWeight < 0.0f) return false;
  if (!brew.falling || fabsf(drsExtractionWeight - brew.fallingWeight) >
                       HDS_DRS_POUR_STABLE_G) {
    brew.falling = true;
    brew.fallingWeight = drsExtractionWeight;
    brew.fallStableSince = now;
    return false;
  }
  if (now - brew.fallStableSince < HDS_DRS_BREW_FALL_SETTLE_MS) return false;
  brew.lastWeight = drsExtractionWeight;
  brew.falling = false;
  return true;
}

inline bool hdsDrsConfirmPour(unsigned long now, bool armed) {
  const float weight = drsExtractionWeight;
  if (armed ? weight < HDS_DRS_POUR_START_MIN_G : weight <= HDS_DRS_POUR_START_MIN_G) {
    hdsDrsResetFlow();
    return false;
  }
  if (drsPourStart.peak == 0.0f || now - drsPourStart.last > HDS_DRS_FLOW_GAP_MS) {
    hdsDrsResetFlow();
    drsPourStart = {now, now, weight};
  }
  if (drsPourStart.peak - weight > HDS_DRS_POUR_STABLE_G) {
    hdsDrsResetFlow();
    return false;
  }
  drsPourStart.last = now;
  drsPourStart.peak = fmaxf(drsPourStart.peak, weight);
  if (now - drsPourStart.since >= HDS_DRS_POUR_CONFIRM_MS) return true;
  hdsDrsUpdateFlow(now, true);
  return false;
}

inline void hdsDrsUpdatePour(unsigned long now) {
  const bool guided = hdsDrsSelectedRecipe();
  if (!stopWatch.isRunning()) {
    const bool armed = drsRecipeStart == DrsRecipeStart::AwaitingWater;
    if (!armed && (guided || !b_ready_to_brew || hdsDrsRecipeStartPending() ||
                   now - t_ready_to_brew < HDS_DRS_POUR_START_DELAY_MS)) return;
    if (!hdsDrsConfirmPour(now, armed)) return;
    const auto initialFlow = drsFlowWindow;
    hdsDrsStartClock(now);
    drsFlowWindow = initialFlow;
    if (!armed) drsBrewCapture.startWeight = 0.0f;
  }
  const bool lifted = drsPourStable && drsPourStableWeight - drsExtractionWeight >= HDS_DRS_POUR_CUP_REMOVED_G;
  if (guided ? drsGuideConfirmSignal(drsRecipeLift, now, lifted, HDS_DRS_FLOW_GAP_MS) : lifted) {
    if (!drsUi.confirming) hdsDrsTimerStop();
    return;
  }
  if (drsPourStableSince == 0 ||
      fabsf(drsExtractionWeight - drsPourLastWeight) > HDS_DRS_POUR_STABLE_G) {
    drsPourLastWeight = drsExtractionWeight;
    drsPourStableSince = now;
  } else if (now - drsPourStableSince >= HDS_DRS_POUR_STABLE_MS) {
    drsPourStable = true;
    drsPourStableWeight = drsPourLastWeight;
  }
}

inline void hdsDrsTrackEspressoFlow(unsigned long now) {
  if (!drsBrewCapture.hasDrink) return;
  const float change = drsExtractionWeight - aWeight;
  if (fabsf(change) >= HDS_DRS_ESPRESSO_FLOW_STABLE_G || f_flow_rate >= 0.05f) {
    aWeight = drsExtractionWeight;
    t_extraction_last_drop = 0;
  } else if (t_extraction_last_drop == 0) {
    t_extraction_last_drop = now;
  } else if (!drsUi.confirming && now - t_extraction_last_drop >= HDS_DRS_ESPRESSO_SETTLED_MS &&
             now - t_extraction_first_drop >= (unsigned long)i_extraction_minimium_timer * 1000UL) {
    hdsDrsTimerStop();
  }
}

inline bool hdsDrsUpdateEspresso(unsigned long now) {
  if (now - t_scale_stable < (unsigned long)scaleStableInterval) return false;
  t_scale_stable = now;
  if (stopWatch.isRunning()) {
    hdsDrsTrackEspressoFlow(now);
    return false;
  }
  if (!b_ready_to_brew) return false;
  const bool stable = fabsf(drsExtractionWeight - aWeight) < HDS_DRS_ESPRESSO_STABLE_G;
  aWeight = drsExtractionWeight;
  if (!stable) return false;
  if (drsExtractionWeight > HDS_DRS_ESPRESSO_CUP_MIN_G && drsExtractionWeight <= OVER_WEIGHT) {
    return tareScaleWhenAdcReady("DRS espresso cup tare");
  }
  if (drsExtractionWeight < HDS_DRS_ESPRESSO_NEGATIVE_TARE_G) {
    tareScaleWhenAdcReady("DRS espresso negative tare");
  }
  return false;
}

inline void hdsDrsCheckEspressoRearm(unsigned long now) {
  auto &rearm = drsEspressoRearm;
  if (fabsf(drsExtractionWeight + rearm.cupWeight) > HDS_DRS_ESPRESSO_EMPTY_TOLERANCE_G) {
    rearm.settling = false;
    return;
  }
  if (!rearm.settling || now - rearm.lastSampleAt > HDS_DRS_FLOW_GAP_MS) {
    rearm.settling = true;
    rearm.settledSince = now;
  }
  rearm.lastSampleAt = now;
  if (now - rearm.settledSince < (unsigned long)scaleStableInterval) return;
  const auto info = scale.getDebugInfo();
  if (info.signalTimeout || now - info.lastConversionTimestamp > HDS_DRS_FLOW_GAP_MS ||
      info.validSamples == 0 || info.validSamples < info.samplesInUse) return;
  rearm.settling = false;
  scale.tareNoDelay();
}

inline bool hdsDrsSample(float driftCorrectedWeight, bool brewButtonActive) {
  drsShotTiming.sampleValid = drsShotTiming.fallingSample = false;
  if (drsEspressoPrimeTarePending || b_weight_quick_zero || b_bootTare) {
    drsExtractionWeight = 0.0f;
    drsRecipeWater = drsRecipeLift = {};
    drsEspressoRearm.settling = false;
    hdsDrsResetFlow();
    return false;
  }
  if (b_adc_recovery_active || !isfinite(driftCorrectedWeight) || brewButtonActive) {
    drsRecipeWater = drsRecipeLift = {};
    drsEspressoRearm.settling = false;
    hdsDrsResetFlow();
    return false;
  }
  drsExtractionWeight = fabsf(driftCorrectedWeight) < 0.1f ? 0.0f : driftCorrectedWeight;
  const unsigned long now = millis();
  if (fabsf(drsExtractionWeight) > OVER_WEIGHT) {
    drsRecipeWater = drsRecipeLift = {};
    drsEspressoRearm.settling = false;
    hdsDrsResetFlow();
    return false;
  }
  if (drsEspressoRearm.waiting) {
    hdsDrsCheckEspressoRearm(now);
    return false;
  }
  if (drsBrewMode && drsRecipeStart == DrsRecipeStart::AwaitingWater) {
    if (!drsGuideConfirmSignal(drsRecipeWater, now, drsExtractionWeight >= HDS_DRS_MIN_BREW_GAIN_G,
                               HDS_DRS_FLOW_GAP_MS)) return false;
    hdsDrsStartClock(now);
  }
  if (!drsBrewMode) hdsDrsUpdatePour(now);
  if (stopWatch.isRunning() || drsEspressoAwaitingDrop) {
    const float fall = drsBrewCapture.lastWeight - drsExtractionWeight;
    const bool lifted = fall >= HDS_DRS_ESPRESSO_LIFT_FALL_G ||
      (fall > HDS_DRS_BREW_FALL_TOLERANCE_G && drsExtractionWeight <= HDS_DRS_ESPRESSO_LIFT_NEGATIVE_G);
    if (lifted || !hdsDrsBrewWeightSettled(fall, now)) {
      if (lifted && drsBrewMode && !drsUi.confirming) hdsDrsTimerStop();
      else if (lifted) hdsDrsResetFlow();
      drsShotTiming.fallingSample = !drsBrewMode && stopWatch.isRunning();
      if (drsShotTiming.fallingSample) drsShotTiming.sampleMs = now;
      return false;
    }
    hdsDrsUpdateFlow(now);
    if (drsEspressoAwaitingDrop &&
        drsExtractionWeight - drsBrewCapture.startWeight >= HDS_DRS_MIN_BREW_GAIN_G) {
      hdsDrsTimerStart(now);
    }
    if (stopWatch.isRunning()) {
      hdsDrsRecordBrewSample(now);
      if (const auto *recipe = hdsDrsSelectedRecipe()) {
        drsGuideSample(drsGuideRun, *recipe, now, lroundf(drsExtractionWeight * 10));
      }
    }
    drsShotTiming.sampleMs = now;
    drsShotTiming.sampleValid = true;
  }
  return drsBrewMode && hdsDrsUpdateEspresso(now);
}

#endif

#endif
