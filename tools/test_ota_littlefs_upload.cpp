#include <atomic>
#include <cassert>
#include <cstdio>
#include <cstring>
#include <map>
#include <mutex>
#include <string>
#include <vector>

struct String : std::string {
  using std::string::string;
  explicit String(size_t n) : std::string(std::to_string(n)) {}
  String substring(int start, int count) const { return String(substr(start, count).c_str()); }
};

bool pending, paused, canStore, mountable, mounted, corrupt, writeError;
bool failPendingRead, failPausedRead, failClear;
bool b_ota, b_pullOtaRunning, b_buttonChordSuppressUntilRelease, runtimePaused;
bool b_u8g2Sleep;
bool success, reboot, square, circle;
unsigned long now;
unsigned writes;
std::atomic<bool> filesystemRecoveryActive, webFilesystemReady, littleFsUploadWork;
std::atomic<unsigned> webFilesystemReaders;
std::mutex littleFsUploadMutex, otaDispatchMutex;
struct LittleFsUpload;
LittleFsUpload *volatile littleFsUpload;
constexpr int BUTTON_SQUARE = 1, BUTTON_CIRCLE = 2, HIGH = 1;
constexpr int OTA_DISPLAY_PROGRESS = 1, OTA_DISPLAY_RETRY = 4;
constexpr int OTA_RUNTIME_PAUSE_TIMEOUT_MS = 10000, OTA_RESTART_DELAY_MS = 2000;
constexpr int FONT_S = 0, U8G2_R0 = 0, U8G2_R2 = 2;
constexpr bool b_screenFlipped = false;
constexpr int ESP_PARTITION_TYPE_DATA = 1, ESP_PARTITION_SUBTYPE_DATA_SPIFFS = 2, ESP_OK = 0;
unsigned long millis() { return now; }
unsigned esp_random() { return 123456; }
bool digitalRead(int button) { return button == BUTTON_SQUARE ? !square : !circle; }
bool otaRuntimeIsPaused() { return runtimePaused; }
void recordElegantOtaActivity(unsigned long) {}
void queueOtaDisplay(int, int) {}
void onOTAStart() { b_ota = true; }
void onOTAProgress(size_t, size_t) {}
void onOTAEnd(bool ok) { success = reboot = b_ota = ok; }
void remoteQueueOtaResetAt(unsigned long) { reboot = true; }
bool filesystemRecoveryStore(bool active) {
  if (canStore) filesystemRecoveryActive = active;
  return canStore;
}

struct Preferences {
  bool begin(const char *, bool) { return true; }
  bool isKey(const char *) { return pending && !failPendingRead; }
  bool getBool(const std::string &key, bool fallback) {
    if (key == "pending") return failPendingRead ? fallback : pending;
    return failPausedRead ? fallback : paused;
  }
  bool clear() {
    if (failClear) return false;
    pending = paused = false;
    return true;
  }
  void end() {}
};

bool filesystemReadFlag(const char *name, const char *key, bool &value) {
  assert(strcmp(name, "ota_fs") == 0);
  const bool isPending = strcmp(key, "pending") == 0;
  assert(isPending || strcmp(key, "paused") == 0);
  value = isPending ? pending : paused;
  return isPending ? !failPendingRead : !failPausedRead;
}

