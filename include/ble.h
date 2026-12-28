#ifndef BLE_H
#define BLE_H
#include "declare.h"
#include "decent_protocol.h"
#include <math.h>
#if defined(CONFIG_NIMBLE_ENABLED)
#include <nimble/nimble_port.h>
static void drainBleFff4OnHost(ble_npl_event *);
#endif


enum BleState {
  DISCONNECTED,
  CONNECTED
};
volatile BleState bleState = DISCONNECTED;
const unsigned long HEARTBEAT_TIMEOUT = 5000;
const unsigned long HEARTBEAT_DISCONNECT_RETRY_INTERVAL = 10000;
const unsigned long BLE_STATUS_RESPONSE_TIMEOUT = 2000;
unsigned long t_lastDisconnectAttempt = 0;
unsigned long t_lastDisconnectAttemptNotice = 0;

enum DebugMode {
  DEBUG_OFF = 0,
  DEBUG_SINGLE = 1,
  DEBUG_CONTINUOUS = 2
};
volatile std::atomic<DebugMode> bleDebugMode{DEBUG_OFF};
unsigned long t_lastBleDebugNotify = 0;
const unsigned long BLE_DEBUG_MIN_INTERVAL = 100;

void sendBleVoltage(uint32_t connectionGeneration);
void sendBleLedResponse(uint32_t connectionGeneration);
void sendAdsDebugInfoBLE();
void queueBleStatusResponse();
void queueBleVoltageResponse();
void processBleVoltageResponse();
static bool bleHasLiveClient();
void buildAdsDebugPacket(byte data[41]);
#if defined(ACC_MPU6050) || defined(ACC_BMA400)
void sendBleGyro();
#endif
volatile std::atomic<uint16_t> connId{0xFFFF};
#include "app_prompt_ble.h"
#if HDS_ENABLE_HDS_DRS
#include "hds_drs_ble.h"
#endif

static bool bleFff4RoomLocked() {
#if defined(CONFIG_NIMBLE_ENABLED)
  return bleFff4Queue.count < BleFff4Queue::capacity;
#else
  return true;
#endif
}

void resetBleFff4StateLocked(uint16_t subscriptionHandle) {
#if HDS_ENABLE_HDS_DRS
  drsSubscriber = 0xffff;
  drsInboxSize = 0;
#endif
#if defined(CONFIG_NIMBLE_ENABLED)
  bleFff4Queue.clear();
#endif
  bleGyroResponsePending = false;
  bleDebugMode = DEBUG_OFF;
  bleFff4SubscriptionHandle = subscriptionHandle;
  bleStatusResponsesPending = 0;
  bleVoltageResponsesPending = 0;
  bleStatusRequestAt = 0;
  bleNotifyFailureLogged = false;
  bleDirectNotifyRequired = false;
}

void setBleFff4Connection(uint16_t connectionHandle, uint16_t subscriptionHandle) {
  portENTER_CRITICAL(&bleFff4Mux);
  bleFff4ConnectionGeneration = bleFff4ConnectionGeneration + 1;
  if (connectionHandle != 0xFFFF) {
    const unsigned long now = millis();
    t_firstConnect = now;
    t_heartBeat = now;
  }
  connId = connectionHandle;
  resetBleFff4StateLocked(subscriptionHandle);
  portEXIT_CRITICAL(&bleFff4Mux);
  setAppPromptConnection(connectionHandle);
}

void adoptBleFff4ConnectionFromSubscription(uint16_t connectionHandle) {
  portENTER_CRITICAL(&bleFff4Mux);
  bleFff4ConnectionGeneration = bleFff4ConnectionGeneration + 1;
  const unsigned long now = millis();
  t_firstConnect = now;
  t_heartBeat = now;
  connId = connectionHandle;
  bleFff4SubscriptionHandle = connectionHandle;
  bleNotifyFailureLogged = false;
  bleDirectNotifyRequired = true;
  portEXIT_CRITICAL(&bleFff4Mux);
}

