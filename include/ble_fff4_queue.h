#ifndef BLE_FFF4_QUEUE_H
#define BLE_FFF4_QUEUE_H

#include <stddef.h>
#include <stdint.h>

struct BleFff4Packet {
  uint8_t bytes[41];
  uint8_t length;
};

struct BleFff4Queue {
  static constexpr size_t capacity = 8;
  BleFff4Packet packets[capacity];
  size_t head = 0;
  size_t count = 0;
  bool scheduled = false;

  void clear() volatile {
    count = 0;
  }

  bool push(const uint8_t *data, size_t length) volatile {
    if (count == capacity || !data || !length || length > sizeof(packets[0].bytes)) return false;
    volatile auto &packet = packets[(head + count) % capacity];
    packet.length = static_cast<uint8_t>(length);
    for (size_t i = 0; i < length; ++i) packet.bytes[i] = data[i];
    count = count + 1;
    return true;
  }

  bool pop(BleFff4Packet &packet) volatile {
    if (!count) return false;
    packet.length = packets[head].length;
    for (size_t i = 0; i < packet.length; ++i) packet.bytes[i] = packets[head].bytes[i];
    head = (head + 1) % capacity;
    count = count - 1;
    return true;
  }
};

#endif
