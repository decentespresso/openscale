#ifndef OLED_TRANSPORT_H
#define OLED_TRANSPORT_H

#include <clib/u8x8.h>
#include <string.h>

struct OledTransport {
  u8x8_msg_cb driver = nullptr;
  bool asleep = false;

  uint8_t send(u8x8_t *display, uint8_t message, uint8_t value, void *data) {
    if (message == U8X8_MSG_DISPLAY_DRAW_TILE) {
      if (asleep) return 1;
      return sendTiles(display, value, *static_cast<u8x8_tile_t *>(data));
    }
    if (message == U8X8_MSG_DISPLAY_INIT || message == U8X8_MSG_DISPLAY_SET_POWER_SAVE ||
        message == U8X8_MSG_DISPLAY_SET_FLIP_MODE) {
      validRows = 0;
    }
    const uint8_t handled = driver(display, message, value, data);
    if (handled && message == U8X8_MSG_DISPLAY_SET_POWER_SAVE) asleep = value != 0;
    if (handled && message == U8X8_MSG_DISPLAY_INIT) asleep = false;
    return handled;
  }

private:
  static constexpr uint8_t rows = 8;
  static constexpr uint8_t tilesPerRow = 16;
  static constexpr uint8_t tileBytes = 8;
  uint8_t validRows = 0;
  unsigned long lastRepair = 0;
  uint8_t shadow[rows][tilesPerRow * tileBytes] = {};

  uint8_t sendTiles(u8x8_t *display, uint8_t repeat, u8x8_tile_t tile) {
    if (repeat != 1 || tile.x_pos != 0 || tile.cnt != tilesPerRow || tile.y_pos >= rows) {
      validRows = 0;
      return driver(display, U8X8_MSG_DISPLAY_DRAW_TILE, repeat, &tile);
    }
    if (tile.y_pos == 0) {
      const unsigned long now = millis();
      if (validRows != 0xff || now - lastRepair >= 1000) {
        validRows = 0;
        lastRepair = now;
      }
    }

    const uint8_t rowBit = 1u << tile.y_pos;
    auto &previous = shadow[tile.y_pos];
    if (validRows & rowBit) {
      if (memcmp(previous, tile.tile_ptr, sizeof(previous)) == 0) return 1;
      const auto unchanged = [&](uint8_t column) {
        const uint8_t offset = column * tileBytes;
        return memcmp(previous + offset, tile.tile_ptr + offset, tileBytes) == 0;
      };
      uint8_t first = 0;
      uint8_t end = tilesPerRow;
      while (first + 1 < end && unchanged(first)) ++first;
      while (end > first + 1 && unchanged(end - 1)) --end;
      tile.x_pos = first;
      tile.cnt = end - first;
      tile.tile_ptr += first * tileBytes;
    }

    const uint8_t handled = driver(display, U8X8_MSG_DISPLAY_DRAW_TILE, 1, &tile);
    if (handled) {
      memcpy(previous + tile.x_pos * tileBytes, tile.tile_ptr, tile.cnt * tileBytes);
      validRows |= rowBit;
    } else {
      validRows = 0;
    }
    return handled;
  }
};

#endif