static bool bleUncountedPeerOnHost(uint16_t handle) {
  return connId == 0xFFFF && pServer != nullptr && pServer->getConnId() == handle;
}

bool clearBleFff4Connection(uint16_t connectionHandle) {
  const bool uncounted = bleUncountedPeerOnHost(connectionHandle);
  portENTER_CRITICAL(&bleFff4Mux);
  const bool isCurrent = connectionHandle == connId;
  if (isCurrent || uncounted) {
    bleFff4ConnectionGeneration = bleFff4ConnectionGeneration + 1;
    connId = 0xFFFF;
    resetBleFff4StateLocked(0xFFFF);
  }
  portEXIT_CRITICAL(&bleFff4Mux);
  if (isCurrent) {
    setAppPromptConnection(APP_PROMPT_NO_CONNECTION);
    if (pReadCharacteristic != nullptr) {
      const uint8_t empty = 0;
      pReadCharacteristic->setValue(&empty, 0);
    }
  }
  return isCurrent;
}

void restoreDisplayAfterBleDisconnect() {
  remoteQueuePending(WSP_DISPLAY_RESTORE);
}

static void queueBleDisconnectWork() {
  portENTER_CRITICAL(&bleFff4Mux);
  bleDisconnectWorkPending = true;
  portEXIT_CRITICAL(&bleFff4Mux);
}

void processBleDisconnectWork() {
  if (!bleDisconnectWorkPending) return;
  portENTER_CRITICAL(&bleFff4Mux);
  const bool pending = bleDisconnectWorkPending;
  bleDisconnectWorkPending = false;
  portEXIT_CRITICAL(&bleFff4Mux);
  if (!pending || b_ota || !b_ble_enabled || bleHasLiveClient() ||
      pAdvertising == nullptr || !BLEDevice::getInitialized()) return;
#ifdef BUZZER
  b_beep = storageGetInt(KEY_BEEP, 1);
#endif
  if (!b_ota && !bleHasLiveClient()) pAdvertising->start();
}

class MyServerCallbacks : public BLEServerCallbacks {
#if defined(CONFIG_NIMBLE_ENABLED)
  void onConnect(BLEServer *pServer, ble_gap_conn_desc *desc) {
    setBleFff4Connection(desc->conn_handle, 0xFFFF);
    bleState = CONNECTED;
    deviceConnected = true;
#if HDS_ENABLE_ENERGY_MENU
    recordEnergyActivity();
#endif
#ifdef BUZZER
    b_beep = false;
#endif
    pAdvertising->stop();
    Serial.print("Device connected, connId: ");
    Serial.println(connId);
  }

  void onDisconnect(BLEServer *, ble_gap_conn_desc *desc) override {
    if (desc == nullptr || !clearBleFff4Connection(desc->conn_handle)) return;
    deviceConnected = false;
    bleState = DISCONNECTED;
    if (b_ota) return;
    queueBleDisconnectWork();
    restoreDisplayAfterBleDisconnect();
  }
#else
  void onConnect(BLEServer *pServer) {
    const uint16_t connectionHandle = pServer->getConnId();
    setBleFff4Connection(connectionHandle, connectionHandle);
    bleState = CONNECTED;
    deviceConnected = true;
#if HDS_ENABLE_ENERGY_MENU
    recordEnergyActivity();
#endif
#ifdef BUZZER
    b_beep = false;
#endif
    pAdvertising->stop();
    Serial.print("Device connected, connId: ");
    Serial.println(connId);
  }

  void onDisconnect(BLEServer *) override {
    setBleFff4Connection(0xFFFF, 0xFFFF);
    deviceConnected = false;
    bleState = DISCONNECTED;
    if (b_ota) return;
    queueBleDisconnectWork();
    restoreDisplayAfterBleDisconnect();
  }
#endif
};
struct BleDecentCommandSink {
  const char *transportName() {
    return "BLE";
  }

  void requestTare() {
    requestRemoteTare();
  }

