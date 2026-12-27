#ifndef HDS_DRS_GUIDE_TRANSFER_H
#define HDS_DRS_GUIDE_TRANSFER_H

#include "config.h"

#if HDS_ENABLE_HDS_DRS
#include <esp_random.h>
#include <string.h>
#include "hds_drs.h"
#include "hds_drs_storage.h"
#include "parameter.h"
#include "wifi_setup.h"

constexpr const char *drsGuideCustomRecipeKey = "recipe_v2";
constexpr const char *drsGuideLegacyRecipeKey = "recipe_v1";
constexpr DrsGuideRecipe drsGuidePresets[drsGuidePresetCount] = {
  {"Hoffmann 1-Cup", 150, 9, DrsGuideTiming::Time,
   {{500, 10, 10, "Bloom"}, {0, 35, 0, "Swirl gently"}, {1000, 15, 15, ""}, {0, 10, 0, ""}, {1500, 10, 10, ""},
    {0, 10, 0, ""}, {2000, 10, 10, ""}, {0, 10, 0, ""}, {2500, 10, 10, ""}}},
  {"Kasuya 4:6", 200, 5, DrsGuideTiming::Time,
   {{500, 45, 0, ""}, {1200, 45, 0, ""}, {1800, 40, 0, ""}, {2400, 30, 0, ""}, {3000, 50, 0, ""}}},
  {"Howell V60", 260, 11, DrsGuideTiming::Time,
   {{650, 15, 15, "Pour in circles"}, {0, 15, 0, ""}, {1300, 15, 15, ""}, {0, 15, 0, ""}, {1950, 15, 15, ""},
    {0, 15, 0, ""}, {2600, 15, 15, ""}, {0, 15, 0, ""}, {3250, 15, 15, ""}, {0, 15, 0, ""}, {3900, 15, 15, ""}}},
  {"Kurasu Wave", 150, 5, DrsGuideTiming::Time,
   {{300, 10, 10, "Wet evenly"}, {0, 25, 0, "Let bloom"}, {1500, 30, 30, "Slow circles"},
    {0, 40, 0, "Let bed fall"}, {2500, 20, 20, "Final 100 g"}}},
  {"Switch Hybrid", 200, 5, DrsGuideTiming::Time,
   {{1600, 25, 25, "Open: pour half"}, {0, 20, 0, "Leave open"}, {3200, 25, 25, "Close, then pour"},
    {0, 50, 0, "Steep closed"}, {0, 5, 0, "Open valve now"}}},
  {"Chemex 3-Cup", 260, 7, DrsGuideTiming::Time,
   {{1000, 15, 15, "Wet the whole bed"}, {0, 45, 0, ""}, {2000, 15, 15, "Circle out"}, {0, 45, 0, ""},
    {3000, 15, 15, "Circle out"}, {0, 45, 0, ""}, {3900, 15, 15, "Finish at 390 g"}}},
};

struct DrsGuideLegacyRecipe {
  char name[drsGuideNameSize];
  uint16_t doseDg;
  uint8_t count;
  uint8_t timed;
  struct {
    uint16_t targetDg;
    uint16_t seconds;
  } steps[drsGuideMaxSteps];
};

static_assert(sizeof(DrsGuideLegacyRecipe) == 86, "DRS recipe v1 storage layout changed");
static_assert(sizeof(DrsGuideRecipe) == 918, "DRS recipe v2 storage layout changed");

inline const DrsGuideRecipe *hdsDrsGuideRecipeForChoice(uint8_t choice) {
  const auto index = drsGuidePresetIndex(choice);
  if (index < drsGuidePresetCount) return &drsGuidePresets[index];
  if (choice == drsGuideCustomChoice && drsGuideCustomRecipe.count) return &drsGuideCustomRecipe;
  return nullptr;
}

inline uint32_t hdsDrsPresetFingerprint(const DrsGuideRecipe &recipe) {
  uint32_t value = 2166136261u;
  const auto mix = [&](uint16_t word) { value = (value ^ word) * 16777619u; };
  const auto text = [&](const char *s) {
    while (*s) mix(uint8_t(*s++));
    mix(0);
  };
  text(recipe.name);
  mix(recipe.doseDg);
  mix(recipe.count);
  for (uint8_t i = 0; i < recipe.count; ++i) {
    const auto &step = recipe.steps[i];
    mix(step.targetDg);
    mix(step.seconds);
    mix(step.paceSeconds);
    text(step.cue);
  }
  return value;
}

