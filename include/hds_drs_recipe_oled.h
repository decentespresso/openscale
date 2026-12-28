#ifndef HDS_DRS_RECIPE_OLED_H
#define HDS_DRS_RECIPE_OLED_H

#include <cmath>

#if HDS_ENABLE_ENERGY_MENU
uint32_t mixEnergyDisplaySignature(uint32_t signature, uint32_t value);
uint32_t mixEnergyDisplayText(uint32_t signature, const char *text);
#endif

struct DrsRecipeOledFrame {
  char cue[drsGuideCueSize];
  char weight[16];
  char timer[8];
  char detail[20];
  char compactDetail[20];
  char secondary[20];
  char step[8];
  char footer[18];
  uint16_t progressDg;
  uint16_t progressGoalDg;
  bool active;
};

constexpr int drsRecipeOledMargin = 4;
constexpr int drsStatusLeft = 96;
void drawTare();

static inline int drsOledContentWidth() {
  return LCDWidth - 2 * drsRecipeOledMargin;
}

static inline int drsRecipeCueViewport() {
  return drsStatusLeft - 2 * drsRecipeOledMargin;
}

static inline void formatDrsRecipeTimer(char (&timer)[8], unsigned long elapsed) {
  if (elapsed > 5999) elapsed = 5999;
  snprintf(timer, sizeof(timer), "%02lu:%02lu", elapsed / 60, elapsed % 60);
}

static inline void drsNextAction(DrsRecipeOledFrame &frame, const DrsGuideSnapshot &guide) {
  const auto *recipe = hdsDrsSelectedRecipe();
  if (!recipe || !guide.step) return;
  auto &text = frame.footer;
  if (guide.step >= recipe->count) {
    snprintf(text, sizeof(text), "> Let drain");
    return;
  }
  const auto &next = recipe->steps[guide.step];
  const auto target = next.targetDg;
  if (!strcmp(next.cue, "Close, then pour")) snprintf(text, sizeof(text), "> Close valve");
  else if (!strcmp(next.cue, "Open valve now")) snprintf(text, sizeof(text), "> Open valve");
  else if (target) snprintf(text, sizeof(text), "> Pour %.*fg", target % 10 != 0, target / 10.0);
  else if (*next.cue && strlen(next.cue) <= 12) snprintf(text, sizeof(text), "> %.12s", next.cue);
  else snprintf(text, sizeof(text), "> Wait %us", next.seconds);
}