  void displayOff() {
#if HDS_ENABLE_ENERGY_MENU
    requestEnergyDisplay(false);
#else
    b_u8g2Sleep = true;
#endif
    remoteReplacePending(WSP_DISPLAY_OFF, WSP_DISPLAY_ON);
    queueBleStatusResponse();
  }

  void displayOn() {
#if HDS_ENABLE_ENERGY_MENU
    requestEnergyDisplay(true);
#else
    b_u8g2Sleep = false;
#endif
    remoteReplacePending(WSP_DISPLAY_ON, WSP_DISPLAY_OFF);
    queueBleStatusResponse();
  }

  void powerOff() {
    remoteQueuePending(WSP_POWER_OFF);
  }

  void lowPowerOn() {
#if HDS_ENABLE_ENERGY_MENU
    requestEnergyLowPower(true);
#else
    b_websocketLowPowerEnabled = true;
#endif
    remoteReplacePending(WSP_LOWPWR_ON, WSP_LOWPWR_OFF);
  }

  void lowPowerOff() {
#if HDS_ENABLE_ENERGY_MENU
    requestEnergyLowPower(false);
#else
    b_websocketLowPowerEnabled = false;
#endif
    remoteReplacePending(WSP_LOWPWR_OFF, WSP_LOWPWR_ON);
  }

  void softSleepOn() {
    remoteReplacePending(WSP_SLEEP_ON, WSP_SLEEP_OFF);
  }

  void softSleepOff() {
    remoteReplacePending(WSP_SLEEP_OFF, WSP_SLEEP_ON | WSP_DISPLAY_OFF);
  }

  void timerStart() {
    remoteReplacePending(WSP_TIMER_START, WSP_TIMER_STOP | WSP_TIMER_ZERO);
  }

  void timerStop() {
    remoteReplacePending(WSP_TIMER_STOP, WSP_TIMER_START | WSP_TIMER_ZERO);
  }

  void timerZero() {
    remoteReplacePending(WSP_TIMER_ZERO, WSP_TIMER_START | WSP_TIMER_STOP);
  }

  void startCalibration(uint8_t mode) {
    remoteReplacePending(mode == 0 ? WSP_CALIBRATION_MANUAL : WSP_CALIBRATION_SMART,
                         WSP_CALIBRATION);
  }

  void wifiUpdate(const PullOtaTargetVersion &target) {
#if HDS_FEATURE_PULL_OTA
    if (b_pullOtaRunning || b_ota) {
      Serial.println("WiFi OTA already running; start ignored.");
      return;
    }
    if (!remoteQueueWifiUpdate(target)) {
      Serial.println("WiFi OTA start already queued; start ignored.");
      return;
    }
    Serial.println("Start WiFi OTA queued.");
#else
    (void)target;
    Serial.println("WiFi OTA unavailable.");
#endif
  }

#ifdef BUZZER
  void buzzerOff() {
    b_beep = false;
  }

  void buzzerOn() {
    b_beep = true;
  }

  void buzzerBeep() {
    remoteQueuePending(WSP_BLE_BEEP);
  }
#endif

  void setSamplesInUse(uint8_t samplesInUse) {
    remoteQueueSamplesInUse(samplesInUse);
    Serial.print("Samples in use queued: ");
    Serial.println(samplesInUse);
  }

  void reset() {
    Serial.println("Reset queued.");
    remoteQueuePending(WSP_RESET);
  }

#if defined(ACC_MPU6050) || defined(ACC_BMA400)
  void sendGyro() {
    Serial.println("BLE gyro response queued.");
    portENTER_CRITICAL(&bleFff4Mux);
    bleGyroResponsePending = true;
    portEXIT_CRITICAL(&bleFff4Mux);
    remoteQueuePending(WSP_BLE_GYRO);
  }
#endif

  void sendVoltage() {
    queueBleVoltageResponse();
  }

