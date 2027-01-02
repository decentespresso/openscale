import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

PREFERENCES = r"""
#pragma once
#include <cassert>
#include <cstdint>
#include <cstring>
#include <map>
#include <string>
#include <variant>

using NvsValue = std::variant<uint8_t, float, bool>;
std::map<std::string, NvsValue> drsNvs;
bool canOpen = true, namespaceExists = true, canWrite = true;
int opens = 0;

class Preferences {
  bool readOnly = false;

  template<typename T> T get(const char *key, T fallback) const {
    assert(readOnly);
    assert(std::string(key) != "container" && std::string(key) != "container_on");
    const auto found = drsNvs.find(key);
    if (found == drsNvs.end()) return fallback;
    const auto value = std::get_if<T>(&found->second);
    return value ? *value : fallback;
  }

  template<typename T> size_t put(const char *key, T value) {
    assert(!readOnly);
    if (!canWrite) return 0;
    drsNvs[key] = value;
    return sizeof(T);
  }

 public:
  bool begin(const char *name, bool read) {
    assert(std::strcmp(name, "hds-drs") == 0);
    ++opens;
    readOnly = read;
    return canOpen && (!readOnly || namespaceExists);
  }
  uint8_t getUChar(const char *key, uint8_t fallback) const {
    assert(std::strcmp(key, "esp_drop") != 0);
    return get(key, fallback);
  }
  float getFloat(const char *key, float fallback) const { return get(key, fallback); }
  bool getBool(const char *key, bool fallback) const { return get(key, fallback); }
  size_t putUChar(const char *key, uint8_t value) { return put(key, value); }
  size_t putFloat(const char *key, float value) { return put(key, value); }
  size_t putBool(const char *key, bool value) { return put(key, value); }
};
"""

HARNESS = r"""
#include <cmath>
#include <cstdint>
#include <limits>

#define CONFIG_H
#define PARAMETER_H
#define HDS_ENABLE_HDS_DRS 1

DRS_DEFAULTS
bool drsApiBle = false;
bool b_extraction = true, drsUseDefaultDose = true;
float f_weight_dose = 16.0f;
const void *drsGuideActiveRecipe = nullptr;
struct { bool valid; } drsBrewResult{};
const char *actionMessage, *actionMessage2;
void menuActionMessageChanged() {}
void showStoredAction(const char *, bool, bool) {}

#include "hds_drs_storage.h"

CALLERS

void expectDefaults() {
  assert(drsBrewMode == 0 && drsPourDose == 16.0f && drsEspressoDose == 18.0f);
  assert(drsEspressoTargetRatio == 20 && !drsEspressoTargetEnabled);
}

int main() {
  namespaceExists = false;
  hdsDrsLoadSettings();
  expectDefaults();
  assert(drsNvs.empty());
  namespaceExists = true;
  hdsDrsLoadSettings();
  expectDefaults();
  assert(!drsApiBle && hdsDrsStoreApi(true));
  hdsDrsLoadSettings();
  assert(drsApiBle);
  canWrite = false;
  assert(!hdsDrsStoreApi(false));
  canWrite = true;
  hdsDrsLoadSettings();
  assert(drsApiBle && hdsDrsStoreApi(false));
  hdsDrsLoadSettings();
  assert(!drsApiBle);

  const float nan = std::numeric_limits<float>::quiet_NaN();
  const float infinity = std::numeric_limits<float>::infinity();
  drsNvs = {{"container", 100.0f}, {"container_on", true}};
  drsNvs["esp_drop"] = uint8_t{0};
  for (const auto &invalid : {NvsValue{uint8_t{0}}, NvsValue{uint8_t{9}}, NvsValue{uint8_t{41}},
                              NvsValue{uint8_t{0x89}}, NvsValue{uint8_t{0xa9}}, NvsValue{true}}) {
    drsNvs[drsEspressoTargetRatioKey] = invalid;
    hdsDrsLoadSettings();
    expectDefaults();
  }
  for (const auto &invalidMode : {NvsValue{uint8_t{2}}, NvsValue{uint8_t{255}}, NvsValue{nan}}) {
    drsNvs[drsModeKey] = invalidMode;
    for (float invalid : {-1.0f, 0.99f, 1500.1f, infinity, -infinity, nan}) {
      drsNvs[drsPourDoseKey] = invalid;
      drsNvs[drsEspressoDoseKey] = invalid;
      hdsDrsLoadSettings();
      expectDefaults();
    }
  }

  const int opensBeforeReject = opens;
  for (float invalid : {0.99f, 100.01f, infinity, -infinity, nan}) {
    assert(!hdsDrsStoreDose(0, invalid));
  }
  assert(!hdsDrsStoreEspressoTarget(0, false) && !hdsDrsStoreEspressoTarget(9, false) &&
         !hdsDrsStoreEspressoTarget(41, true));
  assert(opens == opensBeforeReject);

  assert(hdsDrsStoreMode(-1) && std::get<uint8_t>(drsNvs.at(drsModeKey)) == 0);
  assert(hdsDrsStoreMode(1));
  assert(hdsDrsStoreDose(0, 1.0f) && hdsDrsStoreDose(1, 100.0f));
  drsNvs[drsEspressoTargetRatioKey] = uint8_t{27};
  hdsDrsLoadSettings();
  assert(drsEspressoTargetEnabled && drsEspressoTargetRatio == 27);
  assert(drsSaveTarget(drsEspressoTargetRatio, false));
  assert(!drsEspressoTargetEnabled && drsEspressoTargetRatio == 27);
  assert(hdsDrsAdjustTargetRatio(1) && drsEspressoTargetRatio == 28 && !drsEspressoTargetEnabled);
  hdsDrsLoadSettings();
  assert(!drsEspressoTargetEnabled && drsEspressoTargetRatio == 28);
  assert(drsSaveTarget(drsEspressoTargetRatio, true));
  hdsDrsLoadSettings();
  assert(drsEspressoTargetEnabled && drsEspressoTargetRatio == 28);
  assert(hdsDrsStoreEspressoTarget(10, true));
  hdsDrsLoadSettings();
  assert(hdsDrsAdjustTargetRatio(-1) && drsEspressoTargetRatio == 10 && drsEspressoTargetEnabled);
  assert(hdsDrsStoreEspressoTarget(40, true));
  hdsDrsLoadSettings();
  assert(drsBrewMode == 1 && drsPourDose == 1.0f && drsEspressoDose == 100.0f);
  assert(std::get<float>(drsNvs.at("container")) == 100.0f && std::get<bool>(drsNvs.at("container_on")));
  assert(hdsDrsAdjustTargetRatio(1) && drsEspressoTargetRatio == 40 && drsEspressoTargetEnabled);
  assert(std::get<uint8_t>(drsNvs.at("esp_drop")) == 0);

  const auto persisted = drsNvs;
  f_weight_dose = drsEspressoDose;
  canWrite = false;
  assert(!hdsDrsStoreMode(0));
  assert(!hdsDrsAdjustModeDose(1, -0.5f));
  assert(!hdsDrsAdjustTargetRatio(-1) && drsEspressoTargetRatio == 40);
  assert(!drsSaveTarget(drsEspressoTargetRatio, false));
  assert(drsEspressoTargetEnabled && drsEspressoTargetRatio == 40);
  assert(drsEspressoDose == 100.0f && f_weight_dose == 100.0f);
  assert(drsNvs == persisted);
  canOpen = false;
  assert(!hdsDrsStoreDose(0, 17.0f));
  assert(drsNvs == persisted);

  canOpen = canWrite = true;
  assert(!hdsDrsSetModeDose(2, 20.0f) && !hdsDrsSetModeDose(0, 100.5f));
  assert(drsNvs == persisted);
  assert(hdsDrsSetModeDose(1, 19.5f) && f_weight_dose == 19.5f);
  assert(hdsDrsAdjustModeDose(1, 0.5f) && f_weight_dose == 20.0f);
  drsBrewMode = 0;
  f_weight_dose = 22.0f;
  drsUseDefaultDose = false;
  assert(hdsDrsSetModeDose(0, 21.0f) && f_weight_dose == 22.0f);
  drsUseDefaultDose = true;
  drsGuideActiveRecipe = &f_weight_dose;
  assert(hdsDrsSetModeDose(0, 21.5f) && f_weight_dose == 22.0f);
  drsEspressoDose = drsPourDose = 1.0f;
  hdsDrsLoadSettings();
  assert(drsPourDose == 21.5f && drsEspressoDose == 20.0f);
}
"""