static inline DrsRecipeOledFrame makeDrsRecipeOledFrame(unsigned long now, const char *cue) {
  DrsRecipeOledFrame frame{};
  const auto guide = hdsDrsGuideStatus(now);
  if (guide.phase == DrsGuideDisplayPhase::None) return frame;
  frame.active = true;
  const bool finished = guide.phase == DrsGuideDisplayPhase::Finished;
  const float weight = finished ? drsBrewResult.weight : b_extraction ? drsExtractionWeight : f_displayedValue;
  const unsigned total = guide.count + 2;
  unsigned step = guide.step ? guide.step + 1 : 1;
  unsigned goal = guide.targetDg;
  const unsigned remaining = (guide.remainingMs + 999) / 1000;
  const float precision = i_decimal_precision == 2 ? 100.0f : 10.0f;
  const float shownWeight = roundf(weight * precision) / precision;
  bool showProgress = false;
  const char *label = cue;

  switch (guide.phase) {
    case DrsGuideDisplayPhase::Setup:
    case DrsGuideDisplayPhase::Ready:
      goal = guide.doseDg;
      snprintf(frame.footer, sizeof(frame.footer), "%s", guide.name);
      showProgress = true;
      label = shownWeight > goal / 10.0f ? "CHECK DOSE" :
              shownWeight == goal / 10.0f ? "DOSE READY" : "ADD COFFEE";
      snprintf(frame.secondary, sizeof(frame.secondary), "[] Start");
      break;
    case DrsGuideDisplayPhase::Taring:
    case DrsGuideDisplayPhase::TareFailed:
      label = guide.phase == DrsGuideDisplayPhase::Taring ? "Taring..." : "Tare failed";
      snprintf(frame.secondary, sizeof(frame.secondary), "%s",
               guide.phase == DrsGuideDisplayPhase::Taring ? "[] Cancel" : "[] Retry");
      break;
    case DrsGuideDisplayPhase::AwaitingWater:
      showProgress = true;
      if (!label) label = "POUR TO START";
      snprintf(frame.secondary, sizeof(frame.secondary), "[] Cancel");
      break;
    case DrsGuideDisplayPhase::Pour: {
      showProgress = !guide.reached;
      if (guide.reached || !label) {
        label = frame.cue;
        const char *action = guide.reached ? "HOLD" : "POUR";
        if (remaining) snprintf(frame.cue, sizeof(frame.cue), "%s %us", action, remaining);
        else snprintf(frame.cue, sizeof(frame.cue), "%s", action);
      }
      const char *pace = guide.paceState == DrsGuidePaceState::Below ? " LOW" :
                         guide.paceState == DrsGuidePaceState::InRange ? " OK" :
                         guide.paceState == DrsGuidePaceState::Above ? " HIGH" : "";
      char flow[10];
      formatFloatSafe(flow, sizeof(flow), f_flow_rate, 1);
      snprintf(frame.secondary, sizeof(frame.secondary), "%sg/s%s", flow, pace);
      break;
    }
    case DrsGuideDisplayPhase::Wait:
      showProgress = true;
      if (label) snprintf(frame.secondary, sizeof(frame.secondary), "WAIT %us", remaining);
      else {
        snprintf(frame.cue, sizeof(frame.cue), "WAIT %us", remaining);
        label = frame.cue;
      }
      break;
    case DrsGuideDisplayPhase::Drawdown:
      step = total;
      label = "LET DRAIN";
      snprintf(frame.footer, sizeof(frame.footer), "[] Finish");
      break;
    case DrsGuideDisplayPhase::Finished:
      step = 0;
      label = drsStoppedEarly() ? "BREW STOPPED" : "BREW COMPLETE";
      snprintf(frame.footer, sizeof(frame.footer), "O+[] Menu");
      snprintf(frame.step, sizeof(frame.step), "%s", drsStoppedEarly() ? "[] Done" : "[] Dose");
      snprintf(frame.detail, sizeof(frame.detail), "Ratio 1:%.*f", i_decimal_precision, drsBrewResult.ratio);
      break;
    case DrsGuideDisplayPhase::None:
      break;
  }

  if (guide.phase == DrsGuideDisplayPhase::Pour || guide.phase == DrsGuideDisplayPhase::Wait) {
    drsNextAction(frame, guide);
  }
  if (label && label != frame.cue) snprintf(frame.cue, sizeof(frame.cue), "%s", label);
  char grams[12];
  formatFloatSafe(grams, sizeof(grams), shownWeight, i_decimal_precision);
  snprintf(frame.weight, sizeof(frame.weight), "%sg", grams);
  if (step) snprintf(frame.step, sizeof(frame.step), "%u/%u", step, total);
  if (goal) {
    if (guide.phase == DrsGuideDisplayPhase::Pour && cue && !guide.reached && remaining) {
      if (goal % 10) snprintf(frame.detail, sizeof(frame.detail), "%u.%ug %us", goal / 10, goal % 10, remaining);
      else snprintf(frame.detail, sizeof(frame.detail), "%ug %us", goal / 10, remaining);
    } else {
      snprintf(frame.detail, sizeof(frame.detail), "Goal %u.%ug", goal / 10, goal % 10);
      snprintf(frame.compactDetail, sizeof(frame.compactDetail), "%u.%ug", goal / 10, goal % 10);
    }
  }
  const auto startDg = guide.previousTargetDg;
  if (showProgress && goal > startDg && std::isfinite(shownWeight) && shownWeight < goal / 10.0f) {
    const auto weightDg = lroundf(fmaxf(0.0f, shownWeight) * 10);
    frame.progressDg = weightDg > startDg ? weightDg - startDg : 0;
    frame.progressGoalDg = goal - startDg;
  }
  if (finished || guide.phase == DrsGuideDisplayPhase::Pour || guide.phase == DrsGuideDisplayPhase::Wait ||
      guide.phase == DrsGuideDisplayPhase::Drawdown) {
    formatDrsRecipeTimer(frame.timer, finished ? drsBrewResult.seconds : stopWatch.elapsed());
  }
  return frame;
}

