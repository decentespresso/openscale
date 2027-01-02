#include <unity.h>
#include <string.h>
#include <initializer_list>
#include "pull_ota_catalog.h"
#include "pull_ota_version.h"

void setUp() {}
void tearDown() {}

void testStableVersionsStayStrict() {
  TEST_ASSERT_TRUE(pullOtaVersionIsStable("v3.1.14"));
  TEST_ASSERT_FALSE(pullOtaVersionIsStable("3.1.14-dev"));
  TEST_ASSERT_FALSE(pullOtaVersionIsStable("3.1"));
  TEST_ASSERT_FALSE(pullOtaVersionIsStable("3.1.14.1"));
}

void testDevBuildUsesNumericPrefix() {
  TEST_ASSERT_EQUAL_INT(0, pullOtaCompareVersionPrefixes("3.1.13", "3.1.13-dev"));
  TEST_ASSERT_EQUAL_INT(1, pullOtaCompareVersionPrefixes("3.1.14", "3.1.13-dev"));
  TEST_ASSERT_EQUAL_INT(-1, pullOtaCompareVersionPrefixes("3.1.12", "3.1.13-dev"));
  TEST_ASSERT_EQUAL_INT(0, pullOtaCompareVersionPrefixes("3.1.14", "3.1.13garbage"));
  TEST_ASSERT_EQUAL_INT(0, pullOtaCompareVersionPrefixes("3.1.14-preview.1-custom", "3.1.14"));
  TEST_ASSERT_FALSE(pullOtaVersionIsStable("3.1.14-preview.1-custom"));
}

void testRecoveryVersionsKeepPreviewIdentity() {
  for (const char *version : {"3.1.14", "v3.1.14-preview.3", "3.1.14-rc.1"}) {
    TEST_ASSERT_TRUE(pullOtaVersionIsRelease(version));
  }
  for (const char *version : {"3.1.14-dev", "3.1.14-custom", "3.1.14-preview.3-custom",
                              "3.1.14-preview.", "3.1.14-preview.3/", "3.1.14-preview..3"}) {
    TEST_ASSERT_FALSE(pullOtaVersionIsRelease(version));
  }
  TEST_ASSERT_FALSE(pullOtaVersionIsStable("3.1.14-preview.3"));
  TEST_ASSERT_FALSE(pullOtaVersionIsStable("3.1.14-rc.1"));
}

void testComparisonHandlesVersionBounds() {
  TEST_ASSERT_EQUAL_INT(1, pullOtaCompareVersionPrefixes("v4.0.0", "3.99.99"));
  TEST_ASSERT_EQUAL_INT(0, pullOtaCompareVersionPrefixes("65535.0.0", "65535.0.0-dev"));
  TEST_ASSERT_FALSE(pullOtaVersionIsStable("65536.0.0"));
}

void testVersionPrefixNormalization() {
  char normalized[18];
  TEST_ASSERT_TRUE(pullOtaNormalizeVersionPrefix("v3.1.13", normalized, sizeof(normalized)));
  TEST_ASSERT_EQUAL_STRING("3.1.13", normalized);
  TEST_ASSERT_TRUE(pullOtaNormalizeVersionPrefix("3.1.13", normalized, sizeof(normalized)));
  TEST_ASSERT_EQUAL_STRING("3.1.13", normalized);
  TEST_ASSERT_TRUE(pullOtaNormalizeVersionPrefix("3.1.13-dev", normalized, sizeof(normalized)));
  TEST_ASSERT_EQUAL_STRING("3.1.13", normalized);
  TEST_ASSERT_TRUE(pullOtaNormalizeVersionPrefix("3.1.14-preview.1-custom", normalized, sizeof(normalized)));
  TEST_ASSERT_EQUAL_STRING("3.1.14", normalized);
  TEST_ASSERT_FALSE(pullOtaNormalizeVersionPrefix("3.1", normalized, sizeof(normalized)));
  TEST_ASSERT_FALSE(pullOtaNormalizeVersionPrefix("3.1.13garbage", normalized, sizeof(normalized)));
}

struct TestRelease {
  const char *key;
  const char *version;
};

