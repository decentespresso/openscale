#ifndef OLED_TRANSPORT_H
#define OLED_TRANSPORT_H

#include <clib/u8x8.h>

struct OledTransport {
  u8x8_msg_cb driver = nullptr;
  bool asleep = false;

  uint8_t send(u8x8_t *display, uint8_t message, uint8_t value, void *data) {
    if (message == U8X8_MSG_DISPLAY_DRAW_TILE && asleep) return 1;
    const uint8_t handled = driver(display, message, value, data);
    if (handled && message == U8X8_MSG_DISPLAY_SET_POWER_SAVE) asleep = value != 0;
    if (handled && message == U8X8_MSG_DISPLAY_INIT) asleep = false;
    return handled;
  }
};

#endif