static inline void drawDrsReading(const char *weight, const char *timer) {
  const int width = drsOledContentWidth();
  u8g2.setFont(FONT_EXTRACTION);
  if (u8g2.getStrWidth(weight) + u8g2.getStrWidth(timer) + 4 > width) u8g2.setFont(FONT_S);
  if (u8g2.getStrWidth(weight) + u8g2.getStrWidth(timer) + 4 > width) u8g2.setFont(u8g2_font_6x10_tr);
  u8g2.drawStr(drsRecipeOledMargin, 32, weight);
  if (*timer) u8g2.drawStr(LCDWidth - drsRecipeOledMargin - u8g2.getStrWidth(timer), 32, timer);
}

static inline void drawDrsDetails(int baseline, const char *detail, const char *secondary, const char *compact) {
  const int left = drsRecipeOledMargin;
  u8g2.setFont(u8g2_font_6x10_tr);
  const int secondaryX = LCDWidth - left - u8g2.getStrWidth(secondary);
  if (*compact && left + u8g2.getStrWidth(detail) + 4 > secondaryX) detail = compact;
  if (*detail) u8g2.drawStr(left, baseline, detail);
  if (*secondary && left + u8g2.getStrWidth(detail) + 4 <= secondaryX) u8g2.drawStr(secondaryX, baseline, secondary);
}

static inline void drawDrsRecipeOled(const DrsRecipeOledFrame &frame) {
  const int left = drsRecipeOledMargin;
  const int right = LCDWidth - left;

  drawDrsReading(frame.weight, frame.timer);
  drawDrsDetails(45, frame.detail, frame.secondary, frame.compactDetail);

  if (frame.progressGoalDg) {
    const int trackWidth = drsOledContentWidth() - u8g2.getStrWidth("18/18") - 5;
    const int rounded = (uint32_t(frame.progressDg) * trackWidth + frame.progressGoalDg / 2) / frame.progressGoalDg;
    const int fill = rounded < trackWidth ? rounded : trackWidth - 1;
    const int y = *frame.footer ? 49 : 57;
    u8g2.drawBox(left, y, trackWidth, 1);
    if (fill) u8g2.drawBox(left, y - 1, fill, 3);
    u8g2.drawBox(left + trackWidth - 1, y - 1, 1, 3);
  }
  const int stepX = right - u8g2.getStrWidth(frame.step);
  if (*frame.footer) u8g2.drawStr(left, 61, frame.footer);
  if (*frame.step && left + u8g2.getStrWidth(frame.footer) + 2 <= stepX) u8g2.drawStr(stepX, 61, frame.step);
  drawTare();
}

#if HDS_ENABLE_ENERGY_MENU
static inline uint32_t recipeOledSignature(uint32_t signature, const DrsRecipeOledFrame &frame) {
  for (const char *text : {frame.cue, frame.weight, frame.timer, frame.detail, frame.secondary, frame.step, frame.footer}) {
    signature = mixEnergyDisplayText(signature, text);
  }
  return mixEnergyDisplaySignature(signature, (uint32_t(frame.progressGoalDg) << 16) | frame.progressDg);
}
#endif

#endif
