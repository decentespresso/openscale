#pragma once

inline bool drsStoreOption(const char *key, uint8_t value) {
  Preferences store;
  return store.begin(drsStorageNamespace, false) && store.putUChar(key, value) == sizeof(value);
}

inline uint64_t drsBrewIdentity(uint8_t choice) {
  const auto *recipe = hdsDrsGuideRecipeForChoice(choice);
  if (!recipe) return 0;
  return (uint64_t(hdsDrsPresetFingerprint(*recipe)) << 8) | choice;
}

inline void drsLoadStartup() {
  Preferences store;
  if (store.begin(drsStorageNamespace, true)) {
    const auto ratio = store.getUChar("pour_ratio", 160);
    if (ratio >= 100 && ratio <= 250) drsUi.pourRatio = ratio;
    const auto startup = store.getUChar("startup", 0);
    if (startup <= 3) drsUi.startup = startup;
    drsUi.completed = store.getULong64("completed", 0);
  }
  if (!hdsDrsIsActive()) return;
  const uint64_t mode = drsUi.startup ? drsUi.startup : drsUi.completed;
  const auto choice = uint8_t(mode);
  const bool recipe = mode > 255 && drsBrewIdentity(choice) == mode;
  drsBrewMode = mode == 2;
  drsUi.bootMenu = mode != 1 && mode != 2 && !recipe;
  if (recipe) {
    hdsDrsGuideChoose(choice);
    portENTER_CRITICAL(&drsGuideTransferMux);
    hdsDrsGuidePublishBrew();
    portEXIT_CRITICAL(&drsGuideTransferMux);
  }
}

inline bool drsStoppedEarly() {
  return hdsDrsSelectedRecipe() && drsGuideRun.phase != DrsGuidePhase::Done;
}

inline void drsRememberResult() {
  if (!b_extraction || !drsBrewResult.valid || drsUi.previousShot == drsShotTiming.id) return;
  drsUi.previousShot = drsShotTiming.id;
  if (drsStoppedEarly()) return;
  const uint64_t mode = drsBrewMode ? 2 : hdsDrsSelectedRecipe() ? drsBrewIdentity(drsGuideBrewChoice) : 1;
  if (!mode || mode == drsUi.completed) return;
  Preferences store;
  if (store.begin(drsStorageNamespace, false) && store.putULong64("completed", mode) == sizeof(mode)) {
    drsUi.completed = mode;
  }
}

inline uint8_t drsPreviewCount() {
  return drsGuidePresetCount + (drsGuideCustomRecipe.count ? 1 : 0);
}

inline uint8_t drsPreviewChoice() {
  return drsUi.preview < drsGuidePresetCount ? drsGuidePresetChoices[drsUi.preview] : drsGuideCustomChoice;
}

inline void drsOpenRecipes(bool shortcut) {
  drsUi.open(DrsPanel::Recipes);
  const auto choice = drsGuideBrewChoice ? drsGuideBrewChoice : drsUi.remembered;
  const auto index = drsGuidePresetIndex(choice);
  const bool custom = choice == drsGuideCustomChoice && drsGuideCustomRecipe.count;
  drsUi.preview = index < drsGuidePresetCount || custom ? index : 0;
  drsUi.shortcut = shortcut;
}

inline void drsOpenQuick(uint8_t row = 0) {
  b_menu = true;
  drsMenuDirectEntry = true;
  drsUi.bootMenu = false;
  drsUi.open(DrsPanel::Quick, row);
  currentMenu = drsMenu;
  currentMenuSize = getMenuSize(drsMenu);
  currentIndex = 0;
  currentSelection = currentMenu[0];
  invalidateMenuFrame();
  recordEnergyActivity();
}

inline void drsLeaveBrew() {
  const uint8_t origin = drsBrewMode ? 2 : hdsDrsSelectedRecipe() ? 0 : 1;
  if (hdsDrsSelectedRecipe()) drsUi.remembered = drsGuideBrewChoice;
  drsUi.confirming = false;
  hdsDrsExitExtraction();
  if (drsGuideBrewChoice && !hdsDrsGuideSelectBrew(0)) return;
  drsOpenQuick(origin);
}

inline void drsBack() {
  switch (drsUi.panel) {
    case DrsPanel::Quick:
      if (drsMenuDirectEntry) exitMenu();
      else {
        currentMenu = mainMenu;
        currentMenuSize = getMenuSize(mainMenu);
        currentIndex = 0;
        for (int i = 0; i < currentMenuSize; ++i) if (mainMenu[i] == &menuDrs) currentIndex = i;
        currentSelection = currentMenu[currentIndex];
      }
      break;
    case DrsPanel::Recipes:
      if (drsUi.shortcut) exitMenu();
      else drsUi.open(DrsPanel::Quick);
      break;
    case DrsPanel::Pour: drsUi.open(DrsPanel::Quick, 1); break;
    case DrsPanel::Espresso: drsUi.open(DrsPanel::Quick, 2); break;
    case DrsPanel::Settings: drsUi.open(DrsPanel::Quick, 3); break;
    case DrsPanel::Profiles: drsUi.open(DrsPanel::Espresso, 2); break;
    case DrsPanel::Startup: drsUi.open(DrsPanel::Settings, 1); break;
    case DrsPanel::Edit:
      if (drsUi.field == DrsField::EspressoRatio) drsUi.open(DrsPanel::Profiles, 3);
      else if (drsUi.field == DrsField::EspressoDose) drsUi.open(DrsPanel::Espresso, 1);
      else drsUi.open(DrsPanel::Pour, drsUi.dose() ? 1 : 2);
      break;
  }
  invalidateMenuFrame();
}

