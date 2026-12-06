#include <assert.h>
#include <math.h>

#include "grinder_protocol.h"
#include "grinder_adaptive_safety.h"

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

  bool guardActive = false;
  uint32_t zeroExitAt = 0;
  bool setupMassBlocked = false;
  assert(!grinderCutoffShouldStop(2.0f, 1.0f, 15.0f, 2.0f, fastRate, false, 100, &guardActive, &zeroExitAt, &setupMassBlocked));
  assert(!grinderCutoffShouldStop(13.0f, 1.0f, 15.0f, 2.0f, fastRate, false, 1599, &guardActive, &zeroExitAt, &setupMassBlocked));
  assert(grinderCutoffShouldStop(13.0f, 1.0f, 15.0f, 2.0f, fastRate, false, 1600, &guardActive, &zeroExitAt, &setupMassBlocked));
  assert(!setupMassBlocked);
  assert(!grinderCutoffShouldStop(13.0f, 1.0f, 15.0f, 2.0f, defaultRate, false, 1600, &guardActive, &zeroExitAt, &setupMassBlocked));
  assert(setupMassBlocked);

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

int main() {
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

  bool guardActive = false;
  uint32_t zeroExitAt = 0;
  bool setupMassBlocked = false;
  const float defaultRate = GRINDER_DEFAULT_MAX_RATE_GPS;
  assert(!grinderCutoffShouldStop(2.0f, 1.0f, 15.0f, 2.0f, defaultRate, false, 100, &guardActive, &zeroExitAt, &setupMassBlocked));
  assert(!grinderCutoffShouldStop(8.0f, 1.0f, 15.0f, 2.0f, defaultRate, false, 1100, &guardActive, &zeroExitAt, &setupMassBlocked));
  assert(grinderCutoffShouldStop(13.0f, 1.0f, 15.0f, 2.0f, defaultRate, false, 2100, &guardActive, &zeroExitAt, &setupMassBlocked));
  assert(!grinderCutoffShouldStop(0.0f, 1.0f, 15.0f, 2.0f, defaultRate, false, 2200, &guardActive, &zeroExitAt, &setupMassBlocked));
  assert(!guardActive && !setupMassBlocked && zeroExitAt == 0);
  assert(!grinderCutoffShouldStop(2.0f, 1.0f, 15.0f, 2.0f, defaultRate, false, 3000, &guardActive, &zeroExitAt, &setupMassBlocked));
  assert(!grinderCutoffShouldStop(13.0f, 1.0f, 15.0f, 2.0f, defaultRate, false, 4500, &guardActive, &zeroExitAt, &setupMassBlocked));
  assert(setupMassBlocked);
  assert(!grinderCutoffShouldStop(13.0f, 1.0f, 15.0f, 2.0f, defaultRate, false, 7000, &guardActive, &zeroExitAt, &setupMassBlocked));
  assert(!grinderCutoffShouldStop(0.0f, 1.0f, 15.0f, 2.0f, defaultRate, false, 7100, &guardActive, &zeroExitAt, &setupMassBlocked));
  assert(!grinderCutoffShouldStop(13.0f, 1.0f, 15.0f, 2.0f, defaultRate, false, 8000, &guardActive, &zeroExitAt, &setupMassBlocked));
  assert(setupMassBlocked);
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
