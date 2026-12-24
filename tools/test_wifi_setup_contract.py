from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


def read(path):
    return (ROOT / path).read_text(encoding="utf-8")


def main():
    routes = read("include/wifi_setup_routes.h")
    worker = read("src/wifi_setup_control.cpp")
    radio = read("src/wifi_setup.cpp")
    settings = read("src/wifi_settings.cpp")
    script = read("include/wifi_setup_page.h")
    index = read("plugins/default-web-apps/assets/index.html")
    globals_source = read("include/parameter.h")
    server = read("include/webserver.h")
    pull_ota = read("include/pull_ota.h")
    assert '"wifi": ("HDS_FEATURE_WIFI", ("webserver",)' in read("tools/configure_custom_build.py")
    assert "HDS_FEATURE_WIFI requires HDS_FEATURE_WEBSERVER" in read("include/hds_features.h")
    assert "wifi_config_server.h" not in read("src/hds.ino")
    for path in ("/setup/wifi", "/setup/wifi/status", "/setup/wifi/scan", "/setup/wifi/continue", "/setup/wifi/activate"):
        assert f'"{path}"' in routes, path
    assert "wifiSendJson(request, 202, response)" in routes
    assert 'response["restarting"] = false' in routes
    assert routes.count('response["device_id"] = wifiSetupDeviceId();') == 3
    assert routes.count('if (!wifiRequestDeviceAllowed(request)) return;') == 3
    assert 'if (!wifiRequestDeviceAllowed(request)) return;' in server
    assert 'request->getHeader("X-HDS-Device-ID")->value() == wifiSetupDeviceId()' in routes
    assert 'request->getParam("wifi_device")->value() != wifiSetupDeviceId()' in routes
    assert "remoteQueueResetAt" not in routes
    assert "saveCredentials" not in routes
    assert "wifiNormalizeCredentials" in routes
    assert "ssid.size() == 0 && pass.size() == 0" in routes
    assert "wifiRequestOriginAllowed(request)" in routes
    assert "origin == \"http://\" + host" in routes
    assert 'request->getHeader("Sec-Fetch-Site")->value() == "cross-site"' in routes
    assert 'response["pass"]' not in routes
    assert 'response["password"]' not in routes
    for field in ("wifiPendingRequest", "wifiSetupStatus", "wifiScanResult"):
        assert f"volatile " in globals_source[:globals_source.index(field)]
        assert field in worker
    assert "portENTER_CRITICAL(&wifiSetupMux)" in worker
    assert "wifiGotIpGeneration != wifiSetupRuntime.ipBaseline" in worker
    assert "WiFi.SSID() == ssid" in worker
    assert "connectionGeneration = wifiDisconnectGeneration + wifiGotIpGeneration" in worker
    assert "!wifiOperationReserved && !b_ota && !wifiWorkerStopRequested" in worker
    assert "memcpy((void *)&wifiPendingRequest, &empty, sizeof(empty))" in worker
    assert "request.command != WifiSetupCommand::Scan) wifiSetupRuntime.recoveryApAt = 0" not in worker
    assert "!wifiSetupBusy() && millis() - wifiSetupRuntime.recoveryApAt >= 600000" in worker
    assert "wifiExecuteSwitchAction(wifiSetupRuntime.change.restore(now, wifiSetupRuntime.change.error))" in worker
    assert "scanned && !wifiScannedSsid(ssid.c_str(), ssid.size())" in routes
    assert 'object["scanned"].is<bool>()' in routes
    assert 'object["preserve_edges"].is<bool>()' in routes
    assert "pass.size(), credentials, !scanned && !preserveEdges" in routes
    assert 'if (url == "/ota/start" || url == "/ota/littlefs/start")' in server
    assert "(wifiSetupBusy() || b_ota)" in server
    assert 'url == "/setup/wifi/scan" && request->method() == HTTP_POST' in server
    assert "if (!wifiReserveExternalOperation())" in server
    assert "if (!wifiReserveExternalOperation())" in pull_ota
    assert "wifiReleaseExternalOperation();" in pull_ota
    assert "if (action == WifiSwitchAction::Save)" in worker
    assert worker.index("if (action == WifiSwitchAction::Save)") < worker.index(
        "params.saveCredentials(wifiSetupRuntime.candidate)"
    )
    assert "xTaskGetCurrentTaskHandle() != wifiWorkerTask" in radio
    assert "xSemaphoreTake(wifiRadioMutex, portMAX_DELAY)" in radio
    assert "wifiCancelSetup();" in radio
    assert "WiFi.setSleep(false)" not in radio
    startup = radio[radio.index("void setupWifi()"):radio.index("static void wifiReconnectSavedNetwork(")]
    assert startup.index("WiFi.persistent(false)") < startup.index("WiFi.config(")
    assert startup.index("WiFi.setHostname(") < startup.index("WiFi.config(")
    assert "wifiSetupRuntime.stationRetry.start(millis(), mode)" in radio
    assert "wifiSetupRuntime.stationRetry = {}" in radio[radio.index("void setupAP()"):radio.index("void wifiStartStation(")]
    assert "wifiSetupRuntime.stationRetry = {}" in radio[radio.index("void stopWifi()"):radio.index("void onWifiEvent(")]
    assert 'putString(wifiSSIDKey, record.ssid)' in settings
    assert 'putString(wifiPassKey, record.pass)' in settings
    assert 'putBytes("credentials", &record, sizeof(record))' in settings
    assert 'memcmp(&record, &stored, sizeof(record)) == 0' in settings
    save = settings[settings.index("bool WiFiParams::saveCredentials("):]
    assert save.index("wifiWriteCredentialRecord(preferences, record)") < save.index("credentials = record")
    assert "preferences.clear()" not in settings
    assert "return ssidRemoved && passRemoved && wifiLegacyCredentialsMatch" in settings
    assert "wifiCredentialKeyMissing(wifiSSIDKey) && wifiCredentialKeyMissing(wifiPassKey)" in settings
    assert "nvs_find_key(handle, key, nullptr)" in settings
    assert "return result == ESP_ERR_NVS_NOT_FOUND;" in settings
    assert "WiFiParams::prepareLegacyDowngrade()" in settings
    assert 'preferences.remove("credentials") && wifiCredentialKeyMissing("credentials")' in settings
    for element in ("wifi-form", "wifi-networks", "wifi-scan-button", "show-password",
                    "wifi-scan-progress", "wifi-reset-dialog", "wifi-network-dialog", "wifi-network-target", "wifi-network-address", "wifi-check-result", "wifi-open-scale"):
        assert f'id="{element}"' in script
        assert f'id="{element}"' in index
    assert "localStorage" not in script
    assert "innerHTML" not in script
    assert "preserve_edges: true" in script
    assert "trimEdge" not in script
    assert "data.operation_id !== id" in script
    assert "confirm(" not in script
    assert "resetDialog.showModal()" in script
    assert "resetDialog.returnValue === 'reset'" in script
    assert "networkDialog.returnValue === 'checking'" in script
    assert "window.open" not in script
    assert "url.searchParams.set('wifi_attempt', id)" in script
    assert "data.device_id === expectedDevice" in script
    assert "url.searchParams.set('wifi_device', expectedDevice)" in script
    assert "location.assign(url.href)" in script
    assert 'object["test_only"].is<bool>()' in routes
    assert 'json["operation_id"].is<uint32_t>()' in routes
    assert 'response["tested_ip"] = status.testedIp' in routes
    assert "wifiSetupStatus.phase == WifiSwitchPhase::Ready" in worker
    assert "operationId == wifiSetupStatus.operationId" in worker
    assert "now - wifiSetupRuntime.change.startedAt < 120000" in worker
    assert "wifiSetupRuntime.change.testOnly = request.command == WifiSetupCommand::Test" in worker
    assert "request('/setup/wifi/activate', { operation_id: data.operation_id })" in script
    assert "openScale.addEventListener('click'" in script
    assert 'response->addHeader("Location", location)' in routes
    assert 'String(id) != attempt || id != wifiReadSetupStatus().operationId' in routes
    assert "showReconnect" not in script
    assert "wifi-reconnect" not in script and "wifi-reconnect" not in index
    assert 'src="/setup/wifi.js"' in index
    assert 'src="shared/wifi-legacy.js" defer' in index
    assert "form.dataset.wifiSetup = 'verified'" in script
    assert read("plugins/default-web-apps/assets/shared/wifi-legacy.css").strip() == \
        script.split('R"css(', 1)[1].split(')css";', 1)[0].strip()
    resetSave = radio[radio.index("bool resetWifiCredentials() {"):]
    assert resetSave.index("params.saveCredentials({})") < resetSave.index("if (saved) wifiCancelSetup()")
    print("WiFi setup contracts passed")


if __name__ == "__main__":
    main()
