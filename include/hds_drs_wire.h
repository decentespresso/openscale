#pragma once

#include <stdint.h>
#include <string.h>
#include <memory>
#include <new>

namespace DrsWire {
constexpr uint8_t version = 1;
constexpr uint16_t limit = 4096;
constexpr uint8_t header = 5;
constexpr uint8_t maxWrite = 70;
constexpr uint8_t fastTransfer = 0x81;
constexpr unsigned long timeout = 3000;
enum Op : uint8_t { Hello = 1, Ping, Start, Stop, Tare, Dose, Target,
                    Begin = 10, Chunk, Commit, Cancel, Preset, Ack = 128, Live = 129, Whole = 130 };
enum Error : uint8_t { Ok, Disabled, Busy, Invalid, Expired, Storage };

inline uint16_t read16(const uint8_t *p) {
  return uint16_t(p[0]) | (uint16_t(p[1]) << 8);
}

struct EspressoProfile {
  uint16_t doseDg;
  uint8_t ratio;

  bool valid() const {
    return doseDg >= 10 && doseDg <= 1000 && doseDg % 5 == 0 && ratio >= 10 && ratio <= 40;
  }
};

inline EspressoProfile startProfile(const uint8_t *p, size_t n) {
  return n == 9 ? EspressoProfile{read16(p + 6), p[8]} : EspressoProfile{};
}

inline uint32_t checksum(const uint8_t *data, size_t size) {
  uint32_t crc = UINT32_MAX;
  for (size_t i = 0; i < size; ++i) {
    crc ^= data[i];
    for (int bit = 0; bit < 8; ++bit) crc = (crc >> 1) ^ ((crc & 1) ? 0xedb88320UL : 0);
  }
  return ~crc;
}

inline bool valid(const uint8_t *p, size_t n) {
  if (!p || n < header || n > maxWrite || p[0] != version || !p[2]) return false;
  const auto seq = read16(p + 3);
  if (p[1] == Chunk) return seq && n > header;
  if (p[1] == Commit) return seq && n == header;
  if (seq) return false;
  switch (p[1]) {
    case Hello: case Ping: case Stop: case Tare: case Cancel: return n == header;
    case Start: return (n == 6 && p[5] <= 1) || (n == 9 && p[5] == 1 && startProfile(p, n).valid());
    case Target: return n == 7 && p[5] <= 1;
    case Dose: return n == 8 && p[5] <= 1 && read16(p + 6) >= 10 && read16(p + 6) <= 1000 && !(read16(p + 6) % 5);
    case Begin: return n == 11 && read16(p + 5) && read16(p + 5) <= limit;
    case Preset: return n == 10 && p[5] != 0;
    default: return false;
  }
}

struct Upload {
  std::unique_ptr<uint8_t[]> bytes;
  uint16_t size = 0, used = 0, next = 0;
  uint8_t id = 0;
  uint32_t crc = 0;
  unsigned long last = 0;

  void expire(unsigned long now) {
    if (bytes && now - last >= timeout) bytes.reset();
  }

  Error receive(const uint8_t *p, size_t length, unsigned long now) {
    expire(now);
    if (!valid(p, length)) return Invalid;
    if (p[1] == Begin) {
      if (bytes) return Busy;
      size = read16(p + 5);
      bytes.reset(new (std::nothrow) uint8_t[size]);
      if (!bytes) return Busy;
      id = p[2];
      crc = read16(p + 7) | (uint32_t(read16(p + 9)) << 16);
      used = 0;
      next = 1;
      last = now;
      return Ok;
    }
    if (!bytes || id != p[2]) return Expired;
    if (read16(p + 3) == next) {
      if (p[1] == Chunk && length - header <= size_t(size - used)) {
        memcpy(bytes.get() + used, p + header, length - header);
        used += length - header;
        ++next;
        last = now;
        return Ok;
      }
      if (p[1] == Commit && used == size && checksum(bytes.get(), size) == crc) return Ok;
    }
    bytes.reset();
    return Invalid;
  }
};

struct Session {
  struct Reply {
    uint8_t bytes[7];
    unsigned long started, attempted;
    bool pending;
  } reply{};
  uint32_t generation = 0;
  unsigned long heartbeat = 0;
  uint8_t notifyFailures = 0, bufferFailures = 0;
  bool active = false;
  bool fragmentsOnly = false;
  Upload upload;

  bool live(uint32_t current, unsigned long now) const {
    return active && current == generation && now - heartbeat < 5000;
  }

  void service(uint32_t current, unsigned long now) {
    if (!live(current, now)) {
      active = false;
      fragmentsOnly = false;
      reply.pending = false;
      upload.bytes.reset();
      generation = current;
    }
    upload.expire(now);
  }
};
}
