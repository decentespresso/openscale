from pathlib import Path
import os
import shutil
import subprocess
import tempfile

from test_energy_stage0_contract import body


ROOT = Path(__file__).resolve().parents[1]

HARNESS = r'''
#include <cassert>
#include <atomic>
#include <cstdio>
#include <cstring>
#include <new>
#include <string>
#include <string_view>
#include "app_prompt_scroll.h"
#include "hds_drs_guide_transfer_types.h"
#include "hds_drs_wire.h"

#define CONFIG_H
#define HDS_ENABLE_HDS_DRS 1
#define HDS_DRS_H
#define HDS_DRS_STORAGE_H
#define PARAMETER_H
#define WIFI_SETUP
#define portMUX_INITIALIZER_UNLOCKED 0
using portMUX_TYPE = int;

void portENTER_CRITICAL(portMUX_TYPE *mux) { assert((*mux)++ == 0); }
void portEXIT_CRITICAL(portMUX_TYPE *mux) { assert(--*mux == 0); }

PARAMETER_GLOBALS

enum class IntegrationMode { None, Drs };
IntegrationMode activeIntegration = IntegrationMode::Drs;
bool b_extraction = false, b_calibration = false, b_softSleep = false, b_ota = false;
bool b_wifiEnabled = true, wifiReserved = false;
bool b_menu = false, b_bootTare = false, b_adc_recovery_active = false;
bool b_tareByButton = false, drsWebTarePending = false, b_weight_quick_zero = false, remoteTare = false;
bool charging = false, b_bootFreshTarePending = false, drsEspressoAwaitingDrop = false, drsEspressoPrimeTarePending = false;
bool b_pullOtaRunning = false;
unsigned exits = 0;
int drsBrewMode = 0;
float drsPourDose = 16, drsEspressoDose = 18, f_weight_dose = 0;
bool drsUseDefaultDose = true;
struct { bool valid; } drsBrewResult{};
unsigned doseWrites = 0, snapshotRefreshes = 0;
struct StopWatch {
  bool running = false;
  bool isRunning() const { return running; }
} stopWatch;
bool hdsDrsIsActive() { return activeIntegration == IntegrationMode::Drs; }
const DrsGuideRecipe *hdsDrsSelectedRecipe() { return drsGuideActiveRecipe; }
bool hdsDrsRecipeArming() {
  return drsRecipeStart == DrsRecipeStart::Requested || drsRecipeStart == DrsRecipeStart::AwaitingTare ||
         drsRecipeStart == DrsRecipeStart::AwaitingWater;
}
bool hdsDrsBrewStartBusy() { return hdsDrsRecipeArming() || drsEspressoAwaitingDrop; }
bool chargingUiActive() { return charging; }
bool hasRemoteTareRequest() { return remoteTare; }
void hdsDrsRefreshSnapshots() { ++snapshotRefreshes; }
void hdsDrsExitExtraction(bool keepFinished) {
  assert(keepFinished && b_extraction && wifiReserved && !drsGuideTransferMux);
  b_extraction = false;
  ++exits;
}
bool wifiSetupBusy() { return wifiReserved; }
WS_CONTROL

struct { bool invalid; unsigned long lastSampleAt; } scaleSignal;
constexpr unsigned long DEFAULT_SIGNAL_TIMEOUT_MS = 300;
constexpr float f_displayedValue = 15.4f;
unsigned long nowMs = 1000;
unsigned broadcasts;
unsigned long millis() { return nowMs; }
void sendWebsocketWeightAll(float weight, unsigned long at) {
  assert(weight == f_displayedValue && at == nowMs);
  ++broadcasts;
}
void broadcastBrewStart(uint32_t mask) {
WS_BREW_RESPONSE
}

DrsWire::Session drsSession;
portMUX_TYPE bleFff4Mux = 0;
uint8_t drsInboxSize = 5;
std::string actionMessage, actionMessage2;
void menuActionMessageChanged() {}
bool hdsDrsStoreApi(bool) { return !drsGuideTransferMux && !bleFff4Mux; }
API_SWITCH

void checkApiSwitch() {
  stopWatch.running = true;
  toggleDrsApi();
  assert(!drsApiBle && actionMessage == "DRS busy");
  stopWatch.running = false;
  DrsGuideTransferPayload incoming{};
  drsGuidePendingPayload = &incoming;
  toggleDrsApi();
  assert(!drsApiBle && drsGuidePendingPayload == &incoming);
  drsGuidePendingPayload = nullptr;
  toggleDrsApi();
  assert(drsApiBle && !drsInboxSize);
  drsSession.active = true;
  drsSession.upload.bytes.reset(new uint8_t[4]);
  toggleDrsApi();
  assert(drsApiBle && drsSession.active);
  drsSession.upload.bytes.reset();
  toggleDrsApi();
  assert(!drsApiBle && !drsSession.active);
}

void checkBrewStartQueue() {
  scaleSignal = {false, 700};
  broadcastBrewStart(WSP_DRS_BREW_START);
  assert(broadcasts == 1);
  scaleSignal.invalid = true;
  broadcastBrewStart(WSP_DRS_BREW_START);
  assert(broadcasts == 1);
  scaleSignal.invalid = false;
  b_adc_recovery_active = true;
  broadcastBrewStart(WSP_DRS_BREW_START);
  b_adc_recovery_active = false;
  ++nowMs;
  broadcastBrewStart(WSP_DRS_BREW_START);
  assert(broadcasts == 1);
  scaleSignal.lastSampleAt = nowMs;
  broadcastBrewStart(WSP_BLE_BEEP);
  b_softSleep = true;
  broadcastBrewStart(WSP_DRS_BREW_START);
  b_softSleep = false;
  assert(broadcasts == 1);
  broadcastBrewStart(WSP_DRS_BREW_START);
  assert(broadcasts == 2);
  nowMs = 10;
  scaleSignal.lastSampleAt = nowMs - DEFAULT_SIGNAL_TIMEOUT_MS;
  broadcastBrewStart(WSP_DRS_BREW_START);
  ++nowMs;
  broadcastBrewStart(WSP_DRS_BREW_START);
  assert(broadcasts == 3);
  for (const uint32_t command : {WSP_BLE_BEEP, WSP_CALIBRATION_MANUAL, WSP_CALIBRATION_SMART}) {
    wsPendingMask = command;
    assert(!(wsPendingMask & (WSP_DRS_TIMER | WSP_DRS_MODE | WSP_DRS_EXTRACTION | WSP_DRS_TARE)));
    assert(wsQueueDrsBrewStart() && wsPendingMask == (command | WSP_DRS_BREW_START));
    remoteReplacePending(WSP_DRS_RECIPE_START, WSP_DRS_TIMER);
    assert(wsPendingMask == (command | WSP_DRS_RECIPE_START));
    wsPendingMask = 0;
    portENTER_CRITICAL(&wsPendingMux);
    remoteRestoreDeferredPendingLocked(command | WSP_DRS_BREW_START, 0);
    portEXIT_CRITICAL(&wsPendingMux);
    assert(wsPendingMask == command);
  }
  wsPendingMask = 0;
  for (auto args : {"", "160", "16 20", "160  20", "160 20x", "-10 20", "10000 20", "160 09", "160 41"}) {
    assert(!wsDrsProfile(args).valid());
  }
  const auto profile = wsDrsProfile("160 20");
  assert(profile.valid() && wsDrsProfile("1000 40").valid() && wsDrsProfile("10 10").valid());
  assert(wsQueueDrsBrewStart(profile) && wsPendingMask == WSP_DRS_BREW_START);
  assert(!wsQueueDrsBrewStart() && pendingDrsProfile.doseDg == 160 && pendingDrsProfile.ratio == 20);
  remoteReplacePending(WSP_DRS_TIMER_STOP, WSP_DRS_TIMER);
  assert(wsPendingMask == WSP_DRS_TIMER_STOP);
  assert(wsQueueDrsBrewStart() && wsPendingMask == (WSP_DRS_BREW_START | WSP_DRS_TIMER_STOP));
  assert(!pendingDrsProfile.doseDg && !pendingDrsProfile.ratio);
  wsPendingMask = WSP_DRS_BREW_START;
  portENTER_CRITICAL(&wsPendingMux);
  remoteRestoreDeferredPendingLocked(WSP_DRS_TIMER_STOP, 0);
  portEXIT_CRITICAL(&wsPendingMux);
  assert(wsPendingMask == (WSP_DRS_BREW_START | WSP_DRS_TIMER_STOP));
  wsPendingMask = WSP_WIFI_UPDATE;
  assert(!wsQueueDrsBrewStart() && wsPendingMask == WSP_WIFI_UPDATE);
  wsPendingMask = 0;
  portENTER_CRITICAL(&wsPendingMux);
  remoteRestoreDeferredPendingLocked(WSP_DRS_BREW_START | WSP_DRS_TIMER_STOP, 0);
  portEXIT_CRITICAL(&wsPendingMux);
  assert(wsPendingMask == WSP_DRS_TIMER_STOP);
  wsPendingMask = 0;
}

bool wifiReserveExternalOperation() {
  assert(!drsGuideTransferMux);
  if (wifiReserved || b_ota) return false;
  wifiReserved = true;
  return true;
}
void wifiReleaseExternalOperation() {
  assert(wifiReserved && !drsGuideTransferMux);
  wifiReserved = false;
}

constexpr const char *drsStorageNamespace = "hds-drs";
DrsGuideRecipe storedRecipe{};
unsigned char storedLegacyRecipe[86]{};
bool stored = false, storedLegacy = false, failWrite = false;
unsigned writes = 0;
struct Preferences {
  bool begin(const char *space, bool readOnly) {
    assert(!drsGuideTransferMux && strcmp(space, drsStorageNamespace) == 0);
    assert(readOnly || wifiReserved);
    return true;
  }
  bool isKey(const char *key) {
    return strcmp(key, "recipe_v2") == 0 ? stored : strcmp(key, "recipe_v1") == 0 && storedLegacy;
  }
  size_t getBytes(const char *key, void *target, size_t size) {
    assert(!drsGuideTransferMux && isKey(key));
    if (strcmp(key, "recipe_v1") == 0) {
      assert(size == sizeof(storedLegacyRecipe));
      memcpy(target, storedLegacyRecipe, size);
    } else {
      assert(size == sizeof(storedRecipe));
      memcpy(target, &storedRecipe, size);
    }
    return size;
  }
  size_t putBytes(const char *key, const void *value, size_t size) {
    assert(!drsGuideTransferMux && wifiReserved && strcmp(key, "recipe_v2") == 0 && size == sizeof(storedRecipe));
    ++writes;
    if (failWrite) return 0;
    memcpy(&storedRecipe, value, size);
    stored = true;
    return size;
  }
};

bool hdsDrsStoreDose(int, float) {
  assert(wifiReserved && !drsGuideTransferMux);
  ++doseWrites;
  return !failWrite;
}

DOSE_SETTER

#include "hds_drs_guide_transfer.h"

enum { HTTP_GET, HTTP_POST };
struct Header {
  std::string text;
  const std::string &value() const { return text; }
};
struct Response {
  int status;
  std::string body;
  bool noStore;
  void addHeader(const char *name, const char *value) {
    noStore = strcmp(name, "Cache-Control") == 0 && strcmp(value, "no-store") == 0;
  }
};
struct AsyncWebServerRequest {
  bool origin = false, originAllowed = true, hasDevice = false;
  Header fetchSite, device;
  int verb = HTTP_POST;
  Response response{};
  int method() const { return verb; }
  const Header *getHeader(const char *name) const {
    if (strcmp(name, "X-HDS-Device-ID") == 0) return hasDevice ? &device : nullptr;
    assert(strcmp(name, "Sec-Fetch-Site") == 0);
    return fetchSite.text.empty() ? nullptr : &fetchSite;
  }
  bool hasHeader(const char *name) const { return strcmp(name, "Origin") == 0 && origin; }
  Response *beginResponse(int status, const char *, const char *body) {
    response = {status, body, false};
    return &response;
  }
  void send(int status, const char *type, const char *body) { beginResponse(status, type, body); }
  void send(Response *reply) { assert(reply == &response); }
};
bool wifiRequestOriginAllowed(const AsyncWebServerRequest *request) { return request->originAllowed; }
bool wifiRequestDeviceAllowed(AsyncWebServerRequest *request) {
  if (!request->hasDevice || request->device.value() == "test-device") return true;
  request->send(409, "application/json", "device mismatch");
  return false;
}

const DrsGuideRecipe firstRecipe{"First", 160, 1, DrsGuideTiming::Weight, {{2400, 0, 0, ""}}};
struct JsonVariant {
  DrsGuideMode mode;
  bool valid;
  const DrsGuideRecipe &recipe = firstRecipe;
  uint8_t doseMethod = 0;
  uint16_t doseDg = 0;
};
static_assert(sizeof(DrsGuideTransferPayload) <= sizeof(DrsGuideGhost) + 8);
bool hdsDrsGuideParseTransfer(JsonVariant input, DrsGuideTransferPayload &payload) {
  switch (input.mode) {
    case DrsGuideMode::Free: payload.emplace<DrsGuideFree>(); break;
    case DrsGuideMode::Custom: payload.emplace<DrsGuideCustom>(); break;
    case DrsGuideMode::Recipe: payload = input.recipe; break;
    case DrsGuideMode::Ghost: payload = DrsGuideGhost{"Reference", 0, 2, {0, 80}}; break;
    case DrsGuideMode::DefaultDose: payload = DrsGuideDefaultDose{input.doseMethod, input.doseDg}; break;
  }
  return input.valid;
}

HTTP_HANDLERS

namespace UploadTest {
bool inputLive = false, documentLive = false;
struct Release {
  void operator()(uint8_t *bytes) const { delete[] bytes; inputLive = false; }
};
struct {
  struct {
    std::unique_ptr<uint8_t[], Release> bytes;
    size_t size;
  } upload;
} drsSession;
using JsonVariantConst = JsonVariant;
struct JsonDocument {
  DrsGuideMode mode{};
  JsonDocument() { documentLive = true; }
  ~JsonDocument() { documentLive = false; }
  template<class T> T as() const { return {mode, true}; }
};
namespace DeserializationOption {
int NestingLimit(int limit) { return limit; }
}
template<class Reader>
bool deserializeJson(JsonDocument &doc, Reader &reader, int limit) {
  assert(inputLive && documentLive && limit == 6);
  doc.mode = DrsGuideMode(reader.read());
  return false;
}
template<class Apply>
DrsWire::Error drsCommitGuide(Apply) {
  assert(!inputLive && !documentLive && !drsSession.upload.bytes);
  return DrsWire::Ok;
}
BLE_UPLOAD
void check(DrsGuideMode mode, size_t size, DrsWire::Error expected) {
  inputLive = true;
  drsSession.upload.bytes.reset(new uint8_t[2]{uint8_t(mode), 0});
  drsSession.upload.size = size;
  assert(drsApplyUpload() == expected);
  assert(!inputLive && !documentLive && !drsSession.upload.bytes);
}
}

uint32_t post(AsyncWebServerRequest &request, DrsGuideMode mode, const DrsGuideRecipe &recipe = firstRecipe) {
  assert(hdsDrsGuideHttpAllowed(&request));
  JsonVariant input{mode, true, recipe};
  hdsDrsGuideReplyTransfer(&request, input);
  const auto status = hdsDrsGuideTransferStatus();
  assert(status.phase == DrsGuideTransferPhase::Pending && status.id && !status.ready);
  assert(request.response.status == 202 && request.response.noStore);
  assert(request.response.body == "{\"id\":" + std::to_string(status.id) + "}");
  return status.id;
}

uint32_t postDose(AsyncWebServerRequest &request, uint8_t method, uint16_t doseDg) {
  assert(hdsDrsGuideHttpAllowed(&request));
  JsonVariant input{DrsGuideMode::DefaultDose, true, firstRecipe, method, doseDg};
  hdsDrsGuideReplyTransfer(&request, input);
  const auto status = hdsDrsGuideTransferStatus();
  assert(status.doseUpdatePhase == DrsGuideTransferPhase::Pending && status.doseUpdateId && !status.ready);
  assert(request.response.status == 202 && request.response.noStore);
  assert(request.response.body == "{\"id\":" + std::to_string(status.doseUpdateId) + "}");
  return status.doseUpdateId;
}

void checkDoseUpdates(AsyncWebServerRequest &request) {
  hdsDrsGuideServiceTransfer();
  const auto guideId = post(request, DrsGuideMode::Recipe, drsGuidePresets[0]);
  hdsDrsGuideServiceTransfer();
  const auto before = hdsDrsGuideTransferStatus(true);
  const auto beforeRevision = drsGuideRevision;
  const auto beforeSnapshots = snapshotRefreshes;
  assert(before.doseUpdatePhase == DrsGuideTransferPhase::Idle && before.doseUpdateId == 0);
  assert(before.pourDoseDg == 160 && before.espressoDoseDg == 180);

  auto id = postDose(request, 0, 215);
  assert(!hdsDrsGuideHttpAllowed(&request) && request.response.status == 409);
  assert(!hdsDrsGuideSelectBrew(0));
  hdsDrsGuideServiceTransfer();
  auto status = hdsDrsGuideTransferStatus(true);
  assert(status.doseUpdatePhase == DrsGuideTransferPhase::Rejected && status.doseUpdateId == id && !doseWrites);

  drsBrewMode = 1;
  b_extraction = true;
  const auto beforeExits = exits;
  f_weight_dose = drsEspressoDose;
  id = postDose(request, 1, 195);
  assert(hdsDrsGuideTransferStatus().espressoDoseDg == 180);
  hdsDrsGuideServiceTransfer();
  status = hdsDrsGuideTransferStatus(true);
  assert(status.doseUpdatePhase == DrsGuideTransferPhase::Applied && status.doseUpdateId == id && status.ready);
  assert(status.id == guideId && status.phase == before.phase && status.mode == before.mode);
  assert(status.planDoseDg == before.planDoseDg && status.planCount == before.planCount && strcmp(status.name, before.name) == 0);
  assert(status.pourDoseDg == 160 && status.espressoDoseDg == 195 && f_weight_dose == 19.5f);
  assert(doseWrites == 1 && snapshotRefreshes == beforeSnapshots + 1 && b_extraction && exits == beforeExits);
  assert(drsGuideRevision == beforeRevision);

  id = postDose(request, 1, 200);
  drsRecipeStart = DrsRecipeStart::AwaitingWater;
  hdsDrsGuideServiceTransfer();
  status = hdsDrsGuideTransferStatus();
  assert(status.doseUpdatePhase == DrsGuideTransferPhase::Rejected && status.doseUpdateId == id && !status.ready);
  assert(doseWrites == 1 && f_weight_dose == 19.5f);
  drsRecipeStart = DrsRecipeStart::Idle;
  hdsDrsGuideServiceTransfer();

  id = postDose(request, 1, 205);
  drsBrewMode = 0;
  hdsDrsGuideServiceTransfer();
  assert(hdsDrsGuideTransferStatus().doseUpdatePhase == DrsGuideTransferPhase::Rejected && doseWrites == 1);
  drsBrewMode = 1;
  failWrite = true;
  id = postDose(request, 1, 200);
  hdsDrsGuideServiceTransfer();
  status = hdsDrsGuideTransferStatus();
  assert(status.doseUpdatePhase == DrsGuideTransferPhase::Rejected && status.doseUpdateId == id);
  assert(status.espressoDoseDg == 195 && f_weight_dose == 19.5f && doseWrites == 2);
  assert(snapshotRefreshes == beforeSnapshots + 1 && drsGuideRevision == beforeRevision);
  failWrite = false;

  drsBrewMode = 0;
  b_extraction = false;
  assert(hdsDrsGuideSelectBrew(0));
  assert(drsGuideRevision == beforeRevision + 1);
  id = postDose(request, 0, 185);
  hdsDrsGuideServiceTransfer();
  status = hdsDrsGuideTransferStatus();
  assert(status.doseUpdatePhase == DrsGuideTransferPhase::Applied && status.doseUpdateId == id);
  assert(status.pourDoseDg == 185 && status.espressoDoseDg == 195 && doseWrites == 3);

  drsPourDose = 18.7f;
  hdsDrsGuideRefreshDoses();
  assert(hdsDrsGuideTransferStatus().pourDoseDg == 187);
}

void checkPresetSchedules() {
  const uint16_t doses[] = {150, 200, 260, 150, 200, 260};
  const uint8_t counts[] = {9, 5, 11, 5, 5, 7};
  const uint32_t fingerprints[] = {1945606327u, 2396882722u, 3604092124u, 2741325467u, 4093525625u, 1081976211u};
  const uint16_t targets[][11] = {
    {500, 0, 1000, 0, 1500, 0, 2000, 0, 2500},
    {500, 1200, 1800, 2400, 3000},
    {650, 0, 1300, 0, 1950, 0, 2600, 0, 3250, 0, 3900},
    {300, 0, 1500, 0, 2500}, {1600, 0, 3200, 0, 0}, {1000, 0, 2000, 0, 3000, 0, 3900},
  };
  const uint16_t ends[][11] = {
    {10, 45, 60, 70, 80, 90, 100, 110, 120},
    {45, 90, 130, 160, 210},
    {15, 30, 45, 60, 75, 90, 105, 120, 135, 150, 165},
    {10, 35, 65, 105, 125}, {25, 45, 70, 120, 125}, {15, 60, 75, 120, 135, 180, 195},
  };
  for (uint8_t i = 0; i < drsGuidePresetCount; ++i) {
    const auto *recipe = hdsDrsGuideRecipeForChoice(drsGuidePresetChoices[i]);
    assert(recipe && recipe->timing == DrsGuideTiming::Time && recipe->doseDg == doses[i] && recipe->count == counts[i]);
    assert(hdsDrsPresetFingerprint(*recipe) == fingerprints[i]);
    uint16_t elapsed = 0;
    for (uint8_t step = 0; step < recipe->count; ++step) {
      elapsed += recipe->steps[step].seconds;
      assert(recipe->steps[step].targetDg == targets[i][step] && elapsed == ends[i][step]);
      assert(recipe->steps[step].paceSeconds == (i != 1 && targets[i][step] ? recipe->steps[step].seconds : 0));
    }
  }
  assert(strcmp(drsGuidePresets[0].steps[0].cue, "Bloom") == 0);
  assert(strcmp(drsGuidePresets[0].steps[1].cue, "Swirl gently") == 0);
  assert(strcmp(drsGuidePresets[2].steps[0].cue, "Pour in circles") == 0);
  const auto &hybrid = drsGuidePresets[4];
  DrsGuideRun run{};
  assert(drsGuideBegin(run, hybrid, 1000));
  drsGuideTick(run, hybrid, 46000);
  assert(drsGuidePaceDg(hybrid, run, 47000) == 1600);
  assert(drsGuidePaceDg(hybrid, run, 48000) == 1600);
  assert(drsGuidePaceDg(hybrid, run, 59500) == 2400);
  assert(drsGuidePaceDg(hybrid, run, 71000) == 3200);
}

void checkLegacyRecipe() {
  DrsGuideLegacyRecipe legacy{"Legacy", 160, 2, 1, {{500, 10}, {0, 30}}};
  memcpy(storedLegacyRecipe, &legacy, sizeof(legacy));
  storedLegacy = true;
  hdsDrsGuideInit();
  const auto status = hdsDrsGuideTransferStatus();
  assert(!stored && !writes && status.mode == DrsGuideMode::Free && strcmp(status.customName, "Legacy") == 0);
  assert(hdsDrsGuideSelectBrew(drsGuideCustomChoice) && drsGuideActiveRecipe == &drsGuideCustomRecipe);
  assert(drsGuideCustomRecipe.timing == DrsGuideTiming::Time && drsGuideCustomRecipe.steps[0].paceSeconds == 10);
  assert(drsGuideCustomRecipe.steps[1].paceSeconds == 0 && !drsGuideCustomRecipe.steps[0].cue[0]);
  legacy.timed = 0;
  legacy.steps[0].seconds = 0;
  memcpy(storedLegacyRecipe, &legacy, sizeof(legacy));
  hdsDrsGuideInit();
  assert(!writes && drsGuideCustomRecipe.timing == DrsGuideTiming::Weight && !drsGuideCustomRecipe.steps[0].paceSeconds);
  storedLegacy = false;
}

int main() {
  UploadTest::check(DrsGuideMode::Recipe, 1, DrsWire::Ok);
  UploadTest::check(DrsGuideMode::Recipe, 2, DrsWire::Invalid);
  UploadTest::check(DrsGuideMode::DefaultDose, 1, DrsWire::Invalid);
  checkApiSwitch();
  checkBrewStartQueue();
  checkPresetSchedules();
  checkLegacyRecipe();
  hdsDrsGuideInit();
  auto status = hdsDrsGuideTransferStatus(true);
  const auto bootId = status.bootId;
  assert(bootId && !status.id && !status.ready && status.phase == DrsGuideTransferPhase::Idle);
  assert(status.mode == DrsGuideMode::Free && !status.name[0] && !status.customName[0] && !drsGuideActiveRecipe);
  assert(!status.planCount);
  assert(!drsGuideCustomRecipe.count && !drsGuideGhost.count && !writes);
  b_wifiEnabled = false;
  drsApiBle = true;
  assert(hdsDrsGuideCanTransfer(true) && !hdsDrsGuideCanTransfer());
  uint32_t rejectedId = 0;
  DrsGuideTransferPayload incoming{};
  drsGuideTransferShared.ready = true;
  assert(!hdsDrsGuideQueueTransfer(&incoming, rejectedId));
  drsGuideTransferShared.ready = false;
  drsApiBle = false;
  assert(!hdsDrsGuideCanTransfer(true));
  for (uint8_t choice : drsGuidePresetChoices) {
    const auto *recipe = hdsDrsGuideRecipeForChoice(choice);
    assert(recipe && drsGuideRecipeValid(*recipe) && hdsDrsGuideSelectBrew(choice));
    status = hdsDrsGuideTransferStatus(true);
    assert(drsGuideActiveRecipe == recipe && drsGuideBrewChoice == choice && !status.ready && !writes);
    assert(status.mode == DrsGuideMode::Recipe && strcmp(status.name, recipe->name) == 0);
    assert(status.planDoseDg == recipe->doseDg && status.planCount == recipe->count);
    for (uint8_t i = 0; i < status.planCount; ++i) {
      assert(status.planSteps[i].targetDg == recipe->steps[i].targetDg);
      assert(status.planSteps[i].seconds == recipe->steps[i].seconds);
      assert(status.planSteps[i].paceSeconds == recipe->steps[i].paceSeconds);
    }
  }
  assert(!hdsDrsGuideSelectBrew(drsGuideCustomChoice) && !hdsDrsGuideSelectBrew(drsGuideGhostChoice));
  assert(hdsDrsGuideSelectBrew(0));
  b_wifiEnabled = true;
  hdsDrsGuideServiceTransfer();
  AsyncWebServerRequest request;
  assert(!hdsDrsGuideHttpAllowed(&request) && request.response.status == 403);
  request.origin = true;
  request.fetchSite.text = "same-site";
  assert(!hdsDrsGuideHttpAllowed(&request) && request.response.status == 403);
  request.fetchSite.text = "same-origin";
  request.originAllowed = false;
  assert(!hdsDrsGuideHttpAllowed(&request) && request.response.status == 403);
  request.originAllowed = true;
  assert(!hdsDrsGuideHttpAllowed(&request) && request.response.status == 403);
  request.hasDevice = true;
  assert(!hdsDrsGuideHttpAllowed(&request) && request.response.status == 403);
  request.device.text = "wrong-device";
  assert(!hdsDrsGuideHttpAllowed(&request) && request.response.status == 409);
  request.device.text = "test-device";
  assert(hdsDrsGuideHttpAllowed(&request));
  JsonVariant invalid{DrsGuideMode::Recipe, false};
  hdsDrsGuideReplyTransfer(&request, invalid);
  assert(request.response.status == 400 && hdsDrsGuideTransferStatus().ready);

  auto id = post(request, DrsGuideMode::Custom);
  assert(!hdsDrsGuideSelectBrew(1));
  hdsDrsGuideServiceTransfer();
  status = hdsDrsGuideTransferStatus();
  assert(status.phase == DrsGuideTransferPhase::Rejected && status.id == id && !drsGuideActiveRecipe && !writes);

  id = post(request, DrsGuideMode::Recipe);
  assert(!drsGuideCustomRecipe.count && !drsGuideGhost.count && !stored && !writes);
  assert(!hdsDrsGuideHttpAllowed(&request) && request.response.status == 409);
  hdsDrsGuideServiceTransfer();
  status = hdsDrsGuideTransferStatus();
  assert(status.bootId == bootId && status.id == id && status.phase == DrsGuideTransferPhase::Applied);
  assert(status.mode == DrsGuideMode::Recipe && strcmp(status.name, "First") == 0 && status.ready);
  assert(strcmp(status.customName, "First") == 0 && drsGuideBrewChoice == drsGuideCustomChoice);
  assert(drsGuideActiveRecipe == &drsGuideCustomRecipe && drsGuideActiveRecipe->steps[0].targetDg == 2400);
  assert(stored && writes == 1 && strcmp(storedRecipe.name, "First") == 0 && !drsGuideGhost.count);

  b_extraction = true;
  failWrite = true;
  const DrsGuideRecipe replacement{"Replacement", 180, 1, DrsGuideTiming::Weight, {{2700, 0, 0, ""}}};
  id = post(request, DrsGuideMode::Recipe, replacement);
  hdsDrsGuideServiceTransfer();
  status = hdsDrsGuideTransferStatus();
  assert(status.phase == DrsGuideTransferPhase::Rejected && status.id == id && status.mode == DrsGuideMode::Recipe);
  assert(strcmp(status.name, "First") == 0 && strcmp(status.customName, "First") == 0 && writes == 2);
  assert(drsGuideActiveRecipe == &drsGuideCustomRecipe && strcmp(storedRecipe.name, "First") == 0);
  assert(b_extraction && !exits);
  id = post(request, DrsGuideMode::Recipe);
  hdsDrsGuideServiceTransfer();
  status = hdsDrsGuideTransferStatus();
  assert(status.phase == DrsGuideTransferPhase::Applied && status.id == id && writes == 2);
  assert(!b_extraction && exits == 1 && drsGuideActiveRecipe == &drsGuideCustomRecipe);
  failWrite = false;

  for (auto *inhibit : {&b_calibration, &b_softSleep, &b_ota, &wifiReserved}) {
    const auto previousId = id;
    id = post(request, DrsGuideMode::Ghost);
    assert(id != previousId);
    *inhibit = true;
    hdsDrsGuideServiceTransfer();
    status = hdsDrsGuideTransferStatus();
    assert(status.phase == DrsGuideTransferPhase::Rejected && status.id == id && !status.ready);
    assert(drsGuideActiveRecipe == &drsGuideCustomRecipe && !drsGuideGhost.count && strcmp(status.name, "First") == 0);
    assert(!hdsDrsGuideHttpAllowed(&request) && request.response.status == 409);
    *inhibit = false;
    hdsDrsGuideServiceTransfer();
  }

  for (auto *inhibit : {&stopWatch.running, &b_menu, &charging, &b_bootTare,
                        &b_bootFreshTarePending, &b_adc_recovery_active, &b_tareByButton, &drsWebTarePending,
                        &b_weight_quick_zero, &remoteTare, &drsEspressoAwaitingDrop, &drsEspressoPrimeTarePending}) {
    b_extraction = false;
    *inhibit = true;
    assert(!hdsDrsGuideCanTransfer());
    *inhibit = false;
    id = post(request, DrsGuideMode::Free);
    b_extraction = true;
    *inhibit = true;
    hdsDrsGuideServiceTransfer();
    status = hdsDrsGuideTransferStatus();
    assert(status.phase == DrsGuideTransferPhase::Rejected && status.id == id && !status.ready);
    assert(b_extraction && exits == 1 && drsGuideActiveRecipe == &drsGuideCustomRecipe);
    *inhibit = false;
    hdsDrsGuideServiceTransfer();
  }
  for (auto phase : {DrsRecipeStart::Requested, DrsRecipeStart::AwaitingTare, DrsRecipeStart::AwaitingWater}) {
    id = post(request, DrsGuideMode::Free);
    drsRecipeStart = phase;
    hdsDrsGuideServiceTransfer();
    status = hdsDrsGuideTransferStatus();
    assert(status.phase == DrsGuideTransferPhase::Rejected && status.id == id && !status.ready);
    assert(b_extraction && exits == 1 && drsRecipeStart == phase);
    drsRecipeStart = DrsRecipeStart::Idle;
    hdsDrsGuideServiceTransfer();
  }

  const auto beforeGhostRevision = drsGuideRevision;
  id = post(request, DrsGuideMode::Ghost);
  assert(drsGuideRevision == beforeGhostRevision);
  hdsDrsGuideServiceTransfer();
  assert(drsGuideRevision == beforeGhostRevision + 1);
  status = hdsDrsGuideTransferStatus(true);
  assert(status.phase == DrsGuideTransferPhase::Applied && status.mode == DrsGuideMode::Ghost && status.id == id);
  assert(!status.planCount);
  assert(!drsGuideActiveRecipe && drsGuideGhost.count == 2 && drsGuideGhost.weightsDg[1] == 80);
  assert(!b_extraction && exits == 2);
  b_extraction = true;
  assert(hdsDrsGuideCanTransfer());
  id = post(request, DrsGuideMode::Free);
  hdsDrsGuideServiceTransfer();
  assert(drsGuideRevision == beforeGhostRevision + 2);
  status = hdsDrsGuideTransferStatus();
  assert(status.phase == DrsGuideTransferPhase::Applied && status.mode == DrsGuideMode::Free && status.id == id);
  assert(!status.name[0] && !drsGuideActiveRecipe && !drsGuideGhost.count && drsGuideRun.phase == DrsGuidePhase::Idle);
  assert(strcmp(status.customName, "First") == 0 && writes == 2 && !b_extraction && exits == 3);

  b_extraction = true;
  assert(hdsDrsGuideCanTransfer());
  id = post(request, DrsGuideMode::Free);
  hdsDrsGuideServiceTransfer();
  status = hdsDrsGuideTransferStatus();
  assert(status.phase == DrsGuideTransferPhase::Applied && status.id == id && !b_extraction && exits == 4 && writes == 2);

  hdsDrsGuideInit();
  status = hdsDrsGuideTransferStatus();
  assert(status.bootId && status.bootId != bootId && !status.id && status.mode == DrsGuideMode::Free);
  assert(!drsGuideActiveRecipe && strcmp(status.customName, "First") == 0 && writes == 2);
  hdsDrsGuideServiceTransfer();
  id = post(request, DrsGuideMode::Custom);
  hdsDrsGuideServiceTransfer();
  status = hdsDrsGuideTransferStatus();
  assert(status.phase == DrsGuideTransferPhase::Applied && status.mode == DrsGuideMode::Recipe && status.id == id);
  assert(drsGuideActiveRecipe == &drsGuideCustomRecipe && writes == 2);
  assert(hdsDrsGuideSelectBrew(2));
  status = hdsDrsGuideTransferStatus();
  assert(!status.id && status.phase == DrsGuideTransferPhase::Idle && strcmp(status.name, "Kasuya 4:6") == 0);
  assert(strcmp(status.customName, "First") == 0 && writes == 2);

  for (uint8_t choice : drsGuidePresetChoices) {
    const auto &preset = drsGuidePresets[drsGuidePresetIndex(choice)];
    id = post(request, DrsGuideMode::Recipe, preset);
    hdsDrsGuideServiceTransfer();
    status = hdsDrsGuideTransferStatus();
    assert(status.phase == DrsGuideTransferPhase::Applied && status.id == id && writes == 2);
    assert(drsGuideBrewChoice == choice && drsGuideActiveRecipe == &preset && strcmp(status.customName, "First") == 0);
  }
  auto edited = drsGuidePresets[0];
  edited.steps[0].paceSeconds = 8;
  id = post(request, DrsGuideMode::Recipe, edited);
  hdsDrsGuideServiceTransfer();
  status = hdsDrsGuideTransferStatus(true);
  assert(status.phase == DrsGuideTransferPhase::Applied && status.id == id && writes == 3);
  assert(drsGuideBrewChoice == drsGuideCustomChoice && storedRecipe.steps[0].paceSeconds == 8);
  assert(strcmp(status.name, edited.name) == 0 && strcmp(status.customName, edited.name) == 0);
  assert(status.planCount == edited.count && status.planSteps[0].paceSeconds == 8);
  strcpy(edited.steps[0].cue, "Steady bloom");
  id = post(request, DrsGuideMode::Recipe, edited);
  hdsDrsGuideServiceTransfer();
  assert(hdsDrsGuideTransferStatus().phase == DrsGuideTransferPhase::Applied && writes == 4);
  assert(drsGuideActiveRecipe == &drsGuideCustomRecipe && strcmp(drsGuideActiveRecipe->steps[0].cue, "Steady bloom") == 0);
  storedLegacy = true;
  hdsDrsGuideInit();
  b_wifiEnabled = false;
  assert(hdsDrsGuideSelectBrew(1) && drsGuideActiveRecipe->steps[0].seconds == 10);
  assert(hdsDrsGuideSelectBrew(drsGuideCustomChoice) && drsGuideActiveRecipe->steps[0].paceSeconds == 8 && writes == 4);
  assert(strcmp(drsGuideActiveRecipe->steps[0].cue, "Steady bloom") == 0);
  b_wifiEnabled = true;
  checkDoseUpdates(request);

  activeIntegration = IntegrationMode::None;
  hdsDrsGuideServiceTransfer();
  assert(!hdsDrsGuideHttpAllowed(&request) && request.response.status == 409);
  request.verb = HTTP_GET;
  request.hasDevice = false;
  request.origin = false;
  assert(hdsDrsGuideHttpAllowed(&request));
}
'''