  void adsDebug(uint8_t mode) {
    if (mode == 0x00) {
      Serial.println("BLE ADS debug: OFF");
      bleDebugMode = DEBUG_OFF;
    } else if (mode == 0x01) {
      Serial.println("BLE ADS debug: CONTINUOUS");
      bleDebugMode = DEBUG_CONTINUOUS;
    } else if (mode == 0x02) {
      Serial.println("BLE ADS debug: SINGLE");
      bleDebugMode = DEBUG_SINGLE;
    }
  }

  bool supportsAdsReset() {
    return false;
  }

  void adsReset(uint8_t mode) {
  }
};

class MyCallbacks : public BLECharacteristicCallbacks {
#if defined(CONFIG_NIMBLE_ENABLED)
  void onWrite(BLECharacteristic *characteristic, ble_gap_conn_desc *desc) override {
    if (desc != nullptr && desc->role == BLE_GAP_ROLE_SLAVE &&
        (desc->conn_handle == connId || bleUncountedPeerOnHost(desc->conn_handle))) onWrite(characteristic);
  }
#endif

  void onWrite(BLECharacteristic *pWriteCharacteristic) override {
    if (b_ota) return;
    Serial.print("Timer");
    Serial.print(millis());
    Serial.print(" onWrite counter:");
    Serial.print(i_onWrite_counter++);
    Serial.print(" ");

    if (pWriteCharacteristic != nullptr) {
      const size_t len = pWriteCharacteristic->getLength();
      const uint8_t *data = pWriteCharacteristic->getData();

      if (data == nullptr || len == 0) {
        Serial.println("Ignoring empty BLE write.");
        return;
      }

      Serial.print("Received HEX: ");
      for (size_t i = 0; i < len; i++) {
        if (data[i] < 0x10) {
          Serial.print("0");
        }
        Serial.print(data[i], HEX);
      }
      Serial.print(" ");

      if (data[0] == 0x03) {
        recordAppPromptHeartbeat(data, len);
        BleDecentCommandSink sink;
        handleDecentBinaryCommand(sink, data, len);
      }
    }
  }
};

class Fff4Callbacks : public BLECharacteristicCallbacks {
#if defined(CONFIG_NIMBLE_ENABLED)
  void onSubscribe(BLECharacteristic *pCharacteristic, ble_gap_conn_desc *desc, uint16_t subValue) {
    if (desc == nullptr || desc->role != BLE_GAP_ROLE_SLAVE) return;
    if (subValue != 0 && bleUncountedPeerOnHost(desc->conn_handle)) {
      pServer->removePeerDevice(desc->conn_handle, false);
      adoptBleFff4ConnectionFromSubscription(desc->conn_handle);
      bleState = CONNECTED;
      deviceConnected = true;
    }
    const uint16_t nextHandle = subValue == 0 ? 0xFFFF : desc->conn_handle;
    if (subValue != 0 && desc->conn_handle == connId) syncAppPromptConnection(desc->conn_handle);
    portENTER_CRITICAL(&bleFff4Mux);
    const bool changed = desc->conn_handle == connId && bleFff4SubscriptionHandle != nextHandle;
#if HDS_ENABLE_ENERGY_MENU
    const bool subscribed = subValue != 0 && desc->conn_handle == connId;
#endif
    if (changed) {
      bleFff4SubscriptionHandle = nextHandle;
      if (subValue == 0) bleFff4Queue.clear();
    }
    portEXIT_CRITICAL(&bleFff4Mux);
#if HDS_ENABLE_ENERGY_MENU
    if (subscribed) notifyEnergyMainLoop();
#endif
    if (!changed) return;
    Serial.printf("FFF4 notifications %s for connId: %u\n", subValue == 0 ? "disabled" : "enabled",
                  static_cast<unsigned int>(desc->conn_handle));
  }
#endif

  void onStatus(BLECharacteristic *pCharacteristic, BLECharacteristicCallbacks::Status status, uint32_t code) {
    if (status == SUCCESS_NOTIFY || status == SUCCESS_INDICATE) return;
    portENTER_CRITICAL(&bleFff4Mux);
    const bool shouldLog = !bleNotifyFailureLogged && connId != 0xFFFF && bleFff4SubscriptionHandle == connId;
    const uint16_t currentConnId = connId;
    if (shouldLog) bleNotifyFailureLogged = true;
    portEXIT_CRITICAL(&bleFff4Mux);
    if (!shouldLog) return;
    Serial.printf("FFF4 notification failure for connId: %u, status: %u, code: %lu\n",
                  static_cast<unsigned int>(currentConnId), static_cast<unsigned int>(status), static_cast<unsigned long>(code));
  }
};


