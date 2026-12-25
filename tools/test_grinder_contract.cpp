#include <assert.h>
#include <math.h>

#include "grinder_protocol.h"
#include "grinder_adaptive_safety.h"

static bool cutoffAt(GrinderCutoffGuard &guard, float weight, uint32_t now,
                     float rate = GRINDER_DEFAULT_MAX_RATE_GPS, bool tarePending = false) {
  return grinderCutoffShouldStop(guard, weight, -1.0f, 1.0f, 13.0f, rate, tarePending, now, 300);
}

static void testCutoffRateWindow() {
  GrinderCutoffGuard guard;
  assert(!cutoffAt(guard, 0.984000f, 335, 3.0f));
  assert(!cutoffAt(guard, 1.284000f, 435, 3.0f));
  assert(cutoffAt(guard, 13.044001f, 4355, 3.0f));
  assert(!cutoffAt(guard, 13.045f, 4355, 3.0f));
  assert(guard.setupMassBlocked);

  guard = {};
  const uint32_t start = UINT32_MAX - 1000;
  assert(!cutoffAt(guard, 0.99f, start, 4.1f));
  for (uint32_t i = 1; i < 31; ++i) {
    assert(!cutoffAt(guard, 0.99f + 0.4f * i, start + 100 * i, 4.1f));
  }
  assert(cutoffAt(guard, 13.39f, start + 3100, 4.1f));

  guard = {};
  assert(!cutoffAt(guard, 1.39f, 100, 4.1f));
  assert(cutoffAt(guard, 13.39f, 3100, 4.1f));

  guard = {};
  assert(!cutoffAt(guard, 1.0f, 0, 15.0f));
  assert(!cutoffAt(guard, 1.1f, 100, 15.0f));
  assert(!cutoffAt(guard, 20.0f, 200, 15.0f));
  assert(guard.setupMassBlocked);
  assert(!cutoffAt(guard, 20.0f, 1600, 15.0f));

  assert(!cutoffAt(guard, 1.0f, 2000, 15.0f));
  assert(!cutoffAt(guard, 12.9f, 2100, 15.0f));
  assert(!cutoffAt(guard, 13.0f, 2200, 15.0f));
  assert(guard.setupMassBlocked);

  assert(!cutoffAt(guard, 1.0f, 3000, 15.0f));
  assert(!cutoffAt(guard, 12.9f, 6000, 15.0f));
  assert(!cutoffAt(guard, 13.0f, 6100, 15.0f));
  assert(guard.setupMassBlocked);
}

static void testMaxRate() {
  const float defaultRate = GRINDER_DEFAULT_MAX_RATE_GPS;
  const float fastRate = 8.0f;
  assert(defaultRate == 6.0f);
  assert(grinderNormalizeMaxRateGps(fastRate) == fastRate);
  assert(grinderNormalizeMaxRateGps(3.0f) == 3.0f);
  assert(grinderNormalizeMaxRateGps(15.0f) == 15.0f);
  assert(grinderNormalizeMaxRateGps(2.9f) == defaultRate);
  assert(grinderNormalizeMaxRateGps(15.1f) == defaultRate);
  assert(grinderNormalizeMaxRateGps(NAN) == defaultRate);

  GrinderCutoffGuard guard;
  assert(!cutoffAt(guard, 1.0f, 0, fastRate));
  assert(!cutoffAt(guard, 1.8f, 100, fastRate));
  assert(!cutoffAt(guard, 13.0f, 1500, fastRate));
  assert(!cutoffAt(guard, 13.0f, 1599, fastRate));
  assert(!cutoffAt(guard, 13.0f, 1600, fastRate, true));
  assert(cutoffAt(guard, 13.0f, 1600, fastRate));

  GrinderAdaptiveShot shot;
  shot.active = true;
  shot.finalWeightLocked = true;
  shot.startWeight = 1.0f;
  shot.finalWeight = 17.0f;
  shot.startAt = 100;
  shot.finalAt = 2100;
  const auto skipped = grinderAdaptiveSafetyCalculate(2.0f, 15.0f, 10.0f, defaultRate, &shot);
  assert(!skipped.valid && skipped.skipReason == GRINDER_ADAPTIVE_SKIP_RATE);
  const auto learned = grinderAdaptiveSafetyCalculate(2.0f, 15.0f, 10.0f, fastRate, &shot);
  assert(learned.valid && learned.averageRateGps == fastRate && learned.recommendationGrams == 4.0f);
}

static void assertInvalidResponse(const GrinderTcpResponse &response) {
  assert(response.kind == GRINDER_TCP_RESPONSE_INVALID && !response.relayOn);
  assert(!response.plugMac[0] && !response.reason[0]);
}

static void testInvalidResponseClearsRelay() {
  GrinderTcpResponse response;
  assertInvalidResponse(response);
  assert(grinderParseResponse("OK A4:C1:38:12:34:56 state=ON", &response));
  assert(!grinderParseResponse(nullptr, &response));
  assertInvalidResponse(response);
  assert(grinderParseResponse("ERR A4:C1:38:12:34:56 reason=bad_mac", &response));
  assert(!grinderParseResponse("OK A4:C1:38:12:34:56 state=BAD", &response));
  assertInvalidResponse(response);
  assert(grinderParseResponse("ERR A4:C1:38:12:34:56 reason=12345678901234567890123", &response));
  assert(!strcmp(response.reason, "12345678901234567890123"));
  assert(!grinderParseResponse("ERR A4:C1:38:12:34:56 reason=123456789012345678901234", &response));
  assertInvalidResponse(response);
}

