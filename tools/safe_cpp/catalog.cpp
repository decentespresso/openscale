#include "pull_ota_catalog.h"

bool checkCatalog(std::array<int, 10> &entries, uint8_t &count, int candidate) {
  return pullOtaCatalogAdd(entries, count, candidate,
                           [](int left, int right) { return left == right; },
                           [](int left, int right) { return (left > right) - (left < right); });
}
