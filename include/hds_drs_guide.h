#ifndef HDS_DRS_GUIDE_H
#define HDS_DRS_GUIDE_H

#include <stddef.h>
#include <stdint.h>
#include <string.h>

constexpr uint8_t drsGuideNameSize = 17;
constexpr uint8_t drsGuideCueSize = 49;
constexpr uint8_t drsGuideMaxSteps = 16;
constexpr uint16_t drsGuideMaxSeconds = 600;
constexpr uint16_t drsGuideMaxGhostPoints = drsGuideMaxSeconds + 1;
constexpr uint16_t drsGuideMaxDoseDg = 3000;
constexpr int16_t drsGuideMaxTargetDg = 15000;
constexpr int16_t drsGuideMinGhostWeightDg = -50;
constexpr int16_t drsGuideMaxGhostWeightDg = 30000;

struct DrsGuideStep {
  uint16_t targetDg;
  uint16_t seconds;
  uint16_t paceSeconds;
  char cue[drsGuideCueSize];
};

enum class DrsGuideTiming : uint8_t { Weight, Time, Mixed };

struct DrsGuideRecipe {
  char name[drsGuideNameSize];
  uint16_t doseDg;
  uint8_t count;
  DrsGuideTiming timing;
  DrsGuideStep steps[drsGuideMaxSteps];
};

struct DrsGuideGhost {
  char name[drsGuideNameSize];
  uint16_t startSeconds;
  uint16_t count;
  int16_t weightsDg[drsGuideMaxGhostPoints];
};

enum class DrsGuidePhase : uint8_t { Idle, Pour, Hold, Done };

struct DrsGuideSignal {
  uint32_t at;
  bool pending;
};

inline bool drsGuideConfirmSignal(DrsGuideSignal &signal, uint32_t now, bool qualifies, uint32_t maxGap) {
  if (!qualifies) {
    signal.pending = false;
    return false;
  }
  if (signal.pending && now - signal.at <= maxGap) return now != signal.at;
  signal = {now, true};
  return false;
}

struct DrsGuideRun {
  DrsGuidePhase phase;
  uint8_t step;
  bool reached;
  bool overshot;
  bool missedAny;
  bool overshotAny;
  bool sampleAtUpdate;
  uint32_t startedAt;
  uint32_t stepAt;
  uint32_t updatedAt;
};

template <size_t Size>
inline bool drsGuideTextValid(const char (&text)[Size]) {
  if (text[0] == ' ') return false;
  for (size_t i = 0; i < Size; ++i) {
    if (!text[i]) return i == 0 || text[i - 1] != ' ';
    if (text[i] < ' ' || text[i] > '~') return false;
  }
  return false;
}

inline bool drsGuideRecipeValid(const DrsGuideRecipe &recipe) {
  if (!recipe.name[0] || !drsGuideTextValid(recipe.name) || !recipe.doseDg || recipe.doseDg > drsGuideMaxDoseDg ||
      !recipe.count || recipe.count > drsGuideMaxSteps || !recipe.steps[0].targetDg) {
    return false;
  }
  uint16_t lastTarget = 0;
  uint16_t total = 0;
  bool timedPour = false;
  bool weightPour = false;
  for (uint8_t i = 0; i < recipe.count; ++i) {
    const auto &step = recipe.steps[i];
    if (!drsGuideTextValid(step.cue) || step.seconds > drsGuideMaxSeconds || step.paceSeconds > drsGuideMaxSeconds) return false;
    if (step.targetDg) {
      if (step.targetDg <= lastTarget || step.targetDg > drsGuideMaxTargetDg ||
          (step.seconds && step.paceSeconds > step.seconds)) return false;
      lastTarget = step.targetDg;
      if (step.seconds) timedPour = true;
      else weightPour = true;
    } else if (!step.seconds || step.paceSeconds) {
      return false;
    }
    total += step.seconds;
    if (total > drsGuideMaxSeconds) return false;
  }
  return recipe.timing == (timedPour ? (weightPour ? DrsGuideTiming::Mixed : DrsGuideTiming::Time) : DrsGuideTiming::Weight);
}

inline bool drsGuideGhostRangeValid(const DrsGuideGhost &ghost) {
  return ghost.count >= 2 && ghost.count <= drsGuideMaxGhostPoints &&
         ghost.startSeconds + ghost.count - 1 <= drsGuideMaxSeconds;
}

inline bool drsGuideGhostValid(const DrsGuideGhost &ghost) {
  if (!ghost.name[0] || !drsGuideTextValid(ghost.name) || !drsGuideGhostRangeValid(ghost)) return false;
  for (uint16_t i = 0; i < ghost.count; ++i) {
    if (ghost.weightsDg[i] < drsGuideMinGhostWeightDg || ghost.weightsDg[i] > drsGuideMaxGhostWeightDg) return false;
  }
  return true;
}

inline bool drsGuideGhostWeight(const DrsGuideGhost &ghost, uint32_t elapsedMs, int32_t &weightDg) {
  if (!drsGuideGhostRangeValid(ghost)) return false;
  const uint32_t startMs = 1000UL * ghost.startSeconds;
  const uint32_t endMs = startMs + 1000UL * (ghost.count - 1);
  if (elapsedMs < startMs || elapsedMs > endMs) return false;
  const uint32_t offset = elapsedMs - startMs;
  const uint16_t index = offset / 1000;
  const int32_t fraction = offset % 1000;
  if (!fraction) {
    weightDg = ghost.weightsDg[index];
    return true;
  }
  const int32_t weighted = ghost.weightsDg[index] * (1000 - fraction) + ghost.weightsDg[index + 1] * fraction;
  weightDg = (weighted + (weighted < 0 ? -500 : 500)) / 1000;
  return true;
}

