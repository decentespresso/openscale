#include "hds_drs_guide.h"
#include "hds_drs_wire.h"

#include <assert.h>
#include <string.h>

static DrsGuideRecipe weightRecipe() {
  return {"Bloom and pour", 160, 4, DrsGuideTiming::Weight, {{450, 0, 0, ""}, {0, 30, 0, ""}, {1200, 0, 0, ""}, {2400, 0, 0, ""}}};
}

static DrsGuideRecipe timedRecipe() {
  return {"Timed", 160, 4, DrsGuideTiming::Time, {{450, 5, 5, ""}, {0, 20, 0, ""}, {1200, 3, 3, ""}, {2400, 7, 7, ""}}};
}

static void checkRecipeValidation() {
  auto recipe = weightRecipe();
  assert(drsGuideRecipeValid(recipe));
  memset(recipe.name, 'A', sizeof(recipe.name));
  assert(!drsGuideRecipeValid(recipe));
  recipe.name[16] = '\0';
  assert(drsGuideRecipeValid(recipe));
  recipe.name[15] = ' ';
  assert(!drsGuideRecipeValid(recipe));
  recipe.name[15] = '\n';
  assert(!drsGuideRecipeValid(recipe));

  recipe = weightRecipe();
  recipe.steps[2].targetDg = 450;
  assert(!drsGuideRecipeValid(recipe));
  recipe.steps[2].targetDg = 15001;
  assert(!drsGuideRecipeValid(recipe));
  recipe.steps[2] = {1200, 1, 0, ""};
  assert(!drsGuideRecipeValid(recipe));
  recipe.timing = DrsGuideTiming::Mixed;
  assert(drsGuideRecipeValid(recipe));
  recipe.steps[2].seconds = 0;
  recipe.timing = DrsGuideTiming::Weight;
  recipe.steps[0] = {0, 1, 0, ""};
  assert(!drsGuideRecipeValid(recipe));

  recipe = timedRecipe();
  assert(drsGuideRecipeValid(recipe));
  recipe.steps[1].seconds = 585;
  assert(drsGuideRecipeValid(recipe));
  ++recipe.steps[1].seconds;
  assert(!drsGuideRecipeValid(recipe));
  recipe.steps[1].seconds = 0;
  assert(!drsGuideRecipeValid(recipe));

  recipe = timedRecipe();
  recipe.steps[0].paceSeconds = 6;
  assert(!drsGuideRecipeValid(recipe));
  recipe.steps[0].paceSeconds = 0;
  assert(drsGuideRecipeValid(recipe));
  recipe.steps[1].paceSeconds = 1;
  assert(!drsGuideRecipeValid(recipe));
  recipe.steps[1].paceSeconds = 0;
  memset(recipe.steps[1].cue, 'A', sizeof(recipe.steps[1].cue));
  assert(!drsGuideRecipeValid(recipe));
  recipe.steps[1].cue[48] = '\0';
  assert(drsGuideRecipeValid(recipe));
  recipe.steps[1].cue[47] = '\n';
  assert(!drsGuideRecipeValid(recipe));
}