void ble_init() {
  static MyServerCallbacks serverCallbacks;
  static MyCallbacks writeCallbacks;
  static Fff4Callbacks readCallbacks;
  if (pServer != nullptr || !BLEDevice::init("Decent Scale")) return;
#if defined(CONFIG_NIMBLE_ENABLED)
  ble_npl_event_init(&bleFff4Event, drainBleFff4OnHost, nullptr);
#endif
  pServer = BLEDevice::createServer();
  pServer->setCallbacks(&serverCallbacks);
  pService = pServer->createService(SUUID_DECENTSCALE);
  pWriteCharacteristic = pService->createCharacteristic(
    CUUID_DECENTSCALE_WRITE,
    BLECharacteristic::PROPERTY_WRITE);
  pWriteCharacteristic->setCallbacks(&writeCallbacks);
  pReadCharacteristic = pService->createCharacteristic(
    CUUID_DECENTSCALE_READ,
    BLECharacteristic::PROPERTY_READ
      | BLECharacteristic::PROPERTY_NOTIFY);
  pReadCharacteristic->setCallbacks(&readCallbacks);
  setupAppPromptCharacteristic(pService);
#if HDS_ENABLE_HDS_DRS
  setupDrsCharacteristic(pService);
#endif
  pService->start();
  pAdvertising = BLEDevice::getAdvertising();
  pAdvertising->addServiceUUID(pService->getUUID());
  pAdvertising->start();

  Serial.println("Waiting for a client connection to notify...");
}

void disconnectBLE() {
  if (!bleHasLiveClient() || pServer == nullptr || connId == 0xFFFF) return;
  portENTER_CRITICAL(&bleFff4Mux);
  const uint16_t currentConnId = connId;
  const unsigned long connectedAt = t_firstConnect;
  const unsigned long heartbeatAt = t_heartBeat;
  const unsigned long now = millis();
  portEXIT_CRITICAL(&bleFff4Mux);
  if (currentConnId == 0xFFFF || !b_requireHeartBeat ||
      now - connectedAt <= HEARTBEAT_TIMEOUT || now - heartbeatAt <= HEARTBEAT_TIMEOUT) return;
  if (now - t_lastDisconnectAttempt < HEARTBEAT_TIMEOUT) {
    if (now - t_lastDisconnectAttemptNotice > 1000){
      Serial.println("Disconnect attempt too frequent, skipping...");
      t_lastDisconnectAttemptNotice = now;
    }
    return;
  }
  t_lastDisconnectAttempt = now;
  pServer->disconnect(currentConnId, 0x13);
  Serial.println("***No heartbeat for 5 seconds. Disconnecting BLE...***");
}

void bleShutdown() {
  setAppPromptConnection(APP_PROMPT_NO_CONNECTION);
  if (pServer == nullptr) return;
  const uint16_t connectionHandle = connId;
  if (connectionHandle != 0xFFFF) {
    pServer->disconnect(connectionHandle, 0x13);
    delay(300);
  }
  if (pAdvertising != nullptr) {
    pAdvertising->stop();
  }
#if defined(CONFIG_NIMBLE_ENABLED)
  if (nimble_port_stop() != 0) {
    Serial.println("BLE host stop failed; retaining callbacks until sleep or restart.");
    return;
  }
  ble_npl_event_deinit(&bleFff4Event);
#endif
  BLEDevice::deinit(true);
  pAdvertising = nullptr;
  pReadCharacteristic = nullptr;
  pWriteCharacteristic = nullptr;
  pService = nullptr;
  pServer = nullptr;
  setBleFff4Connection(0xFFFF, 0xFFFF);
  deviceConnected = false;
  bleState = DISCONNECTED;
}

