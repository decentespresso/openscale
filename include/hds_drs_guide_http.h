#ifndef HDS_DRS_GUIDE_HTTP_H
#define HDS_DRS_GUIDE_HTTP_H

#include "hds_drs_guide_transfer.h"
#include "wifi_setup_routes.h"
#include <new>

constexpr const char *drsGuideConfigPath = "/api/drs/brew-config";
constexpr uint8_t drsGuideConfigVersion = 2;
constexpr uint8_t drsGuideRecipeStepsVersion = 2;
constexpr size_t drsGuideConfigMaxBytes = 4096;

inline bool hdsDrsGuideJsonInt(JsonVariantConst input, int32_t minimum, int32_t maximum, int32_t &value) {
  if (!input.is<int32_t>()) return false;
  value = input.as<int32_t>();
  return value >= minimum && value <= maximum;
}

inline bool hdsDrsGuideTrimSpace(char c) {
  return c == ' ' || (c >= '\t' && c <= '\r');
}

template <size_t Size>
inline bool hdsDrsGuideJsonText(JsonVariantConst input, char (&target)[Size]) {
  if (!input.is<const char *>()) return false;
  const auto text = input.as<JsonString>();
  const char *first = text.c_str();
  const char *end = first + text.size();
  while (first != end && hdsDrsGuideTrimSpace(*first)) ++first;
  while (first != end && hdsDrsGuideTrimSpace(*(end - 1))) --end;
  const size_t size = end - first;
  if (size >= Size) return false;
  for (size_t i = 0; i < size; ++i) {
    if (first[i] < ' ' || first[i] > '~') return false;
    target[i] = first[i];
  }
  target[size] = '\0';
  return true;
}

inline bool hdsDrsGuideParseRecipe(JsonVariantConst input, DrsGuideRecipe &recipe) {
  const auto object = input.as<JsonObjectConst>();
  const auto steps = object["steps"].as<JsonArrayConst>();
  const auto timing = object["timing"].as<JsonString>();
  int32_t dose;
  if (!hdsDrsGuideJsonText(object["name"], recipe.name) ||
      !hdsDrsGuideJsonInt(object["dose_dg"], 1, drsGuideMaxDoseDg, dose) ||
      steps.size() == 0 || steps.size() > drsGuideMaxSteps) return false;
  if (timing == JsonString("weight")) recipe.timing = DrsGuideTiming::Weight;
  else if (timing == JsonString("time")) recipe.timing = DrsGuideTiming::Time;
  else if (timing == JsonString("mixed")) recipe.timing = DrsGuideTiming::Mixed;
  else return false;
  recipe.doseDg = static_cast<uint16_t>(dose);
  recipe.count = static_cast<uint8_t>(steps.size());
  uint8_t index = 0;
  for (JsonVariantConst step : steps) {
    int32_t target, seconds;
    if (!hdsDrsGuideJsonInt(step["target_dg"], 0, drsGuideMaxTargetDg, target) ||
        !hdsDrsGuideJsonInt(step["seconds"], 0, drsGuideMaxSeconds, seconds)) return false;
    const JsonVariantConst pace = step["pace_s"];
    const JsonVariantConst cue = step["cue"];
    int32_t paceSeconds = target ? seconds : 0;
    if (!pace.isUnbound() && !hdsDrsGuideJsonInt(pace, 0, drsGuideMaxSeconds, paceSeconds)) return false;
    DrsGuideStep parsed{static_cast<uint16_t>(target), static_cast<uint16_t>(seconds), static_cast<uint16_t>(paceSeconds), ""};
    if (!cue.isUnbound() && !hdsDrsGuideJsonText(cue, parsed.cue)) return false;
    recipe.steps[index++] = parsed;
  }
  return drsGuideRecipeValid(recipe);
}

