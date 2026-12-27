#ifndef WIFI_SETUP_ROUTES_H
#define WIFI_SETUP_ROUTES_H

#include "wifi_setup.h"
#include "wifi_setup_response.h"

static String wifiSetupDeviceId() {
  char id[13];
  snprintf(id, sizeof(id), "%012llx", (unsigned long long)ESP.getEfuseMac());
  return String(id);
}

static bool wifiRequestOriginAllowed(AsyncWebServerRequest *request) {
  if (request->hasHeader("Sec-Fetch-Site") &&
      request->getHeader("Sec-Fetch-Site")->value() == "cross-site") return false;
  if (!request->hasHeader("Origin")) return true;
  String host = request->host();
  host.toLowerCase();
  if (host.endsWith(":80")) host.remove(host.length() - 3);
  const WifiSetupStatus status = wifiReadSetupStatus();
  const String name = wifiDeviceName();
  const bool configuredHost = host == name || host == name + ".local";
#if HDS_FEATURE_MDNS
  const String effectiveName = status.mdnsHostname;
  const bool effectiveHost = effectiveName.length() != 0 &&
                             (host == effectiveName || host == effectiveName + ".local");
#else
  const bool effectiveHost = false;
#endif
  if (!configuredHost && !effectiveHost && host != status.ip) return false;
  String origin = request->getHeader("Origin")->value();
  origin.toLowerCase();
  if (origin.endsWith(":80")) origin.remove(origin.length() - 3);
  return origin == "http://" + host;
}

static bool wifiRequestDeviceAllowed(AsyncWebServerRequest *request) {
  if (!request->hasHeader("X-HDS-Device-ID") ||
      request->getHeader("X-HDS-Device-ID")->value() == wifiSetupDeviceId()) return true;
  request->send(409, "application/json", "{\"error\":\"wifi_device_mismatch\"}");
  return false;
}

static void wifiSendJson(AsyncWebServerRequest *request, int code, const JsonDocument &json) {
  auto *response = WifiSetupResponse::makeJson(code, json);
  if (response) request->send(response);
  else request->send(503, "application/json", "{\"error\":\"response_unavailable\"}");
}

static bool parseWifiSetupCredentials(JsonVariant &json, WifiCredentials &credentials,
                                      bool &reset) {
  JsonObject object = json.as<JsonObject>();
  if (object.isNull() || !object["ssid"].is<const char *>() ||
      (!object["pass"].isNull() && !object["pass"].is<const char *>()) ||
      (!object["scanned"].isNull() && !object["scanned"].is<bool>()) ||
      (!object["preserve_edges"].isNull() && !object["preserve_edges"].is<bool>()) ||
      (!object["test_only"].isNull() && !object["test_only"].is<bool>())) return false;
  const JsonString ssid = object["ssid"].as<JsonString>();
  const JsonString pass = object["pass"].as<JsonString>();
  const char *password = pass.c_str() != nullptr ? pass.c_str() : "";
  const bool scanned = object["scanned"] | false;
  const bool preserveEdges = object["preserve_edges"] | false;
  if (scanned && !wifiScannedSsid(ssid.c_str(), ssid.size())) return false;
  reset = ssid.size() == 0 && pass.size() == 0;
  return reset || wifiNormalizeCredentials(ssid.c_str(), ssid.size(), password,
                                           pass.size(), credentials, !scanned && !preserveEdges);
}

static void wifiSendAccepted(AsyncWebServerRequest *request, uint32_t id,
                             const char *ssid, bool testOnly = false) {
  JsonDocument response;
  response["operation_id"] = id;
  response["device_id"] = wifiSetupDeviceId();
  response["state"] = "queued";
  response["ssid"] = ssid;
  response["mdns_name"] = wifiDeviceName();
  response["mdns_available"] = HDS_FEATURE_MDNS != 0;
  response["restarting"] = false;
  response["test_only"] = testOnly;
  wifiSendJson(request, 202, response);
}