static bool bleHasLiveClient() {
#if defined(CONFIG_NIMBLE_ENABLED)
  return pServer != nullptr && connId != 0xFFFF;
#else
  return deviceConnected;
#endif
}

bool blePauseForOta() {
  bleDebugMode = DEBUG_OFF;
#if defined(CONFIG_NIMBLE_ENABLED)
  portENTER_CRITICAL(&bleFff4Mux);
  bleFff4Queue.clear();
  portEXIT_CRITICAL(&bleFff4Mux);
#endif
  const bool disconnectedClient = bleHasLiveClient();
  if (pAdvertising != nullptr) {
    pAdvertising->stop();
  }
  if (pServer != nullptr && disconnectedClient && connId != 0xFFFF) {
    pServer->disconnect(connId, 0x13);
  }
  return disconnectedClient;
}

void bleResumeAfterOta(bool restoreDisconnectedClient) {
#ifdef BUZZER
  if (restoreDisconnectedClient) {
    b_beep = storageGetInt(KEY_BEEP, 1);
  }
#else
  (void)restoreDisconnectedClient;
#endif
  if (b_ble_enabled && pAdvertising != nullptr && !bleHasLiveClient()) {
    pAdvertising->start();
  }
}

static void logBleDirectNotifyFailure(uint16_t connectionHandle, int rc) {
  portENTER_CRITICAL(&bleFff4Mux);
  const bool shouldLog = !bleNotifyFailureLogged && bleDirectNotifyRequired && connId == connectionHandle;
  if (shouldLog) bleNotifyFailureLogged = true;
  portEXIT_CRITICAL(&bleFff4Mux);
  if (!shouldLog) return;
  Serial.printf("FFF4 direct notification failure for connId: %u, code: %d\n",
                static_cast<unsigned int>(connectionHandle), rc);
}

static bool bleCanNotifyCurrent(uint32_t *generation = nullptr) {
  portENTER_CRITICAL(&bleFff4Mux);
  const bool subscribed = connId != 0xFFFF && bleFff4SubscriptionHandle == connId && bleFff4RoomLocked();
  if (generation != nullptr) *generation = bleFff4ConnectionGeneration;
  portEXIT_CRITICAL(&bleFff4Mux);
  return b_ble_enabled && !b_ota
    && pReadCharacteristic != nullptr
    && bleHasLiveClient()
    && subscribed;
}

void queueBleVoltageResponse() {
  portENTER_CRITICAL(&bleFff4Mux);
  if (bleVoltageResponsesPending != UINT16_MAX) bleVoltageResponsesPending = bleVoltageResponsesPending + 1;
  portEXIT_CRITICAL(&bleFff4Mux);
#if HDS_ENABLE_ENERGY_MENU
  notifyEnergyMainLoop();
#endif
}

void processBleVoltageResponse() {
  bool sendVoltage = false;
  portENTER_CRITICAL(&bleFff4Mux);
  const uint32_t connectionGeneration = bleFff4ConnectionGeneration;
  if (bleVoltageResponsesPending > 0 && bleFff4RoomLocked()) {
    bleVoltageResponsesPending = bleVoltageResponsesPending - 1;
    sendVoltage = true;
  }
  portEXIT_CRITICAL(&bleFff4Mux);
  if (sendVoltage) sendBleVoltage(connectionGeneration);
}

void queueBleStatusResponse() {
  portENTER_CRITICAL(&bleFff4Mux);
  bleStatusRequestAt = millis();
  if (bleStatusResponsesPending != UINT16_MAX) bleStatusResponsesPending = bleStatusResponsesPending + 1;
  portEXIT_CRITICAL(&bleFff4Mux);
#if HDS_ENABLE_ENERGY_MENU
  notifyEnergyMainLoop();
#endif
}