static void checkWeightRecipe() {
  const auto recipe = weightRecipe();
  DrsGuideRun run{};
  const uint32_t start = UINT32_MAX - 1000;
  assert(drsGuideBegin(run, recipe, start));
  assert(run.phase == DrsGuidePhase::Pour && run.step == 0 && drsGuideRunning(run));
  drsGuideSample(run, recipe, start + 10, 449);
  drsGuideSample(run, recipe, start + 10, 1200);
  assert(run.step == 0);
  drsGuideSample(run, recipe, start + 50, 1400);
  assert(run.phase == DrsGuidePhase::Hold && run.step == 1 && !run.overshot && run.overshotAny && !run.missedAny);
  drsGuideSample(run, recipe, start + 51, 2400);
  assert(drsGuideRemainingMs(run, recipe, start + 51) == 29999 && run.step == 1);
  drsGuideTick(run, recipe, start + 30049);
  assert(run.phase == DrsGuidePhase::Hold);
  drsGuideSample(run, recipe, start + 30050, 2400);
  assert(run.phase == DrsGuidePhase::Pour && run.step == 2 && !run.overshot && run.overshotAny);
  drsGuideSample(run, recipe, start + 30049, 2400);
  drsGuideSample(run, recipe, start + 30050, 2400);
  assert(run.step == 2);
  drsGuideSample(run, recipe, start + 30060, 1200);
  assert(run.step == 3 && run.phase == DrsGuidePhase::Pour);
  drsGuideSample(run, recipe, start + 30070, 2400);
  assert(run.phase == DrsGuidePhase::Done && !drsGuideRunning(run) && run.overshotAny && !run.missedAny);

  assert(drsGuideBegin(run, recipe, start));
  drsGuideSample(run, recipe, start, 450);
  drsGuideTick(run, recipe, start + 30000);
  assert(run.step == 2 && run.phase == DrsGuidePhase::Pour);
  drsGuideReset(run);
  drsGuideSample(run, recipe, start + 31000, 2400);
  assert(run.phase == DrsGuidePhase::Idle && !run.overshot && !run.overshotAny && !run.missedAny);
}

static void checkTimedRecipe() {
  const auto recipe = timedRecipe();
  DrsGuideRun run{};
  const uint32_t start = UINT32_MAX - 100;
  assert(drsGuideBegin(run, recipe, start));
  drsGuideSample(run, recipe, start + 100, 449);
  drsGuideSample(run, recipe, start + 4900, 451);
  assert(run.phase == DrsGuidePhase::Pour && run.reached && run.overshot && !run.missedAny);
  drsGuideTick(run, recipe, start + 6000);
  assert(run.phase == DrsGuidePhase::Hold && !run.overshot && run.overshotAny && !run.missedAny);
  assert(run.stepAt == start + 5000);
  assert(drsGuideRemainingMs(run, recipe, start + 6000) == 19000);
  drsGuideTick(run, recipe, start + 2000);
  assert(run.phase == DrsGuidePhase::Hold);
  drsGuideTick(run, recipe, start + 28000);
  assert(run.phase == DrsGuidePhase::Pour && run.step == 3 && run.missedAny && !run.overshot);
  drsGuideSample(run, recipe, start + 27999, 2400);
  assert(!run.reached);
  drsGuideSample(run, recipe, start + 28000, 2401);
  assert(run.reached && run.overshot);
  drsGuideTick(run, recipe, start + 35000);
  assert(run.phase == DrsGuidePhase::Done && run.missedAny && run.overshotAny && !run.overshot);

  assert(drsGuideBegin(run, recipe, start));
  drsGuideTick(run, recipe, start + 35000);
  assert(run.phase == DrsGuidePhase::Done && run.missedAny && !run.overshotAny && !run.overshot);
  auto invalid = recipe;
  invalid.count = 0;
  assert(!drsGuideBegin(run, invalid, start) && run.phase == DrsGuidePhase::Idle);
}

static void checkMixedRecipe() {
  const DrsGuideRecipe recipe{"Mixed", 160, 4, DrsGuideTiming::Mixed,
    {{500, 10, 5, "Bloom"}, {0, 20, 0, "Swirl gently"}, {1000, 0, 10, ""}, {1500, 8, 0, ""}}};
  DrsGuideRun run{};
  const uint32_t start = UINT32_MAX - 1000;
  assert(drsGuideBegin(run, recipe, start));
  assert(drsGuidePaceDg(recipe, run, start + 2000) == 200 && drsGuidePaceRateDg(recipe, 0) == 100);
  drsGuideSample(run, recipe, start + 5000, 500);
  assert(run.step == 0 && run.reached && drsGuidePaceDg(recipe, run, start + 9000) == 500);
  drsGuideTick(run, recipe, start + 10000);
  assert(run.step == 1 && drsGuidePaceDg(recipe, run, start + 10000) == -1);
  drsGuideSample(run, recipe, start + 35000, 1000);
  assert(run.step == 2 && !run.reached && drsGuidePaceDg(recipe, run, start + 35000) == 750);
  drsGuideSample(run, recipe, start + 50000, 999);
  assert(run.step == 2 && drsGuidePaceDg(recipe, run, start + 50000) == 1000);
  drsGuideSample(run, recipe, start + 50001, 1000);
  assert(run.step == 3 && drsGuideRemainingMs(run, recipe, start + 50001) == 8000);
  assert(drsGuidePaceDg(recipe, run, start + 50001) == -1 && drsGuidePaceRateDg(recipe, 3) == 0);
  drsGuideTick(run, recipe, start + 58001);
  assert(run.phase == DrsGuidePhase::Done && run.missedAny);
}

