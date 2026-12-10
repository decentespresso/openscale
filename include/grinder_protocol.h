#ifndef GRINDER_PROTOCOL_H
#define GRINDER_PROTOCOL_H

#include <stddef.h>
#include <stdint.h>
#include <math.h>
#include <stdio.h>
#include <string.h>

#ifndef GRINDER_TCP_MAX_LINE_LENGTH
#define GRINDER_TCP_MAX_LINE_LENGTH 96
#endif

#define GRINDER_TARGET_DEFAULT_GRAMS 15.0f
#define GRINDER_TARGET_MIN_GRAMS 10.0f
#define GRINDER_TARGET_MAX_GRAMS 200.0f
#define GRINDER_SAFETY_DEFAULT_GRAMS 2.0f
#define GRINDER_SAFETY_MAX_GRAMS 10.0f
#define GRINDER_MIN_CUTOFF_GRAMS 5.0f
#define GRINDER_CUTOFF_ZERO_EXIT_PROTECTION_MS 1500
#define GRINDER_DEFAULT_MAX_RATE_GPS 6.0f
#define GRINDER_MIN_RATE_GPS 3.0f
#define GRINDER_MAX_RATE_GPS 15.0f
#define GRINDER_HEARTBEAT_INTERVAL_MS 500
#define GRINDER_HEARTBEAT_RESPONSE_TIMEOUT_MS 500
#define GRINDER_HEARTBEAT_MAX_MISSES 3
#define GRINDER_HEARTBEAT_MAX_SILENCE_MS 1750
#define GRINDER_RUNTIME_RECONNECT_INTERVAL_MS 6000
#define GRINDER_RUNTIME_RECOVERY_DELAY_MS 2250
#define GRINDER_RUNTIME_BUSY_BACKOFF_MS 500
#define GRINDER_RUNTIME_BUSY_FAST_RETRIES 2
#define GRINDER_RUNTIME_BUSY_RETRY_INTERVAL_MS 10000

struct GrinderRecoveryState {
  bool active;
  uint8_t fastBusyRetries;
};

static inline GrinderRecoveryState grinderRecoveryStart() {
  return { true, 0 };
}

static inline GrinderRecoveryState grinderRecoveryComplete() {
  return { false, 0 };
}

static inline bool grinderRecoveryCanRetryBusy(GrinderRecoveryState state) {
  return state.active && state.fastBusyRetries < GRINDER_RUNTIME_BUSY_FAST_RETRIES;
}

static inline GrinderRecoveryState grinderRecoveryRecordBusy(GrinderRecoveryState state) {
  if (grinderRecoveryCanRetryBusy(state)) {
    state.fastBusyRetries++;
  }
  return state;
}

static inline uint32_t grinderRecoveryBusyDelay(GrinderRecoveryState state) {
  return grinderRecoveryCanRetryBusy(state) ? GRINDER_RUNTIME_BUSY_BACKOFF_MS : GRINDER_RUNTIME_BUSY_RETRY_INTERVAL_MS;
}

static inline bool grinderReconnectDue(uint32_t lastAttemptAt, uint32_t delayMs, uint32_t now) {
  return now - lastAttemptAt >= delayMs;
}

static inline bool grinderHeartbeatLost(uint8_t missedResponses, uint32_t lastValidResponseAt, uint32_t now) {
  return missedResponses >= GRINDER_HEARTBEAT_MAX_MISSES ||
         now - lastValidResponseAt >= GRINDER_HEARTBEAT_MAX_SILENCE_MS;
}

enum GrinderTcpResponseKind {
  GRINDER_TCP_RESPONSE_INVALID,
  GRINDER_TCP_RESPONSE_OK,
  GRINDER_TCP_RESPONSE_BUSY,
  GRINDER_TCP_RESPONSE_ERR
};

struct GrinderTcpResponse {
  GrinderTcpResponseKind kind;
  char plugMac[18];
  bool relayOn;
  char reason[24];
};

static inline bool grinderIsUpperHex(char value) {
  return ((value >= '0') && (value <= '9')) || ((value >= 'A') && (value <= 'F'));
}

static inline bool grinderIsMac(const char *value) {
  if (value == nullptr || strlen(value) != 17) {
    return false;
  }
  for (uint8_t i = 0; i < 17; i++) {
    const bool separator = (i == 2) || (i == 5) || (i == 8) || (i == 11) || (i == 14);
    if (separator) {
      if (value[i] != ':') {
        return false;
      }
    } else if (!grinderIsUpperHex(value[i])) {
      return false;
    }
  }
  return true;
}