inline bool hdsDrsGuideCanConfigure() {
  return hdsDrsIsActive() && !b_calibration && !b_softSleep && !b_ota;
}

inline bool hdsDrsGuideCanChoose() {
  return hdsDrsGuideCanConfigure() && !b_extraction;
}

inline bool hdsDrsGuideCanTransfer(bool ble = false) {
  return hdsDrsGuideCanConfigure() && ble == drsApiBle && (ble || b_wifiEnabled) && !wifiSetupBusy() && !b_menu &&
      !chargingUiActive() && !b_bootTare && !b_bootFreshTarePending &&
      !b_adc_recovery_active && !b_tareByButton && !drsWebTarePending && !b_weight_quick_zero &&
      !hasRemoteTareRequest() && !drsEspressoPrimeTarePending && !stopWatch.isRunning() && !hdsDrsBrewStartBusy();
}

inline void hdsDrsGuideChoose(uint8_t choice) {
  drsRecipeStart = DrsRecipeStart::Idle;
  drsGuideBrewChoice = choice;
  drsGuideActiveRecipe = hdsDrsGuideRecipeForChoice(choice);
  if (choice != drsGuideGhostChoice) drsGuideGhost = {};
}

inline void hdsDrsGuideCopyName(volatile char (&target)[drsGuideNameSize],
                                const volatile char (&source)[drsGuideNameSize]) {
  for (uint8_t i = 0; i < drsGuideNameSize; ++i) target[i] = source[i];
}

inline void hdsDrsGuidePublishDosesLocked() {
  drsGuideTransferShared.pourDoseDg = static_cast<uint16_t>(drsPourDose * 10 + 0.5f);
  drsGuideTransferShared.espressoDoseDg = static_cast<uint16_t>(drsEspressoDose * 10 + 0.5f);
}

inline void hdsDrsGuideRefreshDoses() {
  portENTER_CRITICAL(&drsGuideTransferMux);
  hdsDrsGuidePublishDosesLocked();
  portEXIT_CRITICAL(&drsGuideTransferMux);
}

inline void hdsDrsGuidePublishBrew() {
  if (++drsGuideRevision == 0) ++drsGuideRevision;
  const bool ghost = drsGuideBrewChoice == drsGuideGhostChoice;
  const auto *recipe = drsGuideActiveRecipe;
  drsGuideTransferShared.mode = recipe ? DrsGuideMode::Recipe : ghost ? DrsGuideMode::Ghost : DrsGuideMode::Free;
  drsGuideTransferShared.name[0] = '\0';
  drsGuideTransferShared.planCount = recipe ? recipe->count : 0;
  drsGuideTransferShared.planDoseDg = recipe ? recipe->doseDg : 0;
  if (recipe) {
    hdsDrsGuideCopyName(drsGuideTransferShared.name, recipe->name);
    for (uint8_t i = 0; i < recipe->count; ++i) {
      const auto &step = recipe->steps[i];
      auto &target = drsGuideTransferShared.planSteps[i];
      target.targetDg = step.targetDg;
      target.seconds = step.seconds;
      target.paceSeconds = step.paceSeconds;
    }
  } else if (ghost) hdsDrsGuideCopyName(drsGuideTransferShared.name, drsGuideGhost.name);
  hdsDrsGuideCopyName(drsGuideTransferShared.customName, drsGuideCustomRecipe.name);
}

inline bool hdsDrsGuideSelectBrew(uint8_t choice) {
  if (!hdsDrsGuideCanChoose() || (choice && !hdsDrsGuideRecipeForChoice(choice))) return false;
  portENTER_CRITICAL(&drsGuideTransferMux);
  const bool canChoose = drsGuideTransferShared.phase != DrsGuideTransferPhase::Pending &&
    drsGuideTransferShared.doseUpdatePhase != DrsGuideTransferPhase::Pending;
  if (canChoose) drsGuideTransferShared.ready = false;
  portEXIT_CRITICAL(&drsGuideTransferMux);
  if (!canChoose) return false;

  hdsDrsGuideChoose(choice);
  const bool ready = hdsDrsGuideCanTransfer();
  portENTER_CRITICAL(&drsGuideTransferMux);
  hdsDrsGuidePublishBrew();
  drsGuideTransferShared.id = 0;
  drsGuideTransferShared.phase = DrsGuideTransferPhase::Idle;
  drsGuideTransferShared.ready = drsGuideTransferShared.bootId && ready;
  portEXIT_CRITICAL(&drsGuideTransferMux);
  hdsDrsRefreshSnapshots();
  return true;
}

