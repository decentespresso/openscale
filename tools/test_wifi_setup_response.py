import os
from pathlib import Path
import shutil
import subprocess
import tempfile


ROOT = Path(__file__).resolve().parents[1]

APP = r'''
#pragma once
#include <cstdint>

struct esp_app_desc_t { uint8_t app_elf_sha256[32]; };
esp_app_desc_t app{{0x01, 0x23, 0x45, 0x67, 0x89, 0xab, 0xcd, 0xef}};
const esp_app_desc_t *esp_app_get_description() { return &app; }
'''

JSON = r'''
#include <cstring>
#include <string>

struct JsonDocument {
  std::string value;
  bool overflow = false;
  bool shortWrite = false;
  bool overflowed() const { return overflow; }
};
size_t measureJson(const JsonDocument &json) { return json.value.size(); }
size_t serializeJson(const JsonDocument &json, char *bytes, size_t capacity) {
  if (capacity != json.value.size()) return 0;
  const size_t count = capacity - json.shortWrite;
  memcpy(bytes, json.value.data(), count);
  return count;
}
'''

SERVER = r'''
#include <algorithm>
#include <cassert>
#include <cstdint>
#include <memory>
#include <string>
#include <vector>

#define PROGMEM
enum { HTTP_GET, HTTP_HEAD };
enum State { RESPONSE_SETUP, RESPONSE_HEADERS, RESPONSE_CONTENT, RESPONSE_WAIT_ACK, RESPONSE_END, RESPONSE_FAILED };
struct String : std::string {
  using std::string::string;
  explicit String(size_t n) : std::string(std::to_string(n)) {}
};
struct Header {
  String key, text;
  const String &name() const { return key; }
  const String &value() const { return text; }
};
struct AsyncClient {
  unsigned timeout = 0;
  size_t room = 17, maxWrite = 11;
  bool stalled = true;
  const char *asset = nullptr;
  size_t headerLength = 0;
  std::string queued, sent;
  void setRxTimeout(unsigned seconds) { timeout = seconds; }
  size_t space() const { return room; }
  size_t add(const char *data, size_t count) {
    const size_t offset = sent.size() + queued.size();
    if (asset && offset >= headerLength) assert(data == asset + (offset - headerLength));
    assert(count < room);
    const auto accepted = std::min(maxWrite, count);
    queued.append(data, accepted);
    room -= accepted;
    return accepted;
  }
  bool send() {
    if (stalled) return false;
    sent += queued;
    queued.clear();
    return true;
  }
};
struct AsyncWebServerRequest;
std::string failedHeader;
struct AsyncWebServerResponse {
  int _code = 0;
  String _contentType;
  size_t _contentLength = 0, _writtenLength = 0, _sentLength = 0, _ackedLength = 0;
  State _state = RESPONSE_SETUP;
  bool truncate = false;
  std::vector<Header> headers;
  virtual ~AsyncWebServerResponse() = default;
  virtual bool _sourceValid() const = 0;
  virtual void _respond(AsyncWebServerRequest *) = 0;
  virtual size_t _ack(AsyncWebServerRequest *, size_t, uint32_t) = 0;
  bool _finished() const { return _state > RESPONSE_WAIT_ACK; }
  const char *responseCodeToString(int code) const {
    return code == 304 ? "Not Modified" : code == 200 ? "OK" : "Accepted";
  }
  const auto &getHeaders() const { return headers; }
  const Header *getHeader(const char *name) const {
    for (const auto &header : headers) if (header.key == name) return &header;
    return nullptr;
  }
  void addHeader(const char *key, const char *text) {
    headers.push_back({key, failedHeader == key ? "" : text});
  }
  void _assembleHead(String &result, uint8_t version) {
    if (version) addHeader("Accept-Ranges", "none");
    addHeader("Content-Length", String(_contentLength).c_str());
    addHeader("Content-Type", _contentType.c_str());
    result = version ? "HTTP/1.1 " : "HTTP/1.0 ";
    result += std::to_string(_code) + " " + responseCodeToString(_code) + "\r\n";
    for (const auto &header : headers) result += header.key + ": " + header.text + "\r\n";
    if (!truncate) result += "\r\n";
  }
};
struct AsyncWebServerRequest {
  AsyncClient tcp;
  String condition;
  int verb = HTTP_GET, fallback = 0;
  uint8_t httpVersion = 1;
  std::unique_ptr<AsyncWebServerResponse> response;
  AsyncClient *client() { return &tcp; }
  const String &header(const char *name) const {
    assert(std::string(name) == "If-None-Match");
    return condition;
  }
  int method() const { return verb; }
  uint8_t version() const { return httpVersion; }
  void send(AsyncWebServerResponse *r) { assert(r && r->_sourceValid()); response.reset(r); }
  void send(int code, const char *, const char *) { fallback = code; }
};
'''