inline bool hdsDrsGuideParseGhost(JsonVariantConst input, DrsGuideGhost &ghost) {
  const auto object = input.as<JsonObjectConst>();
  const auto weights = object["weights_dg"].as<JsonArrayConst>();
  int32_t start;
  if (!hdsDrsGuideJsonText(object["name"], ghost.name) ||
      !hdsDrsGuideJsonInt(object["start_s"], 0, drsGuideMaxSeconds, start) ||
      weights.size() < 2 || weights.size() > drsGuideMaxGhostPoints) return false;
  ghost.startSeconds = static_cast<uint16_t>(start);
  ghost.count = static_cast<uint16_t>(weights.size());
  uint16_t index = 0;
  for (JsonVariantConst sample : weights) {
    int32_t weight;
    if (!hdsDrsGuideJsonInt(sample, drsGuideMinGhostWeightDg, drsGuideMaxGhostWeightDg, weight)) return false;
    ghost.weightsDg[index++] = static_cast<int16_t>(weight);
  }
  return drsGuideGhostValid(ghost);
}

inline bool hdsDrsGuideParseTransfer(JsonVariantConst input, DrsGuideTransferPayload &payload) {
  const auto object = input.as<JsonObjectConst>();
  int32_t version;
  if (!hdsDrsGuideJsonInt(object["version"], drsGuideConfigVersion, drsGuideConfigVersion, version)) return false;
  const auto mode = object["mode"].as<JsonString>();
  if (mode == JsonString("recipe")) {
    payload.mode = DrsGuideMode::Recipe;
    return object.size() == 3 && hdsDrsGuideParseRecipe(object["recipe"], payload.recipe);
  }
  if (mode == JsonString("ghost")) {
    payload.mode = DrsGuideMode::Ghost;
    return object.size() == 3 && hdsDrsGuideParseGhost(object["ghost"], payload.ghost);
  }
  if (mode == JsonString("custom")) {
    payload.mode = DrsGuideMode::Custom;
    return object.size() == 2;
  }
  if (mode == JsonString("default_dose")) {
    const auto method = object["method"].as<JsonString>();
    const bool espresso = method == JsonString("espresso");
    int32_t dose;
    if (object.size() != 4 || !(espresso || method == JsonString("pour")) ||
        !hdsDrsGuideJsonInt(object["dose_dg"], 10, 1000, dose) || dose % 5) return false;
    payload.mode = DrsGuideMode::DefaultDose;
    payload.doseMethod = espresso;
    payload.doseDg = static_cast<uint16_t>(dose);
    return true;
  }
  payload.mode = DrsGuideMode::Free;
  return mode == JsonString("free") && object.size() == 2;
}

inline const char *hdsDrsGuideModeName(DrsGuideMode mode) {
  switch (mode) {
    case DrsGuideMode::Custom:
    case DrsGuideMode::Recipe: return "recipe";
    case DrsGuideMode::Ghost: return "ghost";
    default: return "free";
  }
}

inline const char *hdsDrsGuideTransferPhaseName(DrsGuideTransferPhase phase) {
  switch (phase) {
    case DrsGuideTransferPhase::Pending: return "pending";
    case DrsGuideTransferPhase::Applied: return "applied";
    case DrsGuideTransferPhase::Rejected: return "rejected";
    default: return "idle";
  }
}

inline bool hdsDrsGuideHttpAllowed(AsyncWebServerRequest *request) {
  const bool post = request->method() == HTTP_POST;
  const auto *fetchSite = request->getHeader("Sec-Fetch-Site");
  if ((post && !request->hasHeader("Origin")) ||
      (fetchSite && fetchSite->value() != "same-origin" && fetchSite->value() != "none") ||
      !wifiRequestOriginAllowed(request)) {
    request->send(403, "application/json", "{\"error\":\"origin_denied\"}");
    return false;
  }
  const auto *deviceId = request->getHeader("X-HDS-Device-ID");
  if (post && (!deviceId || !deviceId->value().length())) {
    request->send(403, "application/json", "{\"error\":\"device_id_required\"}");
    return false;
  }
  if (!wifiRequestDeviceAllowed(request)) return false;
  if (post && (b_ota || wifiSetupBusy() || !hdsDrsGuideTransferStatus().ready)) {
    request->send(409, "application/json", "{\"error\":\"transfer_not_ready\"}");
    return false;
  }
  return true;
}

