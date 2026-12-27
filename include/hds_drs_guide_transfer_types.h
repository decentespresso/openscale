#ifndef HDS_DRS_GUIDE_TRANSFER_TYPES_H
#define HDS_DRS_GUIDE_TRANSFER_TYPES_H

#include "hds_drs_guide.h"
#include <variant>

constexpr uint8_t drsGuideCustomChoice = 4;
constexpr uint8_t drsGuideGhostChoice = 5;
constexpr uint8_t drsGuidePresetChoices[] = {1, 2, 3, 6, 7, 8};
constexpr uint8_t drsGuidePresetCount = sizeof(drsGuidePresetChoices);

inline uint8_t drsGuidePresetIndex(uint8_t choice) {
  for (uint8_t i = 0; i < drsGuidePresetCount; ++i) {
    if (drsGuidePresetChoices[i] == choice) return i;
  }
  return drsGuidePresetCount;
}

enum class DrsGuideMode : uint8_t { Free, Recipe, Ghost, Custom, DefaultDose };
enum class DrsGuideTransferPhase : uint8_t { Idle, Pending, Applied, Rejected };

struct DrsGuidePlanStep {
  uint16_t targetDg;
  uint16_t seconds;
  uint16_t paceSeconds;
};

struct DrsGuideTransferStatus {
  DrsGuideMode mode;
  DrsGuideTransferPhase phase;
  bool ready;
  uint32_t bootId;
  uint32_t id;
  uint32_t doseUpdateId;
  DrsGuideTransferPhase doseUpdatePhase;
  uint16_t pourDoseDg;
  uint16_t espressoDoseDg;
  char name[drsGuideNameSize];
  char customName[drsGuideNameSize];
  uint16_t planDoseDg;
  uint8_t planCount;
  DrsGuidePlanStep planSteps[drsGuideMaxSteps];
};

struct DrsGuideFree {};
struct DrsGuideCustom {};
struct DrsGuideDefaultDose {
  uint8_t method;
  uint16_t doseDg;
};

using DrsGuideTransferPayload = std::variant<DrsGuideFree, DrsGuideRecipe, DrsGuideGhost,
                                             DrsGuideCustom, DrsGuideDefaultDose>;

#endif