#if HDS_ENABLE_ENERGY_MENU
unsigned long bleResponseWaitMs(unsigned long now) {
  portENTER_CRITICAL(&bleFff4Mux);
  const bool voltagePending = bleVoltageResponsesPending != 0;
  const bool statusPending = bleStatusResponsesPending != 0;
  const bool subscribed = connId != 0xFFFF && bleFff4SubscriptionHandle == connId;
  const unsigned long requestedAt = bleStatusRequestAt;
  portEXIT_CRITICAL(&bleFff4Mux);
  if (voltagePending || (statusPending && subscribed)) return 0;
  if (!statusPending) return UINT32_MAX;
  return EnergyRuntimePolicy::timeUntil(now, requestedAt, BLE_STATUS_RESPONSE_TIMEOUT);
}
#endif

void processBleStatusResponse() {
  if (bleStatusResponsesPending == 0) return;
  bool sendStatus = false;
  bool disconnectCurrent = false;
  uint16_t currentConnId = 0xFFFF;
  uint32_t connectionGeneration = 0;
  portENTER_CRITICAL(&bleFff4Mux);
  const unsigned long now = millis();
  if (bleStatusResponsesPending > 0) {
    currentConnId = connId;
    connectionGeneration = bleFff4ConnectionGeneration;
    if (currentConnId != 0xFFFF && bleFff4SubscriptionHandle == currentConnId) {
      if (bleFff4RoomLocked()) {
        bleStatusResponsesPending = bleStatusResponsesPending - 1;
        sendStatus = true;
      }
    } else if (now - bleStatusRequestAt >= BLE_STATUS_RESPONSE_TIMEOUT) {
      bleStatusResponsesPending = 0;
      disconnectCurrent = currentConnId != 0xFFFF;
    }
  }
  portEXIT_CRITICAL(&bleFff4Mux);
  if (sendStatus) {
    sendBleLedResponse(connectionGeneration);
    return;
  }
  if (!disconnectCurrent || pServer == nullptr || !bleHasLiveClient()) return;
  portENTER_CRITICAL(&bleFff4Mux);
  if (connId != currentConnId || bleFff4ConnectionGeneration != connectionGeneration || bleStatusResponsesPending > 0) {
    disconnectCurrent = false;
  } else if (bleFff4SubscriptionHandle == currentConnId) {
    disconnectCurrent = false;
    sendStatus = true;
  }
  portEXIT_CRITICAL(&bleFff4Mux);
  if (sendStatus) {
    sendBleLedResponse(connectionGeneration);
    return;
  }
  if (!disconnectCurrent) return;
  Serial.print("FFF4 subscription timeout, disconnecting connId: ");
  Serial.println(currentConnId);
  pServer->disconnect(currentConnId, 0x13);
}

#if defined(CONFIG_NIMBLE_ENABLED)
static void bleSendOnHost(const uint8_t *data, size_t len, uint16_t connectionHandle, bool directNotifyRequired) {
  pReadCharacteristic->setValue(data, len);
  if (!directNotifyRequired) {
    pReadCharacteristic->notify();
    return;
  }
  struct os_mbuf *om = ble_hs_mbuf_from_flat(data, len);
  if (om == nullptr) {
    logBleDirectNotifyFailure(connectionHandle, BLE_HS_ENOMEM);
    return;
  }
  const int rc = ble_gatts_notify_custom(connectionHandle, pReadCharacteristic->getHandle(), om);
  if (rc != 0) logBleDirectNotifyFailure(connectionHandle, rc);
}

static void drainBleFff4OnHost(ble_npl_event *) {
  portENTER_CRITICAL(&bleFff4Mux);
  bleFff4Queue.scheduled = false;
  const size_t count = bleFff4Queue.count;
  portEXIT_CRITICAL(&bleFff4Mux);
  for (size_t i = 0; i < count; ++i) {
    BleFff4Packet packet;
    portENTER_CRITICAL(&bleFff4Mux);
    const uint16_t handle = connId;
    const bool direct = bleDirectNotifyRequired;
    const bool ready = handle != 0xFFFF && handle == bleFff4SubscriptionHandle && bleFff4Queue.pop(packet);
    portEXIT_CRITICAL(&bleFff4Mux);
    if (!ready || !b_ble_enabled || b_ota) return;
    bleSendOnHost(packet.bytes, packet.length, handle, direct);
  }
}
#endif

