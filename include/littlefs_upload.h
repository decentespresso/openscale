#ifndef LITTLEFS_UPLOAD_H
#define LITTLEFS_UPLOAD_H

#include <MD5Builder.h>
#include <esp_partition.h>
#include <esp_random.h>
#include <esp_littlefs.h>
#include "filesystem_recovery.h"

struct LittleFsUpload {
  enum class Phase { Pause, Confirm, Ready, Receiving, Write, Done, Failed };
  Phase phase = Phase::Pause;
  static constexpr size_t blockSize = 8192;
  static constexpr size_t imageSize = 0x180000;
  uint8_t block[blockSize];
  size_t offset = 0;
  size_t received = 0;
  const esp_partition_t *partition = nullptr;
  MD5Builder digest;
  String expected;
  char token[33];
  bool released = false;
  unsigned long heldAt = 0;
  unsigned long startedAt = millis();

  bool signedStateAllowsUpload(bool &paused) const {
    bool pending;
    return filesystemReadFlag("ota_fs", "pending", pending) &&
           filesystemReadFlag("ota_fs", "paused", paused) &&
           (!pending || (paused && filesystemRecoveryActive.load()));
  }

  bool prepare() {
    partition = esp_partition_find_first(ESP_PARTITION_TYPE_DATA,
                                         ESP_PARTITION_SUBTYPE_DATA_SPIFFS, "spiffs");
    if (!partition || partition->size != imageSize ||
        memcmp(block + 8, "littlefs", 8) != 0 || webFilesystemReaders.load()) {
      return false;
    }
    bool paused;
    if (!signedStateAllowsUpload(paused)) return false;
    if (!filesystemRecoveryStore(true)) return false;
    webFilesystemReady.store(false);
    LittleFS.end();
    if (esp_littlefs_mounted("spiffs")) return false;
    digest.begin();
    return true;
  }

  bool finish() {
    digest.calculate();
    if (digest.toString() != expected || !LittleFS.begin() || !LittleFS.totalBytes()) {
      return false;
    }
    LittleFS.end();
    bool paused;
    if (!signedStateAllowsUpload(paused)) return false;
    if (paused) {
      Preferences state;
      if (!state.begin("ota_fs", false)) return false;
      const bool cleared = state.clear();
      state.end();
      if (!cleared) return false;
    }
    return filesystemRecoveryStore(false);
  }

  bool writeBlock() {
    if (offset > imageSize - blockSize || received != blockSize ||
        (!offset && !prepare())) return false;
    if (esp_partition_erase_range(partition, offset, blockSize) != ESP_OK ||
        esp_partition_write(partition, offset, block, blockSize) != ESP_OK ||
        esp_partition_read(partition, offset, block, blockSize) != ESP_OK) {
      return false;
    }
    digest.add(block, blockSize);
    offset += blockSize;
    received = 0;
    return offset != imageSize || finish();
  }

  void prompt() {
    u8g2.setPowerSave(0);
    u8g2.setDisplayRotation(b_screenFlipped ? U8G2_R0 : U8G2_R2);
    u8g2.setFont(FONT_S);
    const String code = expected.substring(0, 6);
    u8g2.firstPage();
    do {
      u8g2.drawStr(2, 13, "Replace app files?");
      u8g2.drawStr(2, 29, code.c_str());
      u8g2.drawStr(2, 45, "Hold Square: Yes");
      u8g2.drawStr(2, 61, "Circle: Cancel");
    } while (u8g2.nextPage());
  }

  bool confirmed() {
    if (digitalRead(BUTTON_SQUARE) == HIGH) {
      released = true;
      heldAt = 0;
    } else if (released) {
      if (!heldAt) heldAt = millis();
      if (millis() - heldAt >= 1000) return true;
    }
    return false;
  }
};

inline void processLittleFsUpload() {
  if (!littleFsUploadWork.load()) return;
  using Phase = LittleFsUpload::Phase;
  std::unique_lock<std::mutex> lock(littleFsUploadMutex, std::try_to_lock);
  if (!lock || !littleFsUpload || b_pullOtaRunning || !b_ota) return;
  auto &upload = *littleFsUpload;
  if (upload.phase == Phase::Pause) {
    if (otaRuntimeIsPaused()) {
      upload.prompt();
      upload.phase = Phase::Confirm;
      upload.startedAt = millis();
      recordElegantOtaActivity(upload.startedAt);
      return;
    }
    if (millis() - upload.startedAt < OTA_RUNTIME_PAUSE_TIMEOUT_MS) return;
  } else if (upload.phase == Phase::Confirm) {
    if (digitalRead(BUTTON_CIRCLE) == HIGH && millis() - upload.startedAt < 25000) {
      if (upload.confirmed()) {
        littleFsUploadWork.store(false);
        upload.phase = Phase::Ready;
        recordElegantOtaActivity(millis());
        queueOtaDisplay(OTA_DISPLAY_PROGRESS, 0);
      }
      return;
    }
    if (b_u8g2Sleep) u8g2.setPowerSave(1);
  } else {
    if (upload.phase != Phase::Write) return;
    littleFsUploadWork.store(false);
    if (!otaRuntimeIsPaused() || !upload.writeBlock()) {
      upload.phase = Phase::Failed;
      queueOtaDisplay(OTA_DISPLAY_RETRY, 0);
      remoteQueueOtaResetAt(millis() + OTA_RESTART_DELAY_MS);
    } else if (upload.offset == LittleFsUpload::imageSize) {
      upload.phase = Phase::Done;
      onOTAEnd(true);
    } else {
      upload.phase = Phase::Ready;
      recordElegantOtaActivity(millis());
      onOTAProgress(upload.offset, LittleFsUpload::imageSize);
    }
    return;
  }
  littleFsUploadWork.store(false);
  delete littleFsUpload;
  littleFsUpload = nullptr;
  b_buttonChordSuppressUntilRelease = true;
  onOTAEnd(false);
}

