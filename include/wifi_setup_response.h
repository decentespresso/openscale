#pragma once

#include <ArduinoJson.h>
#include <ESPAsyncWebServer.h>
#include <algorithm>
#include <cstring>
#include <iterator>
#include <memory>
#include <new>
#include <utility>

class WifiSetupResponse final : public AsyncWebServerResponse {
  std::unique_ptr<char[]> ownedBody;
  const char *const data;
  const char *const mime;
  const bool noStore;
  bool flushPending = false;
  String head;

  WifiSetupResponse(int code, const char *type, const char *content, size_t length, bool preventCache)
      : data(content), mime(type), noStore(preventCache) {
    _code = code;
    _contentType = type;
    _contentLength = length;
    addHeader("Connection", "close");
    if (noStore) addHeader("Cache-Control", "no-store");
  }

  bool matches(const char *name, const char *value) const {
    const auto *header = getHeader(name);
    return header && header->value() == value;
  }

  bool validHead(uint8_t version) const {
    size_t expected = sizeof("HTTP/1.1 200 \r\n\r\n") - 1 + strlen(responseCodeToString(_code));
    for (const auto &header : getHeaders()) {
      expected += header.name().length() + header.value().length() + 4;
    }
    return head.length() == expected && matches("Connection", "close") &&
           (!version || matches("Accept-Ranges", "none")) &&
           matches("Content-Length", String(_contentLength).c_str()) &&
           matches("Content-Type", mime) && (!noStore || matches("Cache-Control", "no-store"));
  }

  static size_t addWithPollRoom(AsyncClient *client, const char *bytes, size_t count) {
    const size_t room = client->space();
    return room > 1 ? client->add(bytes, std::min(room - 1, count)) : 0;
  }

public:
  template<const auto &Asset>
  static void sendAsset(AsyncWebServerRequest *request, const char *type, bool noStore = false) {
    auto *response = new (std::nothrow) WifiSetupResponse(200, type, Asset, std::size(Asset) - 1, noStore);
    if (response) request->send(response);
    else request->send(503, "text/plain", "low memory, retry");
  }

  static WifiSetupResponse *makeJson(int code, const JsonDocument &json) {
    if (json.overflowed()) return nullptr;
    const size_t length = measureJson(json);
    std::unique_ptr<char[]> bytes(new (std::nothrow) char[length]);
    if (!bytes || serializeJson(json, bytes.get(), length) != length) return nullptr;
    auto *response = new (std::nothrow) WifiSetupResponse(code, "application/json", bytes.get(), length, true);
    if (response) response->ownedBody = std::move(bytes);
    return response;
  }

  bool _sourceValid() const override {
    return data && mime;
  }

  void _respond(AsyncWebServerRequest *request) override {
    _state = RESPONSE_HEADERS;
    _assembleHead(head, request->version());
    if (!validHead(request->version())) {
      _state = RESPONSE_FAILED;
      request->client()->setRxTimeout(1);
      return;
    }
    request->client()->setRxTimeout(30);
    _ack(request, 0, 0);
  }

  size_t _ack(AsyncWebServerRequest *request, size_t len, uint32_t) override {
    if (_finished()) return 0;
    _ackedLength += len;
    const size_t before = _writtenLength;
    auto *client = request->client();
    if (_state == RESPONSE_HEADERS) {
      _writtenLength += addWithPollRoom(client, head.c_str() + _writtenLength, head.length() - _writtenLength);
      if (_writtenLength == head.length()) {
        _state = request->method() == HTTP_HEAD ? RESPONSE_WAIT_ACK : RESPONSE_CONTENT;
      }
    }
    if (_state == RESPONSE_CONTENT) {
      const size_t accepted = addWithPollRoom(client, data + _sentLength, _contentLength - _sentLength);
      _sentLength += accepted;
      _writtenLength += accepted;
      if (_sentLength == _contentLength) _state = RESPONSE_WAIT_ACK;
    }
    const size_t added = _writtenLength - before;
    if (added || flushPending) flushPending = !client->send();
    if (_state == RESPONSE_WAIT_ACK && !flushPending && _ackedLength >= _writtenLength) _state = RESPONSE_END;
    return added;
  }
};