bool sameRelease(const TestRelease &left, const TestRelease &right) {
  return strcmp(left.key, right.key) == 0 && strcmp(left.version, right.version) == 0;
}

int compareReleaseVersions(const TestRelease &left, const TestRelease &right) {
  return pullOtaCompareVersionPrefixes(left.version, right.version);
}

void testParsedVersionOwnsItsSuffixMarker() {
  char input[] = "3.1.13-dev";
  PullOtaVersionTriplet parsed;
  TEST_ASSERT_TRUE(pullOtaParseVersionPrefix(input, parsed));
  input[6] = '\0';
  TEST_ASSERT_EQUAL_CHAR('-', parsed.suffixMarker);
  TEST_ASSERT_TRUE(pullOtaParseVersionPrefix(input, parsed));
  input[6] = '-';
  TEST_ASSERT_EQUAL_CHAR('\0', parsed.suffixMarker);
}

void testCatalogSortsDeduplicatesAndCaps() {
  std::array<TestRelease, 3> releases{};
  uint8_t count = 0;
  TEST_ASSERT_TRUE(pullOtaCatalogAdd(releases, count, {"hds", "3.1.14"}, sameRelease, compareReleaseVersions));
  TEST_ASSERT_TRUE(pullOtaCatalogAdd(releases, count, {"hds", "3.1.16"}, sameRelease, compareReleaseVersions));
  TEST_ASSERT_TRUE(pullOtaCatalogAdd(releases, count, {"hds", "3.1.15"}, sameRelease, compareReleaseVersions));
  TEST_ASSERT_FALSE(pullOtaCatalogAdd(releases, count, {"hds", "3.1.15"}, sameRelease, compareReleaseVersions));
  TEST_ASSERT_FALSE(pullOtaCatalogAdd(releases, count, {"hds", "3.1.13"}, sameRelease, compareReleaseVersions));
  TEST_ASSERT_EQUAL_UINT8(3, count);
  TEST_ASSERT_EQUAL_STRING("3.1.16", releases[0].version);
  TEST_ASSERT_EQUAL_STRING("3.1.15", releases[1].version);
  TEST_ASSERT_EQUAL_STRING("3.1.14", releases[2].version);
  TEST_ASSERT_TRUE(pullOtaCatalogAdd(releases, count, {"hds", "3.1.17"}, sameRelease, compareReleaseVersions));
  TEST_ASSERT_EQUAL_UINT8(3, count);
  TEST_ASSERT_EQUAL_STRING("3.1.17", releases[0].version);
  TEST_ASSERT_EQUAL_STRING("3.1.16", releases[1].version);
  TEST_ASSERT_EQUAL_STRING("3.1.15", releases[2].version);
}

void testCatalogRejectsInvalidCountBeforeReading() {
  std::array<TestRelease, 1> releases{{{"hds", "3.1.14"}}};
  uint8_t count = 2;
  TEST_ASSERT_FALSE(pullOtaCatalogAdd(releases, count, {"hds", "3.1.15"}, sameRelease, compareReleaseVersions));
  TEST_ASSERT_EQUAL_UINT8(2, count);
  TEST_ASSERT_EQUAL_STRING("3.1.14", releases[0].version);
  std::array<TestRelease, 0> empty{};
  count = 0;
  TEST_ASSERT_FALSE(pullOtaCatalogAdd(empty, count, {"hds", "3.1.15"}, sameRelease, compareReleaseVersions));
  TEST_ASSERT_EQUAL_UINT8(0, count);
}

int main() {
  UNITY_BEGIN();
  RUN_TEST(testStableVersionsStayStrict);
  RUN_TEST(testRecoveryVersionsKeepPreviewIdentity);
  RUN_TEST(testDevBuildUsesNumericPrefix);
  RUN_TEST(testComparisonHandlesVersionBounds);
  RUN_TEST(testVersionPrefixNormalization);
  RUN_TEST(testParsedVersionOwnsItsSuffixMarker);
  RUN_TEST(testCatalogSortsDeduplicatesAndCaps);
  RUN_TEST(testCatalogRejectsInvalidCountBeforeReading);
  return UNITY_END();
}