static inline void grinderClearResponse(GrinderTcpResponse *response) {
  response->kind = GRINDER_TCP_RESPONSE_INVALID;
  response->plugMac[0] = 0;
  response->relayOn = false;
  response->reason[0] = 0;
}

static inline bool grinderCopyReason(char *output, size_t outputSize, const char *input) {
  if (output == nullptr || outputSize == 0 || input == nullptr || input[0] == 0) {
    return false;
  }
  size_t inputLength = strlen(input);
  if (inputLength >= outputSize) {
    return false;
  }
  for (size_t i = 0; i < inputLength; i++) {
    const char c = input[i];
    if (c <= 32 || c > 126) {
      return false;
    }
  }
  memcpy(output, input, inputLength + 1);
  return true;
}

static inline bool grinderCopyMac(char *output, const char *input) {
  if (!grinderIsMac(input)) {
    return false;
  }
  memcpy(output, input, 18);
  return true;
}

static inline bool grinderIsMacPrefix(const char *value) {
  if (value == nullptr || strlen(value) < 17) {
    return false;
  }
  for (uint8_t i = 0; i < 17; i++) {
    const bool separator = (i == 2) || (i == 5) || (i == 8) || (i == 11) || (i == 14);
    if (separator) {
      if (value[i] != ':') {
        return false;
      }
    } else if (!grinderIsUpperHex(value[i])) {
      return false;
    }
  }
  return true;
}

static inline bool grinderCopyMacPrefix(char *output, const char *input) {
  if (!grinderIsMacPrefix(input)) {
    return false;
  }
  memcpy(output, input, 17);
  output[17] = 0;
  return true;
}

static inline bool grinderParseOkResponse(const char *line, GrinderTcpResponse *response) {
  if (line == nullptr || response == nullptr) {
    return false;
  }
  const size_t length = strlen(line);
  if (length != 29 && length != 30) {
    return false;
  }
  if (strncmp(line, "OK ", 3) != 0) {
    return false;
  }
  const char *mac = line + 3;
  if (!grinderCopyMacPrefix(response->plugMac, mac)) {
    return false;
  }
  const char *state = line + 20;
  if (strcmp(state, " state=OFF") == 0) {
    response->kind = GRINDER_TCP_RESPONSE_OK;
    response->relayOn = false;
    return true;
  }
  if (strcmp(state, " state=ON") == 0) {
    response->kind = GRINDER_TCP_RESPONSE_OK;
    response->relayOn = true;
    return true;
  }
  return false;
}

static inline bool grinderParseBusyResponse(const char *line, GrinderTcpResponse *response) {
  if (line == nullptr || response == nullptr) {
    return false;
  }
  if (strncmp(line, "BUSY ", 5) != 0) {
    return false;
  }
  if (strlen(line) != 22) {
    return false;
  }
  if (!grinderCopyMac(response->plugMac, line + 5)) {
    return false;
  }
  response->kind = GRINDER_TCP_RESPONSE_BUSY;
  response->relayOn = false;
  return true;
}

static inline bool grinderParseErrResponse(const char *line, GrinderTcpResponse *response) {
  if (line == nullptr || response == nullptr) {
    return false;
  }
  const size_t length = strlen(line);
  if (length < 30 || length > GRINDER_TCP_MAX_LINE_LENGTH) {
    return false;
  }
  if (strncmp(line, "ERR ", 4) != 0) {
    return false;
  }
  const char *mac = line + 4;
  if (!grinderCopyMacPrefix(response->plugMac, mac)) {
    return false;
  }
  const char *reason = line + 21;
  if (strncmp(reason, " reason=", 8) != 0) {
    return false;
  }
  if (!grinderCopyReason(response->reason, sizeof(response->reason), reason + 8)) {
    return false;
  }
  response->kind = GRINDER_TCP_RESPONSE_ERR;
  response->relayOn = false;
  return true;
}

static inline bool grinderParseResponse(const char *line, GrinderTcpResponse *response) {
  if (line == nullptr || response == nullptr) {
    return false;
  }
  grinderClearResponse(response);
  if (grinderParseOkResponse(line, response)) {
    return true;
  }
  grinderClearResponse(response);
  if (grinderParseBusyResponse(line, response)) {
    return true;
  }
  grinderClearResponse(response);
  if (grinderParseErrResponse(line, response)) {
    return true;
  }
  grinderClearResponse(response);
  return false;
}

