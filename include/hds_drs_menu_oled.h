#pragma once

inline void drsRow(int index, const char *name, const char *value = "") {
  const int height = drsUi.confirming || drsRows() < 5 ? 16 : 13;
  const int y = index * height;
  const int baseline = y + (height == 16 ? 11 : 10);
  u8g2.setFont(u8g2_font_6x10_tr);
  u8g2.drawStr(6, baseline, name);
  if (*value) u8g2.drawStr(LCDWidth - 6 - u8g2.getStrWidth(value), baseline, value);
  if (index == (drsUi.confirming ? int(drsUi.discard) : drsUi.row)) {
    u8g2.setDrawColor(2);
    u8g2.drawBox(0, y, LCDWidth, height - 1);
    u8g2.setDrawColor(1);
  }
}

inline void drsDrawConfirmation() {
  drsRow(0, "Keep brewing");
  drsRow(1, "Discard brew");
  char text[20];
  const unsigned long seconds = stopWatch.elapsed();
  snprintf(text, sizeof(text), "%lug", (unsigned long)fmaxf(0, drsExtractionWeight));
  u8g2.setFont(FONT_S);
  u8g2.drawStr(6, 55, text);
  snprintf(text, sizeof(text), "%lu:%02lu", seconds / 60, seconds % 60);
  u8g2.drawStr(LCDWidth - 6 - u8g2.getStrWidth(text), 55, text);
}

inline void drsDrawPreview() {
  constexpr const char *brewers[] = {"V60", "V60", "V60 02", "Wave155", "Switch", "Chemex", "Custom"};
  constexpr const char *finish[] = {"3:00", "3:30", "3:30", "2:30-2:45", "2:45-3:15", "4:00", ""};
  const auto *recipe = hdsDrsGuideRecipeForChoice(drsPreviewChoice());
  if (!recipe) return;
  const auto index = drsUi.preview;
  char text[32];
  u8g2.setFont(u8g2_font_6x10_tr);
  snprintf(text, sizeof(text), "%u/%u %s", index + 1, drsPreviewCount(), brewers[index]);
  u8g2.drawStr(3, 10, text);
  u8g2.drawStr(LCDWidth - 3 - u8g2.getStrWidth("O+[] Back"), 10, "O+[] Back");
  u8g2.setFont(FONT_S);
  if (u8g2.getStrWidth(recipe->name) > LCDWidth - 6) u8g2.setFont(u8g2_font_6x10_tr);
  u8g2.drawStr(AC(recipe->name), 28, recipe->name);
  u8g2.setDrawColor(2);
  u8g2.drawBox(0, 14, LCDWidth, 18);
  u8g2.setDrawColor(1);
  const auto water = drsGuidePreviousTargetDg(*recipe, recipe->count);
  snprintf(text, sizeof(text), "%.*fg / %.*fg", recipe->doseDg % 10 != 0, recipe->doseDg / 10.0,
           water % 10 != 0, water / 10.0);
  u8g2.setFont(FONT_S);
  if (u8g2.getStrWidth(text) > LCDWidth - 6) u8g2.setFont(u8g2_font_6x10_tr);
  u8g2.drawStr(AC(text), 46, text);
  uint8_t pours = 0;
  for (uint8_t i = 0; i < recipe->count; ++i) if (recipe->steps[i].targetDg) ++pours;
  snprintf(text, sizeof(text), "%u pour%s", pours, pours == 1 ? "" : "s");
  u8g2.setFont(u8g2_font_6x10_tr);
  u8g2.drawStr(4, 61, text);
  u8g2.drawStr(LCDWidth - 4 - u8g2.getStrWidth(finish[index]), 61, finish[index]);
}

inline void drsDrawMenu() {
  if (!hdsDrsIsActive()) {
    drsRow(0, "Enable DRS");
    drsRow(1, "Back");
    return;
  }
  constexpr const char *startup[] = {"Last used", "Free pour", "Espresso", "Quick menu"};
  const auto number = [](int row, const char *name, float value, const char *format) {
    char text[16];
    snprintf(text, sizeof(text), format, value);
    drsRow(row, name, text);
  };
  switch (drsUi.panel) {
    case DrsPanel::Quick:
      drsRow(0, "Recipes");
      drsRow(1, "Pour over");
      drsRow(2, "Espresso");
      drsRow(3, "Settings");
      drsRow(4, drsMenuDirectEntry ? "Exit" : "Back");
      return;
    case DrsPanel::Recipes: return drsDrawPreview();
    case DrsPanel::Pour:
      drsRow(0, "Free brewing");
      number(1, "Dose", drsPourDose, "%.1fg");
      number(2, "Ratio", drsUi.pourRatio / 10.0f, "1:%.1f");
      break;
    case DrsPanel::Espresso:
      drsRow(0, "Use espresso");
      number(1, "Dose", drsEspressoDose, "%.1fg");
      number(2, "Ratio", drsEspressoTargetRatio / 10.0f, "1:%.1f");
      drsRow(3, "Target", drsEspressoTargetEnabled ? "On" : "Off");
      break;
    case DrsPanel::Settings:
      drsRow(0, "API", drsApiBle ? "BLE" : "WiFi");
      drsRow(1, "Startup", startup[drsUi.startup]);
      drsRow(2, "DRS", "On");
      break;
    case DrsPanel::Profiles:
      drsRow(0, "Ristretto", "1:1.5");
      drsRow(1, "Espresso", "1:2");
      drsRow(2, "Lungo", "1:3");
      number(3, "Custom", drsEspressoTargetRatio / 10.0f, "1:%.1f");
      break;
    case DrsPanel::Startup:
      for (int i = 0; i < 4; ++i) drsRow(i, startup[i], drsUi.startup == i ? "On" : "");
      break;
    case DrsPanel::Edit:
      number(0, "Save", drsUi.draft / 10.0f, drsUi.dose() ? "%.1fg" : "1:%.1f");
      number(1, "+", drsUi.step() / 10.0f, drsUi.dose() ? "%.1fg" : "%.1f");
      number(2, "-", drsUi.step() / 10.0f, drsUi.dose() ? "%.1fg" : "%.1f");
      drsRow(3, "Step", drsUi.largeStep ? "x10" : "x1");
      break;
  }
  drsRow(drsRows() - 1, "Back");
}