def main():
    compiler = shutil.which("g++") or shutil.which("clang++")
    assert compiler, "g++ or clang++ is required"
    header = (ROOT / "include/parameter.h").read_text(encoding="utf-8")
    globals_ = header.split('#include "hds_drs_guide_transfer_types.h"\n', 1)[1].split("enum class DrsShotPhase", 1)[0]
    globals_ += "\n".join(line for line in header.splitlines() if line.startswith(("enum class DrsRecipeStart", "DrsRecipeStart drsRecipeStart")))
    routes = (ROOT / "include/hds_drs_guide_http.h").read_text(encoding="utf-8")
    start = routes.index("inline bool hdsDrsGuideHttpAllowed")
    end = routes.index("inline void hdsDrsGuideRegisterRoutes")
    registration = routes[end:]
    middleware = (ROOT / "include/webserver.h").read_text(encoding="utf-8")
    assert "server.on(AsyncURIMatcher::exact(drsGuideConfigPath), HTTP_GET," in registration
    assert "AsyncCallbackJsonWebHandler(AsyncURIMatcher::exact(drsGuideConfigPath)," in registration
    assert 'response["idle_recipe_switch"] = true;' in registration
    assert 'response["recipe_steps"] = drsGuideRecipeStepsVersion;' in registration
    assert 'hdsDrsGuideTransferStatus(true)' in registration
    assert 'response["recipe_plan"] = nullptr;' in registration
    assert 'step["pace_s"] = source.paceSeconds;' in registration
    assert 'response["default_doses_dg"].to<JsonObject>()' in registration
    assert 'response["dose_update"].to<JsonObject>()' in registration
    assert "url == drsGuideConfigPath && !hdsDrsGuideHttpAllowed(request)" in middleware
    websocket = (ROOT / "include/websocket.h").read_text(encoding="utf-8")
    handler = websocket.split('websocketEqualsIgnoreCase(action, "brew start")', 1)[1].split('} else if', 1)[0]
    assert 'wsQueueDrsBrewStart()' in handler and '"ok"' not in handler
    pending = header[header.index("const uint32_t WSP_DISPLAY_ON"):header.index("std::mutex otaDispatchMutex;")]
    for signature in ("inline void remoteReplacePending(uint32_t setBits, uint32_t clearBits)",
                      "inline void remoteRestoreDeferredPendingLocked(uint32_t deferredMask,\n                                               unsigned long resetAt)",
                      "inline DrsWire::EspressoProfile wsDrsProfile(std::string_view args)",
                      "inline bool wsQueueDrsBrewStart(DrsWire::EspressoProfile profile = DrsWire::EspressoProfile())"):
        pending += signature + " {" + body(websocket, signature) + "}\n"
    drs = (ROOT / "include/hds_drs.h").read_text(encoding="utf-8")
    storage = (ROOT / "include/hds_drs_storage.h").read_text(encoding="utf-8")
    dose_setter = ""
    for file, signature in ((storage, "inline bool hdsDrsDoseValid(float dose)"),
                            (drs, "inline bool hdsDrsSetModeDose(int mode, float updated)")):
        dose_setter += signature + " {" + body(file, signature) + "}\n"
    source = HARNESS.replace("PARAMETER_GLOBALS", globals_).replace("HTTP_HANDLERS", routes[start:end])
    ble = (ROOT / "include/hds_drs_ble.h").read_text(encoding="utf-8")
    reader = ble[ble.index("struct DrsJsonReader"):ble.index("template<typename Apply>")]
    upload = ble[ble.index("inline DrsWire::Error drsApplyUpload"):ble.index("inline DrsWire::Error drsHandlePacket")]
    source = source.replace("BLE_UPLOAD", reader + upload)
    menu = (ROOT / "include/menu.h").read_text(encoding="utf-8")
    source = source.replace("API_SWITCH", "void toggleDrsApi() {" + body(menu, "void toggleDrsApi()") + "}")
    source = source.replace("WS_CONTROL", pending).replace("DOSE_SETTER", dose_setter)
    dispatch = body(websocket, "void processWsPendingCmds()")
    response = dispatch.split("#if HDS_ENABLE_HDS_DRS && HDS_FEATURE_WEBSOCKET", 1)[1].split("#endif", 1)[0]
    source = source.replace("WS_BREW_RESPONSE", response)
    with tempfile.TemporaryDirectory(prefix="hds-drs-guide-") as temporary:
        cpp = Path(temporary) / "transfer.cpp"
        binary = cpp.with_suffix(".exe" if os.name == "nt" else "")
        (Path(temporary) / "esp_random.h").write_text(
            "inline uint32_t esp_random() { static uint32_t next = 6000; return ++next; }\n", encoding="utf-8"
        )
        cpp.write_text(source, encoding="utf-8")
        subprocess.run([compiler, "-std=c++17", "-Wall", "-Wextra", "-Werror", "-I", temporary,
                        "-I", str(ROOT / "include"), str(cpp), "-o", str(binary)], check=True)
        subprocess.run([str(binary)], check=True)
    print("DRS exact routes, idle transfer, recipe persistence, default dose, and brew queue passed")


if __name__ == "__main__":
    main()