const String hashValue("123abc000000000000000000000000de");
struct {
  bool asleep, codeVisible;
  void setPowerSave(int mode) { asleep = mode != 0; }
  void setDisplayRotation(int) {}
  void setFont(int) {}
  void firstPage() {}
  void drawStr(int, int, const char *text) {
    if (!asleep && hashValue.substr(0, 6) == text) codeVisible = true;
  }
  bool nextPage() { return false; }
} u8g2;
struct { bool isRunning() { return false; } } Update;
struct {
  bool begin() { return mounted = mountable; }
  void end() { mounted = false; }
  size_t totalBytes() { return mounted ? 100 : 0; }
} LittleFS;
bool esp_littlefs_mounted(const char *) { return mounted; }
struct esp_partition_t { size_t size = 0x180000; } partition;
std::vector<uint8_t> flash(partition.size);
const esp_partition_t *esp_partition_find_first(int, int, const char *) { return &partition; }
int esp_partition_erase_range(const esp_partition_t *, size_t offset, size_t len) {
  assert(filesystemRecoveryActive && !mounted && !webFilesystemReady && runtimePaused);
  assert(offset + len <= flash.size());
  memset(flash.data() + offset, 0xff, len);
  return ESP_OK;
}
int esp_partition_write(const esp_partition_t *, size_t offset, uint8_t *src, size_t len) {
  ++writes;
  if (writeError) return -1;
  memcpy(flash.data() + offset, src, len);
  return ESP_OK;
}
int esp_partition_read(const esp_partition_t *, size_t offset, uint8_t *dst, size_t len) {
  memcpy(dst, flash.data() + offset, len);
  if (corrupt && !offset) dst[0] ^= 1;
  return ESP_OK;
}

struct MD5Builder {
  std::vector<uint8_t> bytes;
  void begin() { bytes.clear(); }
  void add(uint8_t *src, size_t len) { bytes.insert(bytes.end(), src, src + len); }
  void calculate() { assert(bytes.size() == flash.size()); }
  String toString() { return bytes == flash ? hashValue : String("bad"); }
};

struct AsyncWebServerRequest {
  int status = 0;
  bool owner = false, allowed = true;
  std::map<std::string, String> headers;
  String result;
  const String &header(const char *key) { return headers[key]; }
  void send(int code, const char * = "", const String &body = "") { status = code; result = body; }
  void setAttribute(const char *, bool value) { owner = value; }
  bool getAttribute(const char *, bool) { return owner; }
};
bool wifiRequestOriginAllowed(AsyncWebServerRequest *req) { return req->allowed; }
constexpr int HTTP_POST = 1, HTTP_GET = 2;
struct { template<typename... Args> void on(Args...) {} } server;

#include "littlefs_upload.h"

using Phase = LittleFsUpload::Phase;
constexpr auto blockSize = LittleFsUpload::blockSize;
std::vector<uint8_t> block(blockSize, 42);

void start(bool recovery = false, bool displayOff = false) {
  delete littleFsUpload;
  littleFsUpload = nullptr;
  b_u8g2Sleep = u8g2.asleep = displayOff;
  u8g2.codeVisible = false;
  now = writes = 0;
  littleFsUploadWork = false;
  webFilesystemReaders = 0;
  success = reboot = square = circle = b_ota = pending = paused = false;
  failPendingRead = failPausedRead = failClear = false;
  runtimePaused = corrupt = writeError = false;
  mounted = webFilesystemReady = !recovery;
  filesystemRecoveryActive = recovery;
  canStore = mountable = true;
  AsyncWebServerRequest request;
  request.headers["X-HDS-MD5"] = hashValue;
  request.headers["X-HDS-Size"] = "1572864";
  startLittleFsUpload(&request);
  assert(request.status == 400 && !b_ota);
  request.headers["X-HDS-Confirm"] = "replace-app-files";
  b_pullOtaRunning = true;
  startLittleFsUpload(&request);
  assert(request.status == 409 && !littleFsUpload);
  b_pullOtaRunning = false;
  startLittleFsUpload(&request);
  assert(request.status == 200 && request.result.size() == 32 && b_ota);
  processLittleFsUpload();
  assert(littleFsUpload->phase == Phase::Pause);
  assert(u8g2.asleep == displayOff && !u8g2.codeVisible);
  runtimePaused = true;
  processLittleFsUpload();
  assert(littleFsUpload->phase == Phase::Confirm);
  assert(!u8g2.asleep && u8g2.codeVisible && !writes);
}

void confirmUpload() {
  square = true;
  processLittleFsUpload();
  now += 1500;
  processLittleFsUpload();
  assert(littleFsUpload->phase == Phase::Confirm);
  square = false;
  processLittleFsUpload();
  square = true;
  processLittleFsUpload();
  now += 1000;
  processLittleFsUpload();
  assert(littleFsUpload->phase == Phase::Ready && !writes);
}

