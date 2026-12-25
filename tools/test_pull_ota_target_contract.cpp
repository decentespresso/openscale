#include <assert.h>
#include <string.h>

#include "decent_protocol_frame.h"
#include "pull_ota_target.h"

static bool parses(const char *text, uint8_t major, uint8_t minor, uint8_t patch) {
  PullOtaTargetVersion target;
  if (!pullOtaParseTargetVersion(text, strlen(text), target)) {
    return false;
  }
  return target.present && target.major == major && target.minor == minor &&
         target.patch == patch;
}

static bool rejects(const char *text) {
  PullOtaTargetVersion target;
  return !pullOtaParseTargetVersion(text, strlen(text), target);
}

static void assertTargetWaitsForPayload(const uint8_t (&request)[5]) {
  for (size_t length = 1; length < 5; length++) {
    assert(decentCommandFrameLength(request, length, false) == 0);
  }
  assert(decentCommandFrameLength(request, 5, false) == 5);

  const uint8_t stream[] = {
      0x03, 0x22, 0x03, 0x22, 0x03, 0x22, 0x03, 0x22, 0x03, 0x22,
      0x03, 0x22, 0x03, 0x22, 0x03, 0x22, 0x03, 0x22, 0x03, 0x22,
      0x03, 0x22, 0x03, 0x22, 0x03, 0x22, 0x03, 0x22, 0x03, 0x22,
      request[0], request[1], request[2], request[3], request[4]};
  for (size_t offset = 0; offset < 30; offset += 2) {
    assert(decentCommandFrameLength(std::span(stream).subspan(offset), 32 - offset, false) == 2);
  }
  assert(decentCommandFrameLength(std::span(stream).subspan(30), 2, false) == 0);
  assert(decentCommandFrameLength(std::span(stream).subspan(30), sizeof(stream) - 30, false) == 5);
}