def main():
    compiler = os.environ.get("CXX") or shutil.which("g++") or shutil.which("clang++")
    assert compiler, "g++ or clang++ required"
    include = ROOT / "include"
    base = (include / "storage.h").read_text(encoding="utf-8")
    assert re.search(r"\b(?:KEY_DRS_\w*|hdsDrs\w*|hds_drs_\w*|drs\w*)\b", base) is None, (
        "Keep DRS keys and migration/default logic out of base storage"
    )
    parameters = (include / "parameter.h").read_text(encoding="utf-8")
    defaults = []
    for name in ("drsBrewMode", "drsPourDose", "drsEspressoDose",
                 "drsTargetRatioDefault", "drsEspressoTargetRatio",
                 "drsEspressoTargetEnabled"):
        defaults.append(re.search(rf"^(?:constexpr )?(?:int|float|bool|uint8_t) {name} = [^;\n]+;",
                                  parameters, re.M).group())
    callers = []
    for file, function in (("hds_drs.h", "hdsDrsSetModeDose"), ("hds_drs.h", "hdsDrsAdjustModeDose"),
                           ("hds_drs.h", "hdsDrsAdjustTargetRatio"), ("hds_drs_standalone.h", "drsSaveTarget")):
        source = (include / file).read_text(encoding="utf-8")
        pattern = rf"^(?:inline )?\w+ {function}\([^;\n]*\) \{{.*?^\}}"
        callers.append(re.search(pattern, source, re.M | re.S).group())
    with tempfile.TemporaryDirectory(prefix="hds-drs-storage-") as directory:
        temp = Path(directory)
        (temp / "Preferences.h").write_text(PREFERENCES, encoding="utf-8")
        binary = temp / ("storage.exe" if os.name == "nt" else "storage")
        subprocess.run(
            [compiler, "-std=c++17", "-Wall", "-Wextra", "-Werror", "-I", directory,
             "-I", str(include), "-x", "c++", "-", "-o", str(binary)],
            input=HARNESS.replace("CALLERS", "\n".join(callers)).replace("DRS_DEFAULTS", "\n".join(defaults)),
            text=True, check=True,
        )
        subprocess.run([str(binary)], check=True)
    print("hds-drs storage tests passed")


if __name__ == "__main__":
    main()