inline bool hdsDrsGuideReadRecipe(DrsGuideRecipe &recipe) {
  Preferences preferences;
  if (!preferences.begin(drsStorageNamespace, true)) return false;
  if (preferences.isKey(drsGuideCustomRecipeKey)) {
    return preferences.getBytes(drsGuideCustomRecipeKey, &recipe, sizeof(recipe)) == sizeof(recipe) && drsGuideRecipeValid(recipe);
  }
  if (!preferences.isKey(drsGuideLegacyRecipeKey)) return false;
  DrsGuideLegacyRecipe legacy{};
  if (preferences.getBytes(drsGuideLegacyRecipeKey, &legacy, sizeof(legacy)) != sizeof(legacy) ||
      legacy.timed > 1 || legacy.count > drsGuideMaxSteps) return false;
  memcpy(recipe.name, legacy.name, sizeof(recipe.name));
  recipe.doseDg = legacy.doseDg;
  recipe.count = legacy.count;
  recipe.timing = legacy.timed ? DrsGuideTiming::Time : DrsGuideTiming::Weight;
  for (uint8_t i = 0; i < legacy.count; ++i) {
    const auto &step = legacy.steps[i];
    recipe.steps[i] = {step.targetDg, step.seconds, step.targetDg ? step.seconds : uint16_t(0), ""};
  }
  return drsGuideRecipeValid(recipe);
}

inline void hdsDrsGuideInit() {
  hdsDrsGuideChoose(0);
  if (!hdsDrsGuideReadRecipe(drsGuideCustomRecipe)) drsGuideCustomRecipe = {};
  const uint32_t bootId = esp_random();
  portENTER_CRITICAL(&drsGuideTransferMux);
  drsGuideTransferShared.bootId = bootId ? bootId : 1;
  drsGuideTransferShared.id = 0;
  drsGuideTransferShared.phase = DrsGuideTransferPhase::Idle;
  drsGuideTransferShared.ready = false;
  drsGuideTransferShared.doseUpdateId = 0;
  drsGuideTransferShared.doseUpdatePhase = DrsGuideTransferPhase::Idle;
  hdsDrsGuidePublishDosesLocked();
  hdsDrsGuidePublishBrew();
  portEXIT_CRITICAL(&drsGuideTransferMux);
}

inline DrsGuideTransferStatus hdsDrsGuideTransferStatus(bool includeRecipePlan = false) {
  DrsGuideTransferStatus status{};
  portENTER_CRITICAL(&drsGuideTransferMux);
  status.mode = drsGuideTransferShared.mode;
  status.phase = drsGuideTransferShared.phase;
  status.ready = drsGuideTransferShared.ready;
  status.bootId = drsGuideTransferShared.bootId;
  status.id = drsGuideTransferShared.id;
  status.doseUpdateId = drsGuideTransferShared.doseUpdateId;
  status.doseUpdatePhase = drsGuideTransferShared.doseUpdatePhase;
  status.pourDoseDg = drsGuideTransferShared.pourDoseDg;
  status.espressoDoseDg = drsGuideTransferShared.espressoDoseDg;
  hdsDrsGuideCopyName(status.name, drsGuideTransferShared.name);
  hdsDrsGuideCopyName(status.customName, drsGuideTransferShared.customName);
  if (includeRecipePlan) {
    status.planDoseDg = drsGuideTransferShared.planDoseDg;
    status.planCount = drsGuideTransferShared.planCount;
    for (uint8_t i = 0; i < status.planCount; ++i) {
      const auto &step = drsGuideTransferShared.planSteps[i];
      status.planSteps[i] = {step.targetDg, step.seconds, step.paceSeconds};
    }
  }
  portEXIT_CRITICAL(&drsGuideTransferMux);
  return status;
}

inline bool hdsDrsGuideQueueTransfer(DrsGuideTransferPayload *payload, uint32_t &id) {
  const uint32_t randomId = esp_random();
  portENTER_CRITICAL(&drsGuideTransferMux);
  const bool accepted = !drsApiBle && payload && drsGuideTransferShared.ready && !drsGuidePendingPayload;
  if (accepted) {
    const bool dose = std::holds_alternative<DrsGuideDefaultDose>(*payload);
    auto &activeId = dose ? drsGuideTransferShared.doseUpdateId : drsGuideTransferShared.id;
    auto &phase = dose ? drsGuideTransferShared.doseUpdatePhase : drsGuideTransferShared.phase;
    id = randomId ? randomId : 1;
    if (id == activeId) id = id == UINT32_MAX ? 1 : id + 1;
    drsGuidePendingPayload = payload;
    activeId = id;
    phase = DrsGuideTransferPhase::Pending;
    drsGuideTransferShared.ready = false;
  }
  portEXIT_CRITICAL(&drsGuideTransferMux);
  return accepted;
}