void sendBlock(bool losePause = false) {
  AsyncWebServerRequest req;
  req.headers["X-HDS-Offset"] = String(littleFsUpload->offset);
  receiveLittleFsBlock(&req, block.data(), blockSize, 0, blockSize);
  assert(!req.owner);
  req.headers["X-HDS-Upload"] = littleFsUpload->token;
  req.allowed = false;
  receiveLittleFsBlock(&req, block.data(), blockSize, 0, blockSize);
  assert(!req.owner);
  req.allowed = true;
  receiveLittleFsBlock(&req, block.data(), 101, 0, blockSize);
  assert(req.owner);
  AsyncWebServerRequest rival;
  rival.headers = req.headers;
  receiveLittleFsBlock(&rival, block.data(), blockSize, 0, blockSize);
  submitLittleFsBlock(&rival);
  assert(rival.status == 409 && littleFsUpload->received == 101);
  receiveLittleFsBlock(&req, block.data() + 101, blockSize - 101, 101, blockSize);
  const unsigned before = writes;
  submitLittleFsBlock(&req);
  assert(req.status == 202 && writes == before);
  if (losePause) runtimePaused = false;
  processLittleFsUpload();
}

int main() {
  memcpy(block.data() + 8, "littlefs", 8);
  for (bool displayOff : {false, true}) {
    for (bool timeout : {false, true}) {
      start(false, displayOff);
      circle = !timeout;
      if (timeout) now = 25000;
      processLittleFsUpload();
      assert(!littleFsUpload && !b_ota && !writes);
      assert(u8g2.asleep == displayOff && b_u8g2Sleep == displayOff);
    }
  }
  for (int i = 0; i < 4; ++i) {
    start();
    confirmUpload();
    if (i == 0) pending = true;
    if (i == 1) canStore = false;
    if (i == 2) webFilesystemReaders = 1;
    sendBlock(i == 3);
    assert(!writes && !success && !filesystemRecoveryActive);
  }
  start(false, true);
  confirmUpload();
  assert(!u8g2.asleep);
  sendBlock();
  assert(writes == 1 && filesystemRecoveryActive && !success);
  for (int i = 0; i < 4; ++i) {
    start(true);
    pending = paused = true;
    confirmUpload();
    writeError = i == 0;
    corrupt = i == 1;
    mountable = i != 2;
    for (size_t offset = 0; offset < flash.size() && !reboot; offset += blockSize) {
      sendBlock();
    }
    const bool ok = i == 3;
    assert(reboot && success == ok && filesystemRecoveryActive != ok && pending != ok);
    AsyncWebServerRequest status;
    status.headers["X-HDS-Upload"] = littleFsUpload->token;
    littleFsUploadStatus(&status);
    assert(status.status == (ok ? 201 : 400));
  }
  start();
  confirmUpload();
  for (size_t offset = 0; offset < flash.size() && !reboot; offset += blockSize) sendBlock();
  assert(reboot && success && !filesystemRecoveryActive);
  start(true);
  pending = failPendingRead = true;
  confirmUpload();
  sendBlock();
  const bool refused = !writes && !success && filesystemRecoveryActive && pending;
  if (!refused) std::fprintf(stderr, "Unreadable pending flag: %u unexpected writes\n", writes);
  bool retained = true;
  for (int fault = 0; fault < 3; ++fault) {
    start(true);
    pending = paused = true;
    confirmUpload();
    for (size_t offset = 0; offset < flash.size() && !reboot; offset += blockSize) {
      if (offset + blockSize == flash.size()) {
        failPausedRead = fault == 0;
        failPendingRead = fault == 1;
        failClear = fault == 2;
      }
      sendBlock();
    }
    if (!reboot || success || !filesystemRecoveryActive || !pending || !paused) {
      std::fprintf(stderr, "Final metadata fault %d: success=%d recovery=%d pending=%d\n",
                   fault, success, filesystemRecoveryActive.load(), pending);
      retained = false;
    }
  }
  delete littleFsUpload;
  return refused && retained ? 0 : 1;
}