static void checkGhost() {
  DrsGuideGhost ghost{"Reference", 2, 4, {-3, 0, 100, 120}};
  assert(drsGuideGhostValid(ghost));
  int32_t weight = 42;
  assert(!drsGuideGhostWeight(ghost, 1999, weight) && weight == 42);
  assert(drsGuideGhostWeight(ghost, 2000, weight) && weight == -3);
  assert(drsGuideGhostWeight(ghost, 2500, weight) && weight == -2);
  assert(drsGuideGhostWeight(ghost, 3500, weight) && weight == 50);
  assert(drsGuideGhostWeight(ghost, 5000, weight) && weight == 120);
  assert(!drsGuideGhostWeight(ghost, 5001, weight) && weight == 120);
  ghost.weightsDg[0] = -51;
  assert(!drsGuideGhostValid(ghost));
  ghost.weightsDg[0] = -50;
  ghost.weightsDg[1] = 30001;
  assert(!drsGuideGhostValid(ghost));
  ghost.weightsDg[1] = 30000;
  ghost.startSeconds = 598;
  assert(!drsGuideGhostValid(ghost));
  --ghost.startSeconds;
  assert(drsGuideGhostValid(ghost));
  ghost.count = 1;
  assert(!drsGuideGhostValid(ghost) && !drsGuideGhostWeight(ghost, 597000, weight));
}

static void checkBle() {
  using namespace DrsWire;
  static_assert(Begin == 10 && Cancel == 13, "Keep upload opcodes stable");
  uint8_t retired[] = {1, 8, 9, 0, 0, 1};
  assert(!valid(retired, sizeof(retired)));
  retired[1] = 9;
  assert(!valid(retired, sizeof(retired)));
  Session client;
  auto &upload = client.upload;
  uint8_t begin[] = {1, Begin, 9, 0, 0, 3, 0, 0xc2, 0x41, 0x24, 0x35};
  uint8_t data[] = {1, Chunk, 9, 1, 0, 'a', 'b', 'c'};
  uint8_t commit[] = {1, Commit, 9, 2, 0};
  uint8_t dose[] = {1, Dose, 9, 0, 0, 0, 11, 0};
  assert(!valid(dose, sizeof(dose)) && !valid(begin, 10) && !valid(data, maxWrite + 1));
  begin[6] = 16;
  assert(!valid(begin, sizeof(begin)));
  begin[6] = 0;
  assert(upload.receive(begin, 11, 1) == Ok && upload.receive(commit, 5, 2) == Invalid);
  assert(upload.receive(begin, 11, 1) == Ok && upload.receive(data, 8, 3001) == Expired);
  assert(upload.receive(begin, 11, 1) == Ok && upload.receive(data, 8, 2) == Ok);
  assert(upload.receive(data, 8, 3) == Invalid && !upload.bytes);
  assert(upload.receive(begin, 11, 1) == Ok && upload.receive(data, 8, 2) == Ok);
  assert(upload.receive(commit, 5, 3) == Ok);
  upload.bytes[0] = 0;
  assert(upload.receive(commit, 5, 4) == Invalid && !upload.bytes);
  assert(!client.live(0, 0));
  client.active = true;
  assert(client.live(0, 4999) && !client.live(0, 5000) && !client.live(1, 5));
  assert(upload.receive(begin, 11, 1) == Ok);
  client.service(1, 6);
  assert(!client.active && !upload.bytes);
}

int main() {
  checkBle();
  checkRecipeValidation();
  checkWeightRecipe();
  checkTimedRecipe();
  checkMixedRecipe();
  checkGhost();
}