CASES = r'''
#include <esp_app_desc.h>
#include "wifi_setup_response.h"
#include "wifi_setup_page.h"

WIFI_SEND_JSON

void checkJson(int code) {
  AsyncWebServerRequest req;
  req.condition = "\"0123456789abcdef-js\"";
  const auto body = std::string("{\"value\":\"") + std::string(2090, 'x') + "\"}";
  wifiSendJson(&req, code, JsonDocument{body});
  assert(req.response && !req.fallback);
  auto &tcp = req.tcp;
  tcp.stalled = false;
  req.response->_respond(&req);
  size_t acked = 0;
  while (!req.response->_finished()) {
    const auto count = tcp.sent.size() - acked;
    assert(count && acked < body.size() + 256);
    acked += count;
    tcp.room += count;
    req.response->_ack(&req, count, 0);
  }
  std::string expected = code == 202 ? "HTTP/1.1 202 Accepted\r\n" : "HTTP/1.1 200 OK\r\n";
  expected += "Connection: close\r\nCache-Control: no-store\r\nAccept-Ranges: none\r\n";
  expected += "Content-Length: " + std::to_string(body.size()) + "\r\n";
  expected += "Content-Type: application/json\r\n\r\n" + body;
  assert(tcp.sent == expected && acked == expected.size());
}

template<const auto &Asset>
void transfer(const char *mime, bool noStore, int verb, uint8_t version,
              const char *tag, const char *condition = "", bool notModified = false) {
  AsyncWebServerRequest req;
  req.condition = condition;
  req.verb = verb;
  req.httpVersion = version;
  WifiSetupResponse::sendAsset<Asset>(&req, mime, noStore);
  std::string expected = version ? "HTTP/1.1 " : "HTTP/1.0 ";
  expected += notModified ? "304 Not Modified\r\n" : "200 OK\r\n";
  expected += "Connection: close\r\n";
  if (noStore) expected += "Cache-Control: no-store\r\n";
  if (tag) {
    expected += "Cache-Control: private, no-cache, must-revalidate\r\n";
    expected += "ETag: " + std::string(tag) + "\r\n";
  }
  if (version) expected += "Accept-Ranges: none\r\n";
  expected += "Content-Length: " + std::to_string(sizeof(Asset) - 1) + "\r\n";
  expected += "Content-Type: " + std::string(mime) + "\r\n\r\n";
  auto &tcp = req.tcp;
  tcp.asset = Asset;
  tcp.headerLength = expected.size();
  if (verb == HTTP_GET && !notModified) expected.append(Asset, sizeof(Asset) - 1);
  auto &response = *req.response;
  response._respond(&req);
  assert(tcp.timeout && tcp.sent.empty() && !tcp.queued.empty());
  size_t acked = 0;
  for (size_t step = 0; !response._finished(); ++step) {
    assert(step < expected.size() * 2);
    const auto count = std::min<size_t>(tcp.sent.size() - acked, 13);
    tcp.room += count;
    acked += count;
    tcp.maxWrite = step % 5 ? 7 : 0;
    tcp.stalled = step % 4 == 0;
    if (count || tcp.space()) response._ack(&req, count, 0);
  }
  assert(response._state == RESPONSE_END && tcp.queued.empty());
  assert(tcp.sent == expected && acked == expected.size());
}

int main() {
  checkJson(200);
  checkJson(202);
  for (const auto &invalid : {JsonDocument{"{}", true}, JsonDocument{"{}", false, true}}) {
    AsyncWebServerRequest failed;
    wifiSendJson(&failed, 202, invalid);
    assert(!failed.response && failed.fallback == 503);
  }
  const char *scriptTag = "\"0123456789abcdef-js\"";
  const char *styleTag = "\"0123456789abcdef-css\"";
  for (int verb : {HTTP_GET, HTTP_HEAD}) for (int version : {0, 1}) {
    transfer<HDS_WIFI_SETUP_SCRIPT>("application/javascript", false, verb, version, scriptTag);
    transfer<HDS_WIFI_SETUP_STYLE>("text/css", false, verb, version, styleTag);
    transfer<HDS_WIFI_SETUP_SCRIPT>("application/javascript", false, verb, version, scriptTag, scriptTag, true);
    transfer<HDS_WIFI_SETUP_STYLE>("text/css", false, verb, version, styleTag, styleTag, true);
    transfer<HDS_WIFI_SETUP_SCRIPT>("application/javascript", false, verb, version, scriptTag, styleTag);
    transfer<HDS_WIFI_SETUP_PAGE>("text/html", true, verb, version, nullptr, scriptTag);
  }
  app.app_elf_sha256[7] = 0xfe;
  transfer<HDS_WIFI_SETUP_SCRIPT>("application/javascript", false, HTTP_GET, 1, "\"0123456789abcdfe-js\"", scriptTag);
  for (const char *name : {"ETag", "Cache-Control"}) {
    failedHeader = name;
    for (const char *condition : {"", styleTag, "\"0123456789abcdfe-css\""}) {
      AsyncWebServerRequest failed;
      failed.condition = condition;
      WifiSetupResponse::sendAsset<HDS_WIFI_SETUP_STYLE>(&failed, "text/css");
      assert(!failed.response && failed.fallback == 503);
    }
  }
  failedHeader.clear();
  app = {};
  transfer<HDS_WIFI_SETUP_SCRIPT>("application/javascript", false, HTTP_GET, 1, nullptr, "\"0000000000000000-js\"");
  AsyncWebServerRequest req;
  WifiSetupResponse::sendAsset<HDS_WIFI_SETUP_PAGE>(&req, "text/html", true);
  req.response->truncate = true;
  req.response->_respond(&req);
  req.response->_ack(&req, 0, 0);
  assert(req.response->_state == RESPONSE_FAILED && req.tcp.timeout == 1);
  assert(req.tcp.sent.empty() && req.tcp.queued.empty());
}
'''


def main():
    compiler = shutil.which("g++") or shutil.which("clang++")
    assert compiler, "g++ or clang++ is required"
    routes = (ROOT / "include/wifi_setup_routes.h").read_text(encoding="utf-8")
    send = routes[routes.index("static void wifiSendJson("):routes.index("static bool parseWifiSetupCredentials(")]
    with tempfile.TemporaryDirectory() as directory:
        root = Path(directory)
        (root / "esp_app_desc.h").write_text(APP, encoding="utf-8")
        (root / "ArduinoJson.h").write_text(JSON, encoding="utf-8")
        (root / "ESPAsyncWebServer.h").write_text(SERVER, encoding="utf-8")
        binary = root / ("response.exe" if os.name == "nt" else "response")
        subprocess.run([compiler, "-std=c++17", "-Wall", "-Wextra", "-Werror",
                        "-I", directory, "-I", str(ROOT / "include"), "-x", "c++", "-", "-o", str(binary)],
                       input=CASES.replace("WIFI_SEND_JSON", send), text=True, check=True)
        subprocess.run([str(binary)], check=True)
    print("WiFi setup response bytes, flash source, short writes and stalls passed")


if __name__ == "__main__":
    main()
