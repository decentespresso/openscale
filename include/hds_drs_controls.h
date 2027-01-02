#pragma once

#include <stdint.h>

enum class DrsPanel : uint8_t { Quick, Recipes, Pour, Espresso, Settings, Profiles, Startup, Edit };
enum class DrsField : uint8_t { PourDose, EspressoDose, PourRatio, EspressoRatio };

struct DrsControls {
  DrsPanel panel = DrsPanel::Quick;
  DrsField field = DrsField::PourDose;
  uint8_t row = 0;
  uint8_t preview = 0;
  uint8_t remembered = 0;
  uint8_t startup = 0;
  uint8_t pourRatio = 160;
  uint64_t completed = 0;
  uint32_t previousShot = 0;
  int draft = 0;
  bool largeStep = false;
  bool shortcut = false;
  bool confirming = false;
  bool discard = false;
  bool bootMenu = false;
  bool untouched = false;
  bool localPour = false;

  void open(DrsPanel next, uint8_t selected = 0) {
    panel = next;
    row = selected;
    shortcut = false;
    untouched = false;
  }

  void edit(DrsField key, int value) {
    open(DrsPanel::Edit, 1);
    field = key;
    draft = value;
    largeStep = false;
  }

  int step() const {
    return (field == DrsField::EspressoRatio ? 1 : 5) * (largeStep ? 10 : 1);
  }

  bool dose() const {
    return field == DrsField::PourDose || field == DrsField::EspressoDose;
  }

  void adjust() {
    if (row == 3) {
      largeStep = !largeStep;
      return;
    }
    const int lower = field == DrsField::PourRatio ? 100 : 10;
    const int upper = dose() ? 1000 : field == DrsField::PourRatio ? 250 : 40;
    const int next = draft + (row == 1 ? step() : -step());
    draft = next < lower ? lower : next > upper ? upper : next;
  }
};