void registerWifiSetupRoutes(AsyncWebServer &server) {
  server.on("/setup/wifi/continue", HTTP_GET, [](AsyncWebServerRequest *request) {
    if (!request->hasParam("wifi_device") ||
        request->getParam("wifi_device")->value() != wifiSetupDeviceId()) {
      request->send(409, "text/plain", "This address reached a different scale. The WiFi result is not confirmed. Open the IP address shown on the original scale.");
      return;
    }
    String location = "/?wifi_device=" + wifiSetupDeviceId();
    if (request->hasParam("wifi_attempt")) {
      const String attempt = request->getParam("wifi_attempt")->value();
      const uint32_t id = strtoul(attempt.c_str(), nullptr, 10);
      if (id == 0 || String(id) != attempt || id != wifiReadSetupStatus().operationId) {
        request->send(409, "text/plain", "This WiFi request is no longer current. Its result is not confirmed.");
        return;
      }
      location += "&wifi_attempt=" + attempt;
    }
    AsyncWebServerResponse *response = request->beginResponse(302, "text/plain", "");
    response->addHeader("Location", location);
    response->addHeader("Cache-Control", "no-store");
    request->send(response);
  });
  auto *handler = new AsyncCallbackJsonWebHandler(
      "/setup/wifi", [](AsyncWebServerRequest *request, JsonVariant &json) {
        if (!wifiRequestOriginAllowed(request)) {
          request->send(403, "application/json", "{\"error\":\"origin_denied\"}");
          return;
        }
        if (!wifiRequestDeviceAllowed(request)) return;
        WifiCredentials credentials;
        bool reset = false;
        if (!parseWifiSetupCredentials(json, credentials, reset)) {
          request->send(400, "application/json", "{\"error\":\"wifi_credentials_invalid\"}");
          return;
        }
        uint32_t id;
        const bool testOnly = !reset && (json["test_only"] | false);
        const WifiSetupCommand command = reset ? WifiSetupCommand::Reset :
                                         testOnly ? WifiSetupCommand::Test : WifiSetupCommand::Switch;
        if (!wifiQueueSetup(command, credentials, id)) {
          request->send(409, "application/json", "{\"error\":\"wifi_busy\"}");
          return;
        }
        wifiSendAccepted(request, id, credentials.ssid, testOnly);
      });
  handler->setMethod(HTTP_POST);
  handler->setMaxContentLength(1024);

  auto *activation = new AsyncCallbackJsonWebHandler(
      "/setup/wifi/activate", [](AsyncWebServerRequest *request, JsonVariant &json) {
        if (!wifiRequestOriginAllowed(request)) {
          request->send(403, "application/json", "{\"error\":\"origin_denied\"}");
          return;
        }
        if (!wifiRequestDeviceAllowed(request)) return;
        if (!json["operation_id"].is<uint32_t>() || json["operation_id"].as<uint32_t>() == 0) {
          request->send(400, "application/json", "{\"error\":\"wifi_operation_invalid\"}");
          return;
        }
        const uint32_t id = json["operation_id"].as<uint32_t>();
        const WifiSetupStatus status = wifiReadSetupStatus();
        if (!wifiQueueActivation(id)) {
          request->send(409, "application/json", "{\"error\":\"wifi_operation_not_ready\"}");
          return;
        }
        wifiSendAccepted(request, id, status.requestedSsid);
      });
  activation->setMethod(HTTP_POST);
  activation->setMaxContentLength(128);
  server.addHandler(activation);

  server.on("/setup/wifi/scan", HTTP_POST, [](AsyncWebServerRequest *request) {
    if (!wifiRequestOriginAllowed(request)) {
      request->send(403, "application/json", "{\"error\":\"origin_denied\"}");
      return;
    }
    if (!wifiRequestDeviceAllowed(request)) return;
    uint32_t id;
    if (!wifiQueueSetup(WifiSetupCommand::Scan, {}, id)) {
      request->send(409, "application/json", "{\"error\":\"wifi_busy\"}");
      return;
    }
    wifiSendAccepted(request, id, "");
  });

  server.on("/setup/wifi/scan", HTTP_GET, [](AsyncWebServerRequest *request) {
    const WifiScanResult scan = wifiReadScanResult();
    JsonDocument response;
    response["device_id"] = wifiSetupDeviceId();
    response["state"] = scan.state == WifiScanState::Running ? "scanning" :
                        scan.state == WifiScanState::Complete ? "complete" :
                        scan.state == WifiScanState::Failed ? "failed" : "idle";
    JsonArray networks = response["networks"].to<JsonArray>();
    for (uint8_t index = 0; index < scan.count; ++index) {
      JsonObject network = networks.add<JsonObject>();
      network["ssid"] = scan.networks[index].ssid;
      network["rssi"] = scan.networks[index].rssi;
      network["secure"] = scan.networks[index].secure;
    }
    wifiSendJson(request, 200, response);
  });

  server.on("/setup/wifi/status", HTTP_GET, [](AsyncWebServerRequest *request) {
    const WifiSetupStatus status = wifiReadSetupStatus();
    JsonDocument response;
    response["operation_id"] = status.operationId;
    response["device_id"] = wifiSetupDeviceId();
    response["state"] = wifiSetupPhaseName(status.phase);
    response["error"] = wifiSetupErrorName(status.error);
    response["requested_ssid"] = status.requestedSsid;
    response["ssid"] = status.ssid;
    response["ip"] = status.ip;
    response["tested_ip"] = status.testedIp;
    response["connected"] = status.connected;
    response["access_point"] = status.accessPoint;
    response["credentials_saved"] = status.credentialsSaved;
    response["busy"] = wifiSetupBusy();
    response["mdns_name"] = wifiDeviceName();
    response["mdns_available"] = HDS_FEATURE_MDNS != 0;
    wifiSendJson(request, 200, response);
  });
  server.addHandler(handler);
}

#endif
