import os
from pathlib import Path
import shutil
import subprocess
import tempfile

from test_usb_text_actions_contract import block_after


ROOT = Path(__file__).resolve().parents[1]


def main():
    fixture = ROOT / "examples" / "ble-app-text" / "tests" / "integration.cpp"
    menu = (ROOT / "include" / "menu.h").read_text(encoding="utf-8")
    drs = (ROOT / "include" / "hds_drs.h").read_text(encoding="utf-8")
    setup, callbacks = fixture.read_text(encoding="utf-8").split("\nbool b_menu = ", 1)
    callbacks = callbacks[callbacks.index("void blockIntegrationChange()"):].split("void toggleIntegration(", 1)[0]
    source = setup + "\nint grinderResets = 0, sensorDetaches = 0, blockedCount = 0, failedSaves = 0;\n" + callbacks
    source = source.replace("void grinderRuntimeReset() {", "void grinderRuntimeReset() { ++grinderResets;")
    source = source.replace("void pressensorApplyLinkTarget() {",
                            "void pressensorApplyLinkTarget() { sensorDetaches += !pressensorSettings.enabled;")
    source += r'''
#if HDS_ENABLE_HDS_DRS
bool b_extraction = false, timerRunning = false;
bool drsUseDefaultDose = false, drsEspressoPrimeTarePending = false;
struct { float cupWeight; bool waiting; } drsEspressoRearm{};
bool drsWebTarePending = false;
bool b_tareByButton = false, b_weight_quick_zero = false;
float drsExtractionWeight = 0.0f, f_weight_dose = 0.0f;
int snapshotUpdates = 0;
int drsGuideRun = 0, i_decimal_precision = 1;
struct { uint8_t precision; } drsBrewCapture{};
struct { bool valid; } drsBrewResult{};
struct { void reset() {} } stopWatch;
float hdsDrsDefaultDose() { return 18.0f; }
void hdsDrsStopTimer() { timerRunning = false; }
void drsGuideReset(int&) {}
void hdsDrsTimerReset() { hdsDrsStopTimer(); drsBrewResult = {}; }
void hdsDrsRefreshSnapshots() { ++snapshotUpdates; }
void invalidateEnergyOledFrame() {}
'''
    for signature in ("inline bool hdsDrsIsActive()", "inline void hdsDrsExitExtraction(bool keepFinished = false)"):
        source += signature + " {" + block_after(drs, signature) + "}\n"
    source += "#endif\n"
    source += "void toggleIntegration(IntegrationMode mode) {" + block_after(
        menu, "void toggleIntegration(IntegrationMode mode)") + "}\n"
    source += r'''
using Mode = IntegrationMode;

void assertOwner(Mode expected) {
  assert(activeIntegration == expected && selectedIntegration == expected);
  assert(settingsPreferences.getUChar(KEY_ACTIVE_INTEGRATION, 255) == static_cast<uint8_t>(expected));
  assert(grinderSettings.enabled == (expected == Mode::Grinder));
  assert(pressensorSettings.enabled == (expected == Mode::Pressensor));
}

int main() {
  settingsPreferences.begin("hds");
  static_assert(static_cast<uint8_t>(Mode::None) == 0 && static_cast<uint8_t>(Mode::Pressensor) == 1 &&
                static_cast<uint8_t>(Mode::Grinder) == 2 && static_cast<uint8_t>(Mode::Drs) == 3);
  assert(loadIntegrationSelection());
  assertOwner(Mode::None);
  nvs["hds"][KEY_ACTIVE_INTEGRATION] = {PT_U8, static_cast<uint8_t>(Mode::Grinder)};
  assert(loadIntegrationSelection());
  assertOwner(Mode::Grinder);
  nvs["hds"][KEY_ACTIVE_INTEGRATION] = {PT_U8, static_cast<uint8_t>(Mode::Drs)};
  assert(loadIntegrationSelection());
#if HDS_ENABLE_HDS_DRS
  assertOwner(Mode::Drs);
  b_extraction = timerRunning = drsEspressoPrimeTarePending = true;
  drsWebTarePending = true;
  b_tareByButton = b_weight_quick_zero = true;
  drsExtractionWeight = 27.0f;
  toggleIntegration(Mode::Pressensor);
  assertOwner(Mode::Pressensor);
  assert(!b_extraction && !timerRunning && !drsEspressoPrimeTarePending && drsUseDefaultDose);
  assert(!drsWebTarePending);
  assert(!b_tareByButton && !b_weight_quick_zero);
  assert(drsExtractionWeight == 0.0f && f_weight_dose == 18.0f);
  assert(sensorStarts == 1 && pressensorShot.pressureReady);

  const int previousDetaches = sensorDetaches;
  toggleIntegration(Mode::Grinder);
  assertOwner(Mode::Grinder);
  assert(sensorDetaches == previousDetaches + 1 && grinderStarts == 1 && grinderRuntime.menuPaused);

  const int previousResets = grinderResets, previousSnapshots = snapshotUpdates;
  grinderRuntime.relayOn = true;
  toggleIntegration(Mode::Drs);
  assertOwner(Mode::Grinder);
  assert(blockedCount == 1 && grinderResets == previousResets && snapshotUpdates == previousSnapshots);

  grinderRuntime.relayOn = false;
  saveFails = true;
  toggleIntegration(Mode::Drs);
  assertOwner(Mode::Grinder);
  assert(failedSaves == 1 && grinderResets == previousResets && snapshotUpdates == previousSnapshots);

  saveFails = false;
  toggleIntegration(Mode::Drs);
  assertOwner(Mode::Drs);
  assert(grinderResets == previousResets + 1 && snapshotUpdates == previousSnapshots + 1);
  drsBrewResult.valid = true;
  saveFails = true;
  toggleIntegration(Mode::Pressensor);
  assertOwner(Mode::Drs);
  assert(drsBrewResult.valid);
  saveFails = false;
  toggleIntegration(Mode::Drs);
  assertOwner(Mode::None);
  assert(!drsBrewResult.valid);
#else
  assert(activeIntegration == Mode::None && selectedIntegration == Mode::None);
  assert(!grinderSettings.enabled && !pressensorSettings.enabled);
  assert(!storeIntegrationMode(Mode::Drs));
  assert(settingsPreferences.getUChar(KEY_ACTIVE_INTEGRATION, 255) == static_cast<uint8_t>(Mode::Drs));
#endif
}
'''
    compiler = shutil.which("g++") or shutil.which("clang++")
    assert compiler, "g++ or clang++ is required"
    with tempfile.TemporaryDirectory(prefix="hds-drs-handoff-") as temporary:
        cpp = Path(temporary) / "handoff.cpp"
        binary = cpp.with_suffix(".exe" if os.name == "nt" else "")
        cpp.write_text(source, encoding="utf-8")
        for enabled in (0, 1):
            subprocess.run([compiler, "-std=c++17", "-Wall", "-Wextra", "-Werror",
                            f"-DHDS_ENABLE_HDS_DRS={enabled}", "-I", str(ROOT / "include"),
                            str(cpp), "-o", str(binary)], check=True)
            subprocess.run([str(binary)], check=True)
    print("DRS integration handoffs, restart safety, and disabled selection passed")


if __name__ == "__main__":
    main()