inline bool hdsDrsGuideRecipeMatches(const DrsGuideRecipe &left, const DrsGuideRecipe &right) {
  if (left.doseDg != right.doseDg || left.timing != right.timing || left.count != right.count ||
      strncmp(left.name, right.name, drsGuideNameSize) != 0) return false;
  for (uint8_t i = 0; i < left.count; ++i) {
    const auto &a = left.steps[i];
    const auto &b = right.steps[i];
    if (a.targetDg != b.targetDg || a.seconds != b.seconds || a.paceSeconds != b.paceSeconds ||
        strncmp(a.cue, b.cue, drsGuideCueSize) != 0) return false;
  }
  return true;
}

inline bool hdsDrsGuideApplyTransfer(const DrsGuideTransferPayload &payload) {
  if (const auto *recipe = std::get_if<DrsGuideRecipe>(&payload)) {
    for (uint8_t i = 0; i < drsGuidePresetCount; ++i) {
      if (hdsDrsGuideRecipeMatches(*recipe, drsGuidePresets[i])) {
        hdsDrsGuideChoose(drsGuidePresetChoices[i]);
        return true;
      }
    }
    if (!hdsDrsGuideRecipeMatches(*recipe, drsGuideCustomRecipe)) {
      Preferences preferences;
      if (!preferences.begin(drsStorageNamespace, false) ||
          preferences.putBytes(drsGuideCustomRecipeKey, recipe, sizeof(*recipe)) != sizeof(*recipe)) {
        return false;
      }
      drsGuideCustomRecipe = *recipe;
    }
    hdsDrsGuideChoose(drsGuideCustomChoice);
    return true;
  }
  if (std::holds_alternative<DrsGuideCustom>(payload)) {
    if (!drsGuideCustomRecipe.count) return false;
    hdsDrsGuideChoose(drsGuideCustomChoice);
    return true;
  }
  if (const auto *ghost = std::get_if<DrsGuideGhost>(&payload)) {
    drsGuideGhost = *ghost;
    hdsDrsGuideChoose(drsGuideGhostChoice);
    return true;
  }
  if (std::holds_alternative<DrsGuideFree>(payload)) {
    hdsDrsGuideChoose(0);
    return true;
  }
  if (const auto *dose = std::get_if<DrsGuideDefaultDose>(&payload)) {
    return dose->method == drsBrewMode && (drsBrewMode || !drsGuideBrewChoice) &&
      hdsDrsSetModeDose(dose->method, dose->doseDg / 10.0f);
  }
  return false;
}

inline void hdsDrsGuideServiceTransfer() {
  const bool available = hdsDrsGuideCanTransfer();
  portENTER_CRITICAL(&drsGuideTransferMux);
  auto *payload = drsGuidePendingPayload;
  drsGuidePendingPayload = nullptr;
  drsGuideTransferShared.ready = available && drsGuideTransferShared.bootId && !payload;
  portEXIT_CRITICAL(&drsGuideTransferMux);
  if (!payload) return;

  const bool dose = std::holds_alternative<DrsGuideDefaultDose>(*payload);
  bool applied = false;
  if (available && wifiReserveExternalOperation()) {
    applied = hdsDrsGuideApplyTransfer(*payload);
    if (applied && !dose && b_extraction) hdsDrsExitExtraction(true);
    wifiReleaseExternalOperation();
  }

  const bool ready = hdsDrsGuideCanTransfer();
  portENTER_CRITICAL(&drsGuideTransferMux);
  if (applied && dose) hdsDrsGuidePublishDosesLocked();
  if (applied && !dose) hdsDrsGuidePublishBrew();
  auto &phase = dose ? drsGuideTransferShared.doseUpdatePhase : drsGuideTransferShared.phase;
  phase = applied ? DrsGuideTransferPhase::Applied : DrsGuideTransferPhase::Rejected;
  drsGuideTransferShared.ready = ready;
  portEXIT_CRITICAL(&drsGuideTransferMux);
  if (applied) hdsDrsRefreshSnapshots();
  delete payload;
}

#endif
#endif