static void bleNotifyReadPacket(const uint8_t *data, size_t len, uint32_t generation) {
  portENTER_CRITICAL(&bleFff4Mux);
  const bool current = connId != 0xFFFF && connId == bleFff4SubscriptionHandle &&
                       generation == bleFff4ConnectionGeneration;
#if defined(CONFIG_NIMBLE_ENABLED)
  const bool queued = current && bleFff4Queue.push(data, len);
  const bool post = queued && !bleFff4Queue.scheduled;
  if (post) bleFff4Queue.scheduled = true;
  portEXIT_CRITICAL(&bleFff4Mux);
  if (post) ble_npl_eventq_put(nimble_port_get_dflt_eventq(), &bleFff4Event);
#else
  portEXIT_CRITICAL(&bleFff4Mux);
  if (!current) return;
  pReadCharacteristic->setValue(data, len);
  pReadCharacteristic->notify();
#endif
}

void sendBleVoltage(uint32_t connectionGeneration) {
  if (!bleCanNotifyCurrent()) return;
  byte data[7];
  buildVoltagePacket(data);
  bleNotifyReadPacket(data, sizeof(data), connectionGeneration);
}

void sendBleHeartBeat() {
  uint32_t generation;
  if (!bleCanNotifyCurrent(&generation)) return;
  byte data[7];
  buildHeartBeatPacket(data);
  bleNotifyReadPacket(data, sizeof(data), generation);
}

#if defined(ACC_MPU6050) || defined(ACC_BMA400)
void sendBleGyro() {
  portENTER_CRITICAL(&bleFff4Mux);
  const uint32_t generation = bleFff4ConnectionGeneration;
  const bool pending = bleGyroResponsePending;
  bleGyroResponsePending = false;
  portEXIT_CRITICAL(&bleFff4Mux);
  if (!pending || !bleCanNotifyCurrent()) return;
  byte data[7];
  buildGyroPacket(data);
  bleNotifyReadPacket(data, sizeof(data), generation);
}
#endif

void sendBleWeight() {
  uint32_t generation;
  if (!bleCanNotifyCurrent(&generation)) return;
  byte data[7];
  buildWeightPacket(data);
  bleNotifyReadPacket(data, sizeof(data), generation);
}

void sendBleButton(int buttonNumber, int buttonShortPress) {
  uint32_t generation;
  if (!bleCanNotifyCurrent(&generation)) return;
  byte data[7];
  buildButtonPacket(data, buttonNumber, buttonShortPress);
  bleNotifyReadPacket(data, sizeof(data), generation);
}

void sendBlePowerOff(int i_reason) {
  uint32_t generation;
  if (!bleCanNotifyCurrent(&generation)) return;

  byte data[7];
  buildPowerOffPacket(data, i_reason);

  bleNotifyReadPacket(data, sizeof(data), generation);
}


void sendBleLedResponse(uint32_t connectionGeneration) {
  if (!bleCanNotifyCurrent()) return;

  byte data[7];
  buildLedResponsePacket(data);
  bleNotifyReadPacket(data, sizeof(data), connectionGeneration);
}

void sendAdsDebugInfoBLE() {
  uint32_t generation;
  if (!bleCanNotifyCurrent(&generation)) return;
  portENTER_CRITICAL(&bleFff4Mux);
  DebugMode mode = DEBUG_SINGLE;
  const bool requested = generation == bleFff4ConnectionGeneration &&
    (bleDebugMode.compare_exchange_strong(mode, DEBUG_OFF) || mode == DEBUG_CONTINUOUS);
  portEXIT_CRITICAL(&bleFff4Mux);
  if (!requested) return;

  byte data[41];
  buildAdsDebugPacket(data);
  bleNotifyReadPacket(data, sizeof(data), generation);
}

#endif