static inline int grinderFormatHello(char *output, size_t outputSize, const char *scaleMac) {
  return snprintf(output, outputSize, "HELLO %s", scaleMac);
}

static inline float grinderCutoffGrams(float targetGrams, float safetyMarginGrams) {
  return targetGrams - safetyMarginGrams;
}

static inline float grinderNormalizeTargetGrams(float targetGrams) {
  if (!isfinite(targetGrams)) {
    return GRINDER_TARGET_DEFAULT_GRAMS;
  }
  if (targetGrams < GRINDER_TARGET_MIN_GRAMS) {
    return GRINDER_TARGET_MIN_GRAMS;
  }
  return targetGrams > GRINDER_TARGET_MAX_GRAMS ? GRINDER_TARGET_MAX_GRAMS : targetGrams;
}

static inline float grinderMaxSafetyGrams(float targetGrams) {
  const float targetLimit = grinderNormalizeTargetGrams(targetGrams) - GRINDER_MIN_CUTOFF_GRAMS;
  return targetLimit < GRINDER_SAFETY_MAX_GRAMS ? targetLimit : GRINDER_SAFETY_MAX_GRAMS;
}

static inline float grinderNormalizeSafetyGrams(float safetyMarginGrams, float targetGrams) {
  const float maxSafety = grinderMaxSafetyGrams(targetGrams);
  if (!isfinite(safetyMarginGrams)) {
    return GRINDER_SAFETY_DEFAULT_GRAMS < maxSafety ? GRINDER_SAFETY_DEFAULT_GRAMS : maxSafety;
  }
  if (safetyMarginGrams < 0.0f) {
    return 0.0f;
  }
  return safetyMarginGrams > maxSafety ? maxSafety : safetyMarginGrams;
}

static inline float grinderNormalizeMaxRateGps(float maxRateGps) {
  if (!isfinite(maxRateGps) || maxRateGps < GRINDER_MIN_RATE_GPS || maxRateGps > GRINDER_MAX_RATE_GPS) {
    return GRINDER_DEFAULT_MAX_RATE_GPS;
  }
  return maxRateGps;
}

struct GrinderCutoffGuard {
  bool active = false;
  bool setupMassBlocked = false;
  uint32_t zeroExitAt = 0;
  uint32_t rateStartAt = 0;
  float rateStartWeight = NAN;
};

static inline bool grinderRiseExceedsRate(float riseGrams, float maxRateGps, uint32_t elapsedMs) {
  const float maxRise = maxRateGps * ((float)elapsedMs / 1000.0f);
  const float roundoffGrams = 0.0001f;
  return riseGrams > maxRise + roundoffGrams;
}

static inline bool grinderCutoffShouldStop(GrinderCutoffGuard &guard,
                                           float weight,
                                           float zeroMinGrams,
                                           float zeroMaxGrams,
                                           float cutoffGrams,
                                           float maxRateGps,
                                           bool tarePending,
                                           uint32_t now,
                                           uint32_t sampleTimeoutMs) {
  if (!isfinite(weight)) {
    return false;
  }
  if (weight <= zeroMaxGrams) {
    guard = {};
    if (weight >= zeroMinGrams) {
      guard.rateStartAt = now;
      guard.rateStartWeight = weight;
    }
    return false;
  }
  if (!guard.active) {
    guard.active = true;
    guard.zeroExitAt = now;
    guard.setupMassBlocked = weight >= cutoffGrams;
    if (!isfinite(guard.rateStartWeight) || now - guard.rateStartAt > sampleTimeoutMs) {
      guard.rateStartWeight = grinderRiseExceedsRate(weight - zeroMaxGrams, maxRateGps, sampleTimeoutMs)
                                  ? zeroMaxGrams : weight;
      guard.rateStartAt = now;
    }
    return false;
  }
  if (guard.setupMassBlocked || tarePending || weight < cutoffGrams) {
    return false;
  }
  if (grinderRiseExceedsRate(weight - guard.rateStartWeight, maxRateGps, now - guard.rateStartAt)) {
    guard.setupMassBlocked = true;
    return false;
  }
  return now - guard.zeroExitAt >= GRINDER_CUTOFF_ZERO_EXIT_PROTECTION_MS;
}

static inline bool grinderCanArmAfterTare(bool userTareComplete, bool zeroStable) {
  return userTareComplete && zeroStable;
}

#endif