inline void startLittleFsUpload(AsyncWebServerRequest *request) {
  const String &hash = request->header("X-HDS-MD5");
  if (request->header("X-HDS-Confirm") != "replace-app-files" ||
      request->header("X-HDS-Size") != String(LittleFsUpload::imageSize) ||
      hash.length() != 32 || strspn(hash.c_str(), "0123456789abcdef") != 32) {
    request->send(400);
    return;
  }
  std::unique_lock<std::mutex> dispatch(otaDispatchMutex, std::try_to_lock);
  std::unique_lock<std::mutex> lock(littleFsUploadMutex, std::try_to_lock);
  if (!dispatch || !lock || b_pullOtaRunning || b_ota || littleFsUpload ||
      Update.isRunning()) {
    request->send(409);
    return;
  }
  auto upload = new (std::nothrow) LittleFsUpload;
  if (!upload) {
    request->send(503);
    return;
  }
  upload->expected = hash;
  for (size_t i = 0; i < 32; i += 8) {
    snprintf(upload->token + i, 9, "%08lx", (unsigned long)esp_random());
  }
  littleFsUpload = upload;
  onOTAStart();
  littleFsUploadWork.store(true);
  request->send(200, "text/plain", upload->token);
}

inline bool ownsLittleFsUpload(AsyncWebServerRequest *request) {
  return b_ota && !b_pullOtaRunning && littleFsUpload &&
         request->header("X-HDS-Upload") == littleFsUpload->token &&
         wifiRequestOriginAllowed(request);
}

inline void littleFsUploadStatus(AsyncWebServerRequest *request) {
  using Phase = LittleFsUpload::Phase;
  std::unique_lock<std::mutex> lock(littleFsUploadMutex, std::try_to_lock);
  if (!lock) {
    request->send(202);
  } else if (!ownsLittleFsUpload(request)) {
    request->send(409);
  } else if (littleFsUpload->phase == Phase::Done) {
    request->send(201);
  } else if (littleFsUpload->phase == Phase::Failed) {
    request->send(400);
  } else if (littleFsUpload->phase == Phase::Ready) {
    request->send(200, "text/plain", String(littleFsUpload->offset));
  } else {
    request->send(202);
  }
}

inline void receiveLittleFsBlock(AsyncWebServerRequest *request, uint8_t *data,
                                 size_t len, size_t index, size_t total) {
  using Phase = LittleFsUpload::Phase;
  std::unique_lock<std::mutex> lock(littleFsUploadMutex, std::try_to_lock);
  if (!lock || !ownsLittleFsUpload(request) || !otaRuntimeIsPaused() ||
      total != LittleFsUpload::blockSize || index > total || len > total - index) return;
  auto &upload = *littleFsUpload;
  if (!index && upload.phase == Phase::Ready &&
      request->header("X-HDS-Offset") == String(upload.offset)) {
    upload.phase = Phase::Receiving;
    request->setAttribute("fsOwner", true);
  }
  if (upload.phase != Phase::Receiving || !request->getAttribute("fsOwner", false) ||
      index != upload.received) return;
  memcpy(upload.block + index, data, len);
  upload.received += len;
}

inline void submitLittleFsBlock(AsyncWebServerRequest *request) {
  std::unique_lock<std::mutex> lock(littleFsUploadMutex, std::try_to_lock);
  if (!lock || !ownsLittleFsUpload(request) || !request->getAttribute("fsOwner", false) ||
      littleFsUpload->phase != LittleFsUpload::Phase::Receiving ||
      littleFsUpload->received != LittleFsUpload::blockSize) {
    request->send(409);
    return;
  }
  littleFsUpload->phase = LittleFsUpload::Phase::Write;
  littleFsUploadWork.store(true);
  request->send(202);
}

inline void registerLittleFsUpload() {
  server.on("/ota/littlefs/start", HTTP_POST, startLittleFsUpload);
  server.on("/ota/littlefs/status", HTTP_GET, littleFsUploadStatus);
  server.on("/ota/littlefs/block", HTTP_POST, submitLittleFsBlock, nullptr, receiveLittleFsBlock);
}

#endif
