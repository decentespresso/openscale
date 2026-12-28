#ifndef HDS_DRS_BREW_START_H
#define HDS_DRS_BREW_START_H

#if HDS_FEATURE_WEBSOCKET
class AsyncWebSocketClient;
void sendWebsocketStatus(AsyncWebSocketClient *client, const char *status);
#endif

inline void hdsDrsFailRecipeStart() {
  hdsDrsClearProfile();
  drsRecipeStart = DrsRecipeStart::Failed;
  b_ready_to_brew = false;
  hdsDrsRefreshSnapshots();
#if HDS_FEATURE_WEBSOCKET
  sendWebsocketStatus(nullptr, "ok");
#endif
}

inline void hdsDrsRequestStart(bool legacyRecipe, DrsWire::EspressoProfile profile = {}) {
  if ((profile.doseDg || profile.ratio) && (!drsBrewMode || !profile.valid())) return;
  if (!hdsDrsIsActive() || stopWatch.isRunning() || hdsDrsBrewStartBusy() || b_menu ||
      b_calibration || b_ota || b_softSleep || chargingUiActive()) return;
  if (!b_extraction) hdsDrsEnterExtraction(legacyRecipe);
  if (!legacyRecipe) {
    hdsDrsTimerReset();
    drsEspressoPrimeTarePending = false;
    drsEspressoRearm = {};
    if (const auto *recipe = hdsDrsSelectedRecipe()) {
      f_weight_dose = recipe->doseDg / 10.0f;
    } else if (drsBrewMode || !hdsDrsDoseValid(f_weight_dose)) {
      drsUseDefaultDose = true;
      f_weight_dose = hdsDrsDefaultDose();
    }
  }
  if (!b_extraction || b_bootTare || b_adc_recovery_active || !isfinite(drsExtractionWeight) ||
      fabsf(drsExtractionWeight) > OVER_WEIGHT) {
    hdsDrsFailRecipeStart();
  } else if (legacyRecipe && hdsDrsRecipeTareReady() && !b_tareByButton && !b_weight_quick_zero) {
    hdsDrsArmRecipe();
  } else {
    drsBrewCapture.profile = profile;
    drsRecipeStartAt = millis();
    drsRecipeStart = DrsRecipeStart::Requested;
  }
  hdsDrsRefreshSnapshots();
}

inline void hdsDrsRequestBrewStart(DrsWire::EspressoProfile profile = {}) {
  hdsDrsRequestStart(false, profile);
}

inline void hdsDrsRequestRecipeStart() {
  if (hdsDrsSelectedRecipe()) hdsDrsRequestStart(true);
}

inline void hdsDrsTimerStart(uint32_t now = millis()) {
  if (hdsDrsRecipeArming()) return;
  if (hdsDrsSelectedRecipe()) hdsDrsRequestRecipeStart();
  else hdsDrsStartClock(now);
}

inline void hdsDrsCheckRecipeStart(unsigned long now) {
  if (!hdsDrsRecipeArming()) return;
  if (!hdsDrsIsActive() || !b_extraction || b_menu || b_calibration || b_ota ||
      b_softSleep || chargingUiActive()) {
    hdsDrsClearProfile();
    drsRecipeStart = hdsDrsRecipeStartPending() ? DrsRecipeStart::CancelledTare : DrsRecipeStart::Idle;
  } else if (b_bootTare || b_adc_recovery_active ||
             (hdsDrsRecipeStartPending() && now - drsRecipeStartAt >= HDS_DRS_RECIPE_TARE_TIMEOUT_MS)) {
    hdsDrsFailRecipeStart();
  }
}

inline void hdsDrsServiceRecipeStart() {
  hdsDrsCheckRecipeStart(millis());
  if (drsRecipeStart != DrsRecipeStart::Requested || b_tareByButton || b_weight_quick_zero) return;
  consumeScaleTareStatus();
  if (!tareScaleWhenAdcReady("DRS brew tare")) {
    hdsDrsFailRecipeStart();
    return;
  }
  drsRecipeStart = DrsRecipeStart::AwaitingTare;
  hdsDrsCheckRecipeStart(millis());
}

#endif
