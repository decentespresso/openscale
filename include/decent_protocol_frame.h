#ifndef DECENT_PROTOCOL_FRAME_H
#define DECENT_PROTOCOL_FRAME_H

#include <span>
#include <stddef.h>
#include <stdint.h>

#include "pull_ota_target.h"

static inline uint8_t decentPacketChecksum(std::span<const uint8_t> frame) {
  uint8_t checksum = 0;
  for (size_t i = 0; i + 1 < frame.size(); ++i) {
    checksum ^= frame[i];
  }
  return checksum;
}

static inline bool decentHasChecksummedFrame(std::span<const uint8_t> data, size_t frameLen) {
  if (frameLen < 2 || data.size() < frameLen) {
    return false;
  }
  return data[frameLen - 1] == decentPacketChecksum(data.first(frameLen));
}

static inline size_t decentFixedFrameLength(size_t len, size_t frameLen) {
  return len >= frameLen ? frameLen : 0;
}

static inline size_t decentChecksummedOrShortFrameLength(
    std::span<const uint8_t> data, size_t shortLen, size_t frameLen, bool allowShort) {
  if (decentHasChecksummedFrame(data, frameLen)) {
    return frameLen;
  }
  if (data.size() < shortLen) {
    return 0;
  }
  if (allowShort || data.size() >= frameLen) {
    return shortLen;
  }
  return 0;
}

static inline bool decentTargetedOtaPayloadIsIntact(std::span<const uint8_t> data) {
  if (data.size() < 3) return false;
  const size_t frameLen = 2 + HDS_OTA_TARGET_PAYLOAD_BYTES;
  const auto payload = data.first(data.size() < frameLen ? data.size() : frameLen).subspan(3);
  return pullOtaTargetBytesAreBiased(payload.data(), payload.size());
}

static inline size_t decentCommandFrameLength(std::span<const uint8_t> buffer, size_t len, bool allowShort) {
  if (len == 0 || len > buffer.size()) {
    return 0;
  }
  const auto data = buffer.first(len);
  if (data[0] != 0x03) {
    return 1;
  }
  if (len < 2) {
    return 0;
  }

  switch (data[1]) {
    case 0x0F:
      return decentFixedFrameLength(len, 7);
    case 0x0A:
      if (decentHasChecksummedFrame(data, 7)) {
        return 7;
      }
      if (len < 3) {
        return 0;
      }
      if (data[2] == 0x01) {
        return decentChecksummedOrShortFrameLength(data, 6, 7, allowShort);
      }
      if (data[2] == 0x03 || data[2] == 0x04) {
        return decentChecksummedOrShortFrameLength(data, 4, 7, allowShort);
      }
      return decentChecksummedOrShortFrameLength(data, 3, 7, allowShort);
    case 0x0B:
      return decentChecksummedOrShortFrameLength(data, 3, 7, allowShort);
    case 0x1A:
      return decentFixedFrameLength(len, 3);
    case 0x1B:
      if (len >= 3 && pullOtaTargetByteIsBiased(data[2])) {
        if (!decentTargetedOtaPayloadIsIntact(data)) {
          return 1;
        }
        return decentFixedFrameLength(len, 2 + HDS_OTA_TARGET_PAYLOAD_BYTES);
      }
      return len > 2 || allowShort ? 2 : 0;
#ifdef BUZZER
    case 0x1C:
      return decentFixedFrameLength(len, 3);
#endif
    case 0x1D:
      return decentFixedFrameLength(len, 3);
    case 0x1E:
      return decentFixedFrameLength(len, 4);
    case 0x1F:
      return decentFixedFrameLength(len, 2);
    case 0x20:
      if (len < 3) {
        return 0;
      }
      if (data[2] != 0x01) {
        return 3;
      }
      if (len >= 4) {
        return 4;
      }
      return allowShort ? 3 : 0;
#if defined(ACC_MPU6050) || defined(ACC_BMA400)
    case 0x21:
      return decentFixedFrameLength(len, 2);
#endif
    case 0x22:
      return decentFixedFrameLength(len, 2);
    case 0x25:
      return decentChecksummedOrShortFrameLength(data, 3, 4, allowShort);
    case 0x26:
      return decentChecksummedOrShortFrameLength(data, 3, 4, allowShort);
    default:
      return decentFixedFrameLength(len, 2);
  }
}

#endif
