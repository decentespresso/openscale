#ifndef PULL_OTA_CATALOG_H
#define PULL_OTA_CATALOG_H

#include <array>
#include <stdint.h>

template <typename Release, std::size_t Capacity, typename SameRelease, typename CompareVersions>
bool pullOtaCatalogAdd(
    std::array<Release, Capacity> &releases,
    uint8_t &count,
    const Release &candidate,
    SameRelease sameRelease,
    CompareVersions compareVersions) {
  static_assert(Capacity <= UINT8_MAX, "OTA release count must fit in uint8_t");
  if (count > Capacity) {
    return false;
  }
  for (uint8_t index = 0; index < count; index++) {
    if (sameRelease(releases[index], candidate)) {
      return false;
    }
  }
  uint8_t insertAt = 0;
  while (insertAt < count && compareVersions(releases[insertAt], candidate) > 0) {
    insertAt++;
  }
  if (insertAt >= Capacity) {
    return false;
  }
  if (count < Capacity) {
    count++;
  }
  for (int index = static_cast<int>(count) - 1; index > static_cast<int>(insertAt); index--) {
    releases[index] = releases[index - 1];
  }
  releases[insertAt] = candidate;
  return true;
}

#endif
