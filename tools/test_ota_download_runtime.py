from firmware_host import runCpp, section


DOWNLOAD = "include/pull_ota_download.h"


if __name__ == "__main__":
    runCpp(
        r"""
        #include <algorithm>
        #include <atomic>
        #include <cassert>
        #include <cstdint>
        #include <cstring>
        #include <string>
        constexpr int HTTP_CODE_OK = 200, U_FLASH = 0, U_SPIFFS = 100;
        constexpr size_t HDS_OTA_BUFFER_BYTES = 3, HDS_OTA_MANIFEST_MAX_BYTES = 24;
        constexpr unsigned long HDS_OTA_HTTP_TIMEOUT_MS = 50;
        bool tlsLive, streamMissing, failAppend, failReserve, stalled, paused = true;
        bool dirty, allowDirty = true, suspended, wrongPartition, hashOk = true;
        bool allowWrite = true, allowEnd = true;
        unsigned long now;
        int contentLength = 6, starts, commits, aborts, resumes;
        std::string input, written;
        unsigned long millis() { return now; }
        void delay(unsigned long ms) { now += ms; }
        struct String : std::string {
          using std::string::string;
          bool reserve(size_t) { return !failReserve; }
          bool concat(const char *data, size_t count) {
            if (failAppend) return false;
            append(data, count);
            return true;
          }
        };
        struct WiFiClient {
          int available() { return static_cast<int>(input.size()); }
          size_t readBytes(uint8_t *out, size_t count) {
            assert(count <= input.size());
            size_t n = std::min(count, size_t{2});
            memcpy(out, input.data(), n);
            input.erase(0, n);
            return n;
          }
        } stream;
        struct WiFiClientSecure {
          WiFiClientSecure() { tlsLive = true; }
          ~WiFiClientSecure() { tlsLive = false; }
        };
        struct HTTPClient {
          bool borrowed = false;
          ~HTTPClient() { assert(!borrowed || tlsLive); }
          int getSize() { return contentLength; }
          bool connected() { return stalled || !input.empty(); }
          WiFiClient *getStreamPtr() { return streamMissing ? nullptr : &stream; }
          int GET() { return HTTP_CODE_OK; }
          void end() {}
        };
        bool pullOtaBeginHttp(HTTPClient &http, WiFiClientSecure &, const String &) {
          http.borrowed = true;
          return true;
        }
        bool pullOtaManifestUrlAllowed(const String &) { return true; }
        struct PullOtaAsset { String url, sha256; size_t size = 6; };
        struct PullOtaHash {};
        bool otaRuntimeIsPaused() { return paused; }
        bool pullOtaFail(const char *, const char *) { return false; }
        bool pullOtaMarkPendingLittleFsDirty() { return dirty = allowDirty; }
        bool pullOtaLittleFsPartitionSizeMatches(uint32_t size) { return size == 6 && !wrongPartition; }
        void pullOtaPauseFilesystemServices() { suspended = true; }
        void pullOtaResumeFilesystemServices() { ++resumes; }
        bool pullOtaHashBegin(PullOtaHash &) { return true; }
        bool pullOtaHashUpdate(PullOtaHash &, const uint8_t *, size_t) { return true; }
        bool pullOtaHashFinish(PullOtaHash &, uint8_t *) { return true; }
        bool sha256Matches(const uint8_t *, const String &) { return hashOk; }
        void pullOtaDrawProgress(const char *, uint8_t) {}
        struct {
          bool begin(size_t size, int command) {
            assert(size == 6 && (command == U_FLASH || (dirty && suspended)));
            ++starts;
            written.clear();
            return true;
          }
          size_t write(uint8_t *data, size_t len) {
            if (!allowWrite) return 0;
            written.append(reinterpret_cast<const char *>(data), len);
            return len;
          }
          void abort() { ++aborts; }
          bool end(bool partial = false) {
            assert(!partial && written == "abcdef");
            if (allowEnd) ++commits;
            return allowEnd;
          }
        } Update;
        """,
        section(DOWNLOAD, "bool pullOtaReadHttpBody(", "String pullOtaManifestSignatureUrl("),
        section(DOWNLOAD, "bool pullOtaStreamAsset(", "#endif"),
        r"""
        struct PullOtaPendingLittleFs { PullOtaAsset asset; String version; };
        std::atomic<bool> filesystemRecoveryActive{false};
        constexpr unsigned long HDS_OTA_PENDING_WIFI_TIMEOUT_MS = 100;
        bool b_ota = false;
        void pullOtaDraw(const char *, const char *) {}
        bool pullOtaEnsureWifi(unsigned long) {
          assert(filesystemRecoveryActive.load());
          return true;
        }
        bool pullOtaClockReady() { return true; }
        bool pullOtaVerifyPendingLittleFs(const PullOtaPendingLittleFs &) { return true; }
        """,
        section("include/pull_ota.h", "bool pullOtaAttemptPendingLittleFs(", "bool pullOtaResumePendingLittleFs()"),
        r"""
        int main() {
          HTTPClient http;
          String body;
          input = "abcdef";
          assert(pullOtaFetchManifest("url", body) && body == "abcdef");
          uint8_t bytes[6];
          size_t length = 99;
          bool started = false;
          streamMissing = true;
          assert(!pullOtaReadHttpBody(http, body, 6));
          assert(!pullOtaReadHttpBytes(http, bytes, 6, length) && !length);
          assert(!pullOtaStreamAsset({}, U_SPIFFS, "fs", &started) && !dirty && !starts);
          streamMissing = false;
          assert(!pullOtaReadHttpBytes(http, nullptr, 6, length) && !length);
          failReserve = true;
          input = "abcdef";
          assert(!pullOtaFetchManifest("url", body));
          failReserve = false;
          failAppend = true;
          input = "abcdef";
          assert(!pullOtaFetchManifest("url", body));
          failAppend = false;
          input = "abc";
          assert(!pullOtaFetchManifest("url", body));
          input = "abcdef";
          assert(!pullOtaReadHttpBytes(http, bytes, 5, length) && !length);
          assert(pullOtaReadHttpBytes(http, bytes, 6, length) && length == 6);
          assert(memcmp(bytes, "abcdef", 6) == 0);
          contentLength = -1;
          input = "abcdef";
          assert(pullOtaFetchManifest("url", body) && body == "abcdef");
          input = "abcdefg";
          assert(!pullOtaReadHttpBytes(http, bytes, 6, length));
          contentLength = 0;
          assert(!pullOtaStreamAsset({}, U_FLASH, "app") && !starts);
          contentLength = 6;
          input = "abcdef";
          assert(!pullOtaStreamAsset({}, U_SPIFFS, "fs") && !starts);
          wrongPartition = true;
          assert(!pullOtaStreamAsset({}, U_SPIFFS, "fs", &started) && !starts && !dirty);
          wrongPartition = false;
          allowDirty = false;
          assert(!pullOtaStreamAsset({}, U_SPIFFS, "fs", &started) && !starts && !started);
          allowDirty = true;
          input = "abc";
          assert(!pullOtaAttemptPendingLittleFs({}, started) && started && aborts == 1);
          assert(filesystemRecoveryActive.load() && resumes == 0);
          stalled = true;
          assert(!pullOtaStreamAsset({}, U_SPIFFS, "fs", &started) && aborts == 2);
          stalled = false;
          input = "abcdef";
          allowWrite = false;
          assert(!pullOtaStreamAsset({}, U_SPIFFS, "fs", &started) && aborts == 3);
          allowWrite = true;
          input = "abcdef";
          hashOk = false;
          assert(!pullOtaStreamAsset({}, U_SPIFFS, "fs", &started) && aborts == 4);
          hashOk = true;
          input = "abcdef";
          allowEnd = false;
          assert(!pullOtaStreamAsset({}, U_SPIFFS, "fs", &started));
          assert(commits == 0 && resumes == 0);
          allowEnd = true;
          input = "abcdef";
          assert(pullOtaStreamAsset({}, U_SPIFFS, "fs", &started) && commits == 1);
          input = "abcdef";
          assert(pullOtaStreamAsset({}, U_FLASH, "app") && commits == 2);
        }
        """,
    )
    print("OTA HTTP ownership, bounded reads, flash failure and retry checks passed")
