#ifndef PULL_OTA_VERSION_H
#define PULL_OTA_VERSION_H

#define HDS_OTA_RELEASE_RECOVERY_VERSION 1
#define HDS_OTA_FORWARD_RECOVERY_VERSION 1

#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

struct PullOtaVersionTriplet {
  uint16_t parts[3] = {0, 0, 0};
  char suffixMarker = '\0';
};

inline bool pullOtaParseVersionPrefix(const char *version, PullOtaVersionTriplet &parsed) {
  if (version == nullptr) {
    return false;
  }
  if (*version == 'v' || *version == 'V') {
    version++;
  }
  for (uint8_t part = 0; part < 3; part++) {
    if (*version < '0' || *version > '9') {
      return false;
    }
    uint32_t value = 0;
    while (*version >= '0' && *version <= '9') {
      value = value * 10 + (*version - '0');
      if (value > UINT16_MAX) {
        return false;
      }
      version++;
    }
    parsed.parts[part] = static_cast<uint16_t>(value);
    if (part < 2) {
      if (*version != '.') {
        return false;
      }
      version++;
    }
  }
  parsed.suffixMarker = *version;
  return true;
}

inline bool pullOtaVersionIsStable(const char *version) {
  PullOtaVersionTriplet parsed;
  return pullOtaParseVersionPrefix(version, parsed) && parsed.suffixMarker == '\0';
}

inline bool pullOtaVersionIsRelease(const char *version) {
  PullOtaVersionTriplet parsed;
  if (!pullOtaParseVersionPrefix(version, parsed)) return false;
  if (parsed.suffixMarker == '\0') return true;
  if (parsed.suffixMarker != '-') return false;
  const char *suffix = strchr(version, '-');
  if (strncmp(suffix, "-preview.", 9) == 0) suffix += 9;
  else if (strncmp(suffix, "-rc.", 4) == 0) suffix += 4;
  else return false;
  if (*suffix < '0' || *suffix > '9') return false;
  while (*suffix >= '0' && *suffix <= '9') suffix++;
  return *suffix == '\0';
}

inline bool pullOtaVersionHasComparablePrefix(const char *version, PullOtaVersionTriplet &parsed) {
  return pullOtaParseVersionPrefix(version, parsed) &&
         (parsed.suffixMarker == '\0' || parsed.suffixMarker == '-');
}

inline bool pullOtaNormalizeVersionPrefix(
    const char *version,
    char *normalized,
    size_t normalizedSize) {
  PullOtaVersionTriplet parsed;
  if (normalized == nullptr || normalizedSize == 0 ||
      !pullOtaVersionHasComparablePrefix(version, parsed)) {
    return false;
  }
  int length = snprintf(
      normalized, normalizedSize, "%u.%u.%u",
      parsed.parts[0], parsed.parts[1], parsed.parts[2]);
  return length > 0 && static_cast<size_t>(length) < normalizedSize;
}

inline bool pullOtaTryCompareVersionPrefixes(const char *left, const char *right, int &order) {
  PullOtaVersionTriplet leftParsed;
  PullOtaVersionTriplet rightParsed;
  if (!pullOtaVersionHasComparablePrefix(left, leftParsed) ||
      !pullOtaVersionHasComparablePrefix(right, rightParsed)) {
    return false;
  }
  for (uint8_t part = 0; part < 3; part++) {
    if (leftParsed.parts[part] != rightParsed.parts[part]) {
      order = leftParsed.parts[part] < rightParsed.parts[part] ? -1 : 1;
      return true;
    }
  }
  order = 0;
  return true;
}

inline int pullOtaCompareVersionPrefixes(const char *left, const char *right) {
  int order = 0;
  return pullOtaTryCompareVersionPrefixes(left, right, order) ? order : 0;
}

#endif
