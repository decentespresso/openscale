#pragma once

static void checkSparseGaugeService() {
  for (int scenario : {0, 1, 2}) {
    for (int passes : {1, 2}) {
      for (unsigned long gap = 1; gap <= 200; ++gap) {
        reset();
        if (gap % 2 == 0) fakeMillisBase = std::numeric_limits<unsigned long>::max() - 3000;
        if (scenario == 1) Wire.words[0x06] |= gaugePorFlag;
        if (scenario == 2) dirtyConfiguration();
        begin(scenario == 2 ? 1100 : 700);
        const auto start = millis();
        unsigned long groups = 0;
        while (!fuelGaugeReading().valid) {
          assert(!fuelGaugeRuntime.recoveryPending);
          assert(pinLevels[CHRG_CTRL] == HIGH);
          assert(millis() - start < 20000 && ++groups < 20000);
          for (int pass = 0; pass < passes; ++pass) {
            service();
            service();
          }
          if (fuelGaugeReading().valid) break;
          const unsigned long waitMs = fuelGaugeWaitMs(millis());
          advance(std::min(gap, std::max(1UL, waitMs)));
        }
        if (gap >= 90) assert(groups < 300);
        assert(fuelGaugeRuntime.ready && Wire.sealed && !persistedReseal);
        assert(!(Wire.words[0x06] & (gaugeConfigFlag | gaugePorFlag)));
        assert(Wire.capacity() == (scenario == 2 ? 1100 : 700));
        assert(fuelGaugeWaitMs(millis()) > 900);
      }
    }
  }
}

static void checkGaugeWaitLimits() {
  reset();
  assert(fuelGaugeWaitMs(millis()) == UINT32_MAX);
  Wire.present = false;
  fuelGaugeStartDetection(700, false);
  assert(fuelGaugeWaitMs(millis()) == 0);
  service();
  assert(fuelGaugeWaitMs(millis()) == 200);
  until([] { return fuelGaugeRuntime.probeComplete; });
  assert(fuelGaugeWaitMs(millis()) == UINT32_MAX);

  reset();
  begin();
  service();
  service();
  assert(fuelGaugeWaitMs(millis()) == 500);
  advance(499);
  service();
  assert(fuelGaugeWaitMs(millis()) == 1);
  advance(1);
  service();
  assert(fuelGaugeWaitMs(millis()) == 0);
  service();
  assert(fuelGaugeWaitMs(millis()) == 2);
  ready();
  fuelGaugeRequestQuiesce();
  assert(fuelGaugeWaitMs(millis()) == UINT32_MAX);

  reset();
  begin();
  Wire.sealIgnored = true;
  until([] { return fuelGaugeRuntime.engine.cleanupStarted; });
  const unsigned long start = fuelGaugeRuntime.engine.cleanupStartedAt;
  for (int step = 0; fuelGaugeBusy(); ++step) {
    assert(step < 500);
    advance(std::min(200UL, fuelGaugeWaitMs(millis())));
    service();
    assert(millis() - start <= 8000);
  }
  assert(millis() - start == 8000 && fuelGaugeRuntime.recoveryPending);
  assert(persistedReseal && !fuelGaugeReading().valid && pinLevels[CHRG_CTRL] == HIGH);
  assert(fuelGaugeWaitMs(millis()) == 10000);
}