inline void hdsDrsGuideReplyTransfer(AsyncWebServerRequest *request, JsonVariant &input) {
  if (!hdsDrsGuideTransferStatus().ready || b_ota || wifiSetupBusy()) {
    request->send(409, "application/json", "{\"error\":\"transfer_not_ready\"}");
    return;
  }
  auto *payload = new (std::nothrow) DrsGuideTransferPayload{};
  if (!payload) {
    request->send(503, "application/json", "{\"error\":\"low_memory\"}");
    return;
  }
  if (!hdsDrsGuideParseTransfer(input, *payload)) {
    delete payload;
    request->send(400, "application/json", "{\"error\":\"brew_config_invalid\"}");
    return;
  }
  uint32_t id;
  if (b_ota || wifiSetupBusy() || !hdsDrsGuideQueueTransfer(payload, id)) {
    delete payload;
    request->send(409, "application/json", "{\"error\":\"transfer_not_ready\"}");
    return;
  }
  char body[24];
  snprintf(body, sizeof(body), "{\"id\":%lu}", static_cast<unsigned long>(id));
  auto *response = request->beginResponse(202, "application/json", body);
  response->addHeader("Cache-Control", "no-store");
  request->send(response);
}

inline void hdsDrsGuideRegisterRoutes(AsyncWebServer &server) {
  server.on(AsyncURIMatcher::exact(drsGuideConfigPath), HTTP_GET, [](AsyncWebServerRequest *request) {
    const auto status = hdsDrsGuideTransferStatus(true);
    JsonDocument response;
    response["version"] = drsGuideConfigVersion;
    response["recipe_steps"] = drsGuideRecipeStepsVersion;
    response["device_id"] = wifiSetupDeviceId();
    response["boot_id"] = status.bootId;
    response["ready"] = status.ready && !b_ota && !wifiSetupBusy();
    response["idle_recipe_switch"] = true;
    response["mode"] = hdsDrsGuideModeName(status.mode);
    response["name"] = status.name[0] ? status.name : nullptr;
    response["custom_recipe"] = status.customName[0] ? status.customName : nullptr;
    response["state"] = hdsDrsGuideTransferPhaseName(status.phase);
    response["id"] = status.id;
    JsonObject defaultDoses = response["default_doses_dg"].to<JsonObject>();
    defaultDoses["pour"] = status.pourDoseDg;
    defaultDoses["espresso"] = status.espressoDoseDg;
    JsonObject doseUpdate = response["dose_update"].to<JsonObject>();
    doseUpdate["id"] = status.doseUpdateId;
    doseUpdate["state"] = hdsDrsGuideTransferPhaseName(status.doseUpdatePhase);
    if (status.planCount) {
      JsonObject recipePlan = response["recipe_plan"].to<JsonObject>();
      recipePlan["name"] = status.name;
      recipePlan["dose_dg"] = status.planDoseDg;
      JsonArray steps = recipePlan["steps"].to<JsonArray>();
      for (uint8_t i = 0; i < status.planCount; ++i) {
        const auto &source = status.planSteps[i];
        JsonObject step = steps.add<JsonObject>();
        step["target_dg"] = source.targetDg;
        step["seconds"] = source.seconds;
        step["pace_s"] = source.paceSeconds;
      }
    } else response["recipe_plan"] = nullptr;
    if (response.overflowed()) {
      request->send(503, "application/json", "{\"error\":\"low_memory\"}");
      return;
    }
    wifiSendJson(request, 200, response);
  });
  auto *handler = new AsyncCallbackJsonWebHandler(AsyncURIMatcher::exact(drsGuideConfigPath), hdsDrsGuideReplyTransfer);
  handler->setMethod(HTTP_POST);
  handler->setMaxContentLength(drsGuideConfigMaxBytes);
  server.addHandler(handler);
}

#endif