inline bool drsGuideRunning(const DrsGuideRun &run) {
  return run.phase == DrsGuidePhase::Pour || run.phase == DrsGuidePhase::Hold;
}

inline void drsGuideReset(DrsGuideRun &run) {
  run = {};
}

inline bool drsGuideBegin(DrsGuideRun &run, const DrsGuideRecipe &recipe, uint32_t now) {
  drsGuideReset(run);
  if (!drsGuideRecipeValid(recipe)) return false;
  run.phase = DrsGuidePhase::Pour;
  run.startedAt = run.stepAt = run.updatedAt = now;
  return true;
}

inline uint32_t drsGuideRemainingMs(const DrsGuideRun &run, const DrsGuideRecipe &recipe, uint32_t now) {
  if (!drsGuideRunning(run)) return 0;
  const uint32_t duration = 1000UL * recipe.steps[run.step].seconds;
  const uint32_t elapsed = now - run.stepAt;
  if (elapsed >= 0x80000000UL) return duration;
  return elapsed >= duration ? 0 : duration - elapsed;
}

inline uint16_t drsGuidePreviousTargetDg(const DrsGuideRecipe &recipe, uint8_t step) {
  for (uint8_t i = step; i > 0; --i) {
    if (const auto target = recipe.steps[i - 1].targetDg) return target;
  }
  return 0;
}

inline uint16_t drsGuideValveDelay(const DrsGuideStep &pour) {
  return pour.seconds && pour.paceSeconds > 2 && !strcmp(pour.cue, "Close, then pour") ? 2 : 0;
}

inline uint16_t drsGuidePaceRateDg(const DrsGuideRecipe &recipe, uint8_t step) {
  const auto &pour = recipe.steps[step];
  const uint16_t previous = drsGuidePreviousTargetDg(recipe, step);
  const auto duration = pour.paceSeconds - drsGuideValveDelay(pour);
  return duration ? (pour.targetDg - previous + duration / 2) / duration : 0;
}

inline int16_t drsGuidePaceDg(const DrsGuideRecipe &recipe, const DrsGuideRun &run, uint32_t now) {
  if (run.phase != DrsGuidePhase::Pour) return -1;
  const auto &pour = recipe.steps[run.step];
  if (!pour.paceSeconds) return -1;
  const auto previous = drsGuidePreviousTargetDg(recipe, run.step);
  const auto delaySeconds = drsGuideValveDelay(pour);
  const uint32_t duration = 1000UL * (pour.paceSeconds - delaySeconds);
  const uint32_t elapsed = now - run.stepAt - 1000UL * delaySeconds;
  if (elapsed >= 0x80000000UL) return previous;
  if (elapsed >= duration) return pour.targetDg;
  const uint32_t gain = pour.targetDg - previous;
  return previous + (static_cast<uint64_t>(gain) * elapsed + duration / 2) / duration;
}

inline void drsGuideAdvance(DrsGuideRun &run, const DrsGuideRecipe &recipe, uint32_t stepAt) {
  if (recipe.steps[run.step].seconds && run.phase == DrsGuidePhase::Pour && !run.reached) run.missedAny = true;
  if (run.overshot) run.overshotAny = true;
  run.reached = false;
  run.overshot = false;
  run.stepAt = stepAt;
  if (run.step + 1 == recipe.count) {
    run.phase = DrsGuidePhase::Done;
    return;
  }
  ++run.step;
  run.phase = recipe.steps[run.step].targetDg ? DrsGuidePhase::Pour : DrsGuidePhase::Hold;
}

inline bool drsGuideUpdateClock(DrsGuideRun &run, uint32_t now) {
  const uint32_t delta = now - run.updatedAt;
  if (delta >= 0x80000000UL) return false;
  if (delta) {
    run.updatedAt = now;
    run.sampleAtUpdate = false;
  }
  return true;
}

inline void drsGuideTick(DrsGuideRun &run, const DrsGuideRecipe &recipe, uint32_t now) {
  if (!drsGuideRunning(run) || !drsGuideUpdateClock(run, now)) return;
  while (drsGuideRunning(run)) {
    const uint32_t duration = 1000UL * recipe.steps[run.step].seconds;
    if (!duration || now - run.stepAt < duration) return;
    const bool reschedule = recipe.timing == DrsGuideTiming::Weight;
    drsGuideAdvance(run, recipe, reschedule ? now : run.stepAt + duration);
    if (reschedule) return;
  }
}

inline void drsGuideSample(DrsGuideRun &run, const DrsGuideRecipe &recipe, uint32_t now, int32_t weightDg) {
  if (!drsGuideRunning(run) || !drsGuideUpdateClock(run, now) || run.sampleAtUpdate) return;
  run.sampleAtUpdate = true;
  const uint8_t previousStep = run.step;
  drsGuideTick(run, recipe, now);
  if (run.phase != DrsGuidePhase::Pour) return;
  const auto &step = recipe.steps[run.step];
  if (previousStep != run.step && !step.seconds) return;
  const int32_t target = step.targetDg;
  if (weightDg < target) return;
  run.reached = true;
  if (weightDg > target) run.overshot = true;
  if (!step.seconds) drsGuideAdvance(run, recipe, now);
}

#endif