int main() {
  testInvalidResponseClearsRelay();
  testCutoffRateWindow();
  testMaxRate();
  GrinderTcpResponse response;
  assert(grinderParseResponse("OK A4:C1:38:12:34:56 state=OFF", &response));
  assert(response.kind == GRINDER_TCP_RESPONSE_OK && !response.relayOn);
  assert(grinderParseResponse("OK A4:C1:38:12:34:56 state=ON", &response));
  assert(response.relayOn);
  assert(grinderParseResponse("BUSY A4:C1:38:12:34:56", &response));
  assert(grinderParseResponse("ERR A4:C1:38:12:34:56 reason=bad_mac", &response));
  assert(!grinderParseResponse("", &response));
  assert(!grinderParseResponse("OK A4 state=ON", &response));
  assert(!grinderParseResponse("ERR A4 reason=x", &response));

  assert(grinderNormalizeTargetGrams(9.9f) == GRINDER_TARGET_MIN_GRAMS);
  assert(grinderNormalizeTargetGrams(200.1f) == GRINDER_TARGET_MAX_GRAMS);
  assert(grinderNormalizeSafetyGrams(12.0f, 10.0f) == 5.0f);
  assert(grinderNormalizeSafetyGrams(-1.0f, 15.0f) == 0.0f);
  assert(grinderCutoffGrams(15.0f, 2.0f) == 13.0f);

  GrinderCutoffGuard guard;
  assert(!cutoffAt(guard, 2.0f, 100));
  assert(!cutoffAt(guard, 8.0f, 1100));
  assert(cutoffAt(guard, 13.0f, 2100));
  assert(!cutoffAt(guard, 0.0f, 2200));
  assert(!guard.active && !guard.setupMassBlocked && guard.zeroExitAt == 0);
  assert(!cutoffAt(guard, 2.0f, 3000));
  assert(!cutoffAt(guard, 13.0f, 4500));
  assert(guard.setupMassBlocked);
  assert(!cutoffAt(guard, 13.0f, 7000));
  assert(!cutoffAt(guard, 0.0f, 7100));
  assert(!cutoffAt(guard, 13.0f, 8000));
  assert(guard.setupMassBlocked);
  assert(grinderCanArmAfterTare(true, true));
  assert(!grinderCanArmAfterTare(false, true));
  assert(!grinderHeartbeatLost(2, 1000, 2500));
  assert(grinderHeartbeatLost(3, 1000, 2500));
  assert(grinderHeartbeatLost(0, 1000, 2750));
  assert(!grinderReconnectDue(1000, GRINDER_RUNTIME_RECONNECT_INTERVAL_MS, 6999));
  assert(grinderReconnectDue(1000, GRINDER_RUNTIME_RECONNECT_INTERVAL_MS, 7000));
  assert(!grinderReconnectDue(1000, GRINDER_RUNTIME_RECOVERY_DELAY_MS, 3249));
  assert(grinderReconnectDue(1000, GRINDER_RUNTIME_RECOVERY_DELAY_MS, 3250));
  const uint32_t unansweredPingAt[] = { 500, 1000, 1500 };
  const uint32_t simulatedPlugExpiresAt = unansweredPingAt[2] + 2000;
  assert(!grinderReconnectDue(unansweredPingAt[2], GRINDER_RUNTIME_RECOVERY_DELAY_MS, simulatedPlugExpiresAt - 1));
  assert(grinderReconnectDue(unansweredPingAt[2], GRINDER_RUNTIME_RECOVERY_DELAY_MS, simulatedPlugExpiresAt + 250));
  GrinderRecoveryState recovery = grinderRecoveryStart();
  assert(grinderRecoveryCanRetryBusy(recovery));
  assert(grinderRecoveryBusyDelay(recovery) == GRINDER_RUNTIME_BUSY_BACKOFF_MS);
  recovery = grinderRecoveryRecordBusy(recovery);
  assert(recovery.active && recovery.fastBusyRetries == 1);
  assert(grinderRecoveryBusyDelay(recovery) == GRINDER_RUNTIME_BUSY_BACKOFF_MS);
  recovery = grinderRecoveryRecordBusy(recovery);
  assert(recovery.active && recovery.fastBusyRetries == GRINDER_RUNTIME_BUSY_FAST_RETRIES);
  assert(!grinderRecoveryCanRetryBusy(recovery));
  assert(grinderRecoveryBusyDelay(recovery) == GRINDER_RUNTIME_BUSY_RETRY_INTERVAL_MS);
  recovery = grinderRecoveryRecordBusy(recovery);
  assert(recovery.active && recovery.fastBusyRetries == GRINDER_RUNTIME_BUSY_FAST_RETRIES);
  assert(grinderRecoveryBusyDelay(recovery) == GRINDER_RUNTIME_BUSY_RETRY_INTERVAL_MS);
  recovery = grinderRecoveryComplete();
  assert(!recovery.active && recovery.fastBusyRetries == 0);
  assert(!grinderRecoveryCanRetryBusy(recovery));
  GrinderAdaptiveShot shot;
  grinderAdaptiveShotReset(&shot);
  grinderAdaptiveShotTrack(&shot, 2.0f, 1.0f, 15.0f, 1);
  grinderAdaptiveShotTrack(&shot, 2.0f, 1.0f, 15.0f, 2101);
  assert(!shot.valid && shot.skipReason == GRINDER_ADAPTIVE_SKIP_STALL);

  GrinderAdaptiveSafetyStore store;
  store.history[0] = 12.0f;
  store.count = 1;
  grinderAdaptiveSafetyNormalize(&store, 2.0f, 9.0f);
  assert(store.history[0] == 9.0f);
  assert(grinderAdaptiveSafetyRecord(&store, 12.0f, 2.0f, 9.0f) <= 9.0f);
  return 0;
}