int main() {
  PullOtaTargetVersion absent = pullOtaNoTargetVersion();
  assert(!absent.present);
  assert(!pullOtaTargetIsAssignedCustomBuild(absent));
  const uint8_t customRequest[] = {0x03, 0x1B, 0x80, 0x80, 0x80};
  assertTargetWaitsForPayload(customRequest);
  assert(decentCommandFrameLength(customRequest, sizeof(customRequest), false) == 5);
  assert(decentCommandFrameLength(customRequest, 3, false) == 0);
  assert(decentCommandFrameLength(customRequest, 4, false) == 0);
  const uint8_t customThenCommand[] = {0x03, 0x1B, 0x80, 0x80, 0x80, 0x03, 0x22};
  assert(decentCommandFrameLength(customThenCommand, sizeof(customThenCommand), false) == 5);
  assert(decentCommandFrameLength(std::span(customThenCommand).subspan(5), 2, false) == 2);
  assert(pullOtaTargetIsAssignedCustomBuild(pullOtaTargetFromBiasedBytes(customRequest + 2)));
  assert(!pullOtaTargetIsAssignedCustomBuild(pullOtaMakeTargetVersion(3, 1, 14)));
  assert(!pullOtaTargetIsAssignedCustomBuild(pullOtaMakeTargetVersion(0, 0, 1)));

  char buffer[HDS_OTA_TARGET_VERSION_BUFFER_BYTES];
  assert(!pullOtaFormatTargetVersion(absent, buffer, sizeof(buffer)));

  assert(pullOtaFormatTargetVersion(
      pullOtaMakeTargetVersion(3, 1, 13), buffer, sizeof(buffer)));
  assert(strcmp(buffer, "3.1.13") == 0);

  assert(pullOtaFormatTargetVersion(
      pullOtaMakeTargetVersion(127, 127, 127), buffer, sizeof(buffer)));
  assert(strcmp(buffer, "127.127.127") == 0);

  assert(parses("3.1.13", 3, 1, 13));
  assert(parses("v3.1.13", 3, 1, 13));
  assert(parses("V3.1.15", 3, 1, 15));
  assert(parses("  3.1.13  ", 3, 1, 13));
  assert(parses("0.0.0", 0, 0, 0));
  assert(parses("127.127.127", 127, 127, 127));

  assert(rejects(""));
  assert(rejects("   "));
  assert(rejects("3.1"));
  assert(rejects("3"));
  assert(rejects("3.1.15-rc1"));
  assert(rejects("3.1.13-dev"));
  assert(rejects("v3.1.15.2"));
  assert(rejects("3.1."));
  assert(rejects(".1.13"));
  assert(rejects("3..13"));
  assert(rejects("128.1.13"));
  assert(rejects("3.128.13"));
  assert(rejects("3.1.128"));
  assert(rejects("3.1.13x"));
  assert(rejects("v"));

  PullOtaTargetVersion roundTrip;
  assert(pullOtaFormatTargetVersion(
      pullOtaMakeTargetVersion(3, 1, 13), buffer, sizeof(buffer)));
  assert(pullOtaParseTargetVersion(buffer, strlen(buffer), roundTrip));
  assert(roundTrip.present && roundTrip.major == 3 && roundTrip.minor == 1 &&
         roundTrip.patch == 13);

  assert(pullOtaEncodeTargetByte(3) == 0x83);
  assert(pullOtaEncodeTargetByte(1) == 0x81);
  assert(pullOtaEncodeTargetByte(13) == 0x8D);
  assert(pullOtaEncodeTargetByte(0) == 0x80);
  assert(pullOtaEncodeTargetByte(127) == 0xFF);

  assert(!pullOtaTargetByteIsBiased(0x03));
  assert(!pullOtaTargetByteIsBiased(0x1B));
  assert(!pullOtaTargetByteIsBiased(0x7F));
  assert(pullOtaTargetByteIsBiased(0x80));
  assert(pullOtaTargetByteIsBiased(0x83));
  assert(pullOtaTargetByteIsBiased(0xFF));

  const uint8_t biased[3] = {0x83, 0x81, 0x8D};
  PullOtaTargetVersion decoded = pullOtaTargetFromBiasedBytes(biased);
  assert(decoded.present && decoded.major == 3 && decoded.minor == 1 &&
         decoded.patch == 13);

  const uint8_t bare[] = {0x03, 0x1B};
  assert(decentCommandFrameLength(bare, sizeof(bare), false) == 0);
  assert(decentCommandFrameLength(bare, sizeof(bare), true) == 2);

  const uint8_t bareThenCommand[] = {0x03, 0x1B, 0x03, 0x22};
  assert(decentCommandFrameLength(bareThenCommand, sizeof(bareThenCommand), false) == 2);
  assert(decentCommandFrameLength(std::span(bareThenCommand).subspan(2), 2, false) == 2);

  const uint8_t targeted[] = {0x03, 0x1B, 0x83, 0x81, 0x8D};
  assertTargetWaitsForPayload(targeted);
  assert(decentCommandFrameLength(targeted, sizeof(targeted), false) == 5);

  const uint8_t partial[] = {0x03, 0x1B, 0x83};
  assert(decentCommandFrameLength(partial, sizeof(partial), false) == 0);

  const uint8_t truncatedOneByte[] = {0x03, 0x1B, 0x83, 0x03, 0x22};
  assert(decentCommandFrameLength(truncatedOneByte, sizeof(truncatedOneByte), false) == 1);
  assert(decentCommandFrameLength(std::span(truncatedOneByte).subspan(1), 4, false) == 1);
  assert(decentCommandFrameLength(std::span(truncatedOneByte).subspan(2), 3, false) == 1);
  assert(decentCommandFrameLength(std::span(truncatedOneByte).subspan(3), 2, false) == 2);

  const uint8_t truncatedTwoBytes[] = {0x03, 0x1B, 0x83, 0x81, 0x03, 0x22};
  assert(decentCommandFrameLength(truncatedTwoBytes, sizeof(truncatedTwoBytes), false) == 1);
  assert(decentCommandFrameLength(std::span(truncatedTwoBytes).subspan(4), 2, false) == 2);

  const uint8_t stillWaiting[] = {0x03, 0x1B, 0x83, 0x81};
  assert(decentCommandFrameLength(stillWaiting, sizeof(stillWaiting), false) == 0);

  assert(pullOtaTargetBytesAreBiased(biased, 3));
  const uint8_t mixed[3] = {0x83, 0x03, 0x22};
  assert(!pullOtaTargetBytesAreBiased(mixed, 3));
  assert(!pullOtaTargetBytesAreBiased(NULL, 3));

  return 0;
}