inline uint8_t drsRows() {
  if (!hdsDrsIsActive()) return 2;
  if (drsUi.panel == DrsPanel::Recipes) return drsPreviewCount();
  if (drsUi.panel == DrsPanel::Pour || drsUi.panel == DrsPanel::Settings) return 4;
  return 5;
}

inline void drsNavigate(int direction) {
  const auto count = drsRows();
  auto &index = drsUi.panel == DrsPanel::Recipes ? drsUi.preview : drsUi.row;
  index = (index + direction + count) % count;
  drsUi.untouched = false;
  invalidateMenuFrame();
}

inline bool drsSaveTarget(uint8_t ratio, bool enabled) {
  if (!hdsDrsStoreEspressoTarget(ratio, enabled)) return false;
  drsEspressoTargetRatio = ratio;
  drsEspressoTargetEnabled = enabled;
  return true;
}

inline bool drsSaveDraft() {
  if (drsUi.dose()) {
    if (!hdsDrsSetModeDose(drsUi.field == DrsField::EspressoDose, drsUi.draft / 10.0f)) return false;
    hdsDrsGuideRefreshDoses();
    hdsDrsRefreshSnapshots();
  } else if (drsUi.field == DrsField::PourRatio) {
    if (!drsStoreOption("pour_ratio", drsUi.draft)) return false;
    drsUi.pourRatio = drsUi.draft;
  } else {
    if (!drsSaveTarget(drsUi.draft, true)) return false;
    drsUi.open(DrsPanel::Espresso, 2);
    return true;
  }
  drsBack();
  return true;
}

inline bool drsUseMode(bool espresso, uint8_t choice = 0) {
  if (!espresso && !hdsDrsGuideSelectBrew(choice)) return false;
  if (!hdsDrsSetMode(espresso, false)) return false;
  if (choice) drsUi.remembered = choice;
  exitMenu();
  return true;
}

inline bool drsSelect() {
  const auto row = drsUi.row;
  drsUi.untouched = false;
  if (drsUi.panel != DrsPanel::Recipes && row == drsRows() - 1) {
    drsBack();
    return true;
  }
  if (!hdsDrsIsActive()) {
    toggleDrsEnabled();
    if (hdsDrsIsActive()) {
      hdsDrsTimerReset();
      drsUi.open(DrsPanel::Quick);
    }
    return true;
  }
  constexpr uint8_t ratios[] = {15, 20, 30};
  switch (drsUi.panel) {
    case DrsPanel::Quick:
      if (!row) drsOpenRecipes(false);
      else drsUi.open(row == 1 ? DrsPanel::Pour : row == 2 ? DrsPanel::Espresso : DrsPanel::Settings);
      break;
    case DrsPanel::Recipes: return drsUseMode(false, drsPreviewChoice());
    case DrsPanel::Pour:
      if (!row) return drsUseMode(false);
      if (row == 1) drsUi.edit(DrsField::PourDose, lroundf(drsPourDose * 10));
      else drsUi.edit(DrsField::PourRatio, drsUi.pourRatio);
      break;
    case DrsPanel::Espresso:
      if (!row) return drsUseMode(true);
      if (row == 1) drsUi.edit(DrsField::EspressoDose, lroundf(drsEspressoDose * 10));
      else if (row == 2) {
        uint8_t preset = 0;
        while (preset < 3 && ratios[preset] != drsEspressoTargetRatio) ++preset;
        drsUi.open(DrsPanel::Profiles, preset);
      } else return drsSaveTarget(drsEspressoTargetRatio, !drsEspressoTargetEnabled);
      break;
    case DrsPanel::Profiles:
      if (row == 3) drsUi.edit(DrsField::EspressoRatio, drsEspressoTargetRatio);
      else if (drsSaveTarget(ratios[row], true)) drsBack();
      else return false;
      break;
    case DrsPanel::Settings:
      if (!row) toggleDrsApi();
      else if (row == 1) drsUi.open(DrsPanel::Startup, drsUi.startup);
      else {
        toggleDrsEnabled();
        if (!hdsDrsIsActive()) exitMenu();
      }
      break;
    case DrsPanel::Startup:
      if (!drsStoreOption("startup", row)) return false;
      drsUi.startup = row;
      drsBack();
      break;
    case DrsPanel::Edit:
      if (!row) return drsSaveDraft();
      drsUi.adjust();
      break;
  }
  return true;
}

inline void drsSquareAction(bool hold) {
  if (stopWatch.isRunning()) {
    if (!hold) hdsDrsTimerStop();
    else {
      drsUi.confirming = true;
      drsUi.discard = false;
    }
  } else if (b_extraction && drsBrewResult.valid && hdsDrsSelectedRecipe() && !drsStoppedEarly()) {
    hdsDrsExitExtraction();
  } else if (hdsDrsBrewStartBusy() || (b_extraction && drsBrewResult.valid)) {
    drsLeaveBrew();
  } else if (hold) {
    hdsDrsExitExtraction();
    drsOpenQuick();
    drsOpenRecipes(true);
  } else {
    hdsDrsRequestBrewStart();
    drsUi.localPour = !drsBrewMode && !drsGuideBrewChoice && hdsDrsBrewStartBusy();
  }
}

inline void drsChordAction() {
  if (b_menu) drsBack();
  else if (drsUi.confirming) drsUi.confirming = false;
  else if (stopWatch.isRunning()) drsSquareAction(true);
  else if (b_extraction || hdsDrsSelectedRecipe()) drsLeaveBrew();
  else drsOpenQuick();
}
