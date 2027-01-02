enum class Wave { Press, Noisy, Flat, Held, Pulse };

void exerciseButton(int pin, unsigned long phase, unsigned long lag, Wave wave, bool busy = false) {
  boot(true);
  const unsigned long start = now;
  const unsigned long duration = busy ? 40 : wave == Wave::Pulse ? 8 : 150;
  unsigned long nextData = now + phase;
  pins[pin] = LOW;
  releaseAt = start + duration;
  if (busy) wsPendingMask = WSP_SET_SAMPLES;
  delay(lag);
  wake();
  assert(now == start + lag && energyButtonQualifying());
  assert(!getButtonPressData(pin)->active);
  while (now < releaseAt + 850) {
    if (energyPressNeedsEarlyPoll()) wake();
    if (energyWsRunnableMask(wsPendingMask)) {
      assert(busy && presses[pin] == 1);
      wsPendingMask = 0;
      delay(45);
    }
    serviceScaleButtonInputs(false);
    if (now >= nextData) {
      if (!busy) assert(now - nextData <= 5);
      const auto elapsed = nextData - start;
      const bool loaded = elapsed >= 10 && wave != Wave::Flat &&
                          (wave == Wave::Held || nextData < releaseAt);
      const float noise = wave == Wave::Noisy ? ((elapsed / 100) % 2 ? 0.1f : -0.1f) : 0;
      f_current_raw_value = 125.0f + (loaded ? 8.0f : 0.0f) + noise;
      scaleSignal.lastSampleAt = now;
      updatePressSampling();
      nextData += 100;
    }
    assert(nextData > now);
    delay(std::min(nextData - now, BUTTON_POLL_INTERVAL_MS));
  }
  assert(!wsPendingMask && !energyButtonQualifying());
  assert(presses[pin] == (wave != Wave::Pulse) && releases[pin] == presses[pin]);
  assert(!doubles[pin] && !longs[pin]);
  const bool action = wave == Wave::Press || wave == Wave::Noisy;
  assert(sends == int(action));
  assert(b_tareByButton == (action && pin == BUTTON_CIRCLE));
  assert(timers == int(action && pin == BUTTON_SQUARE));
}

void testButtonActions() {
  trackActions = true;
  for (int pin : {BUTTON_CIRCLE, BUTTON_SQUARE}) {
    for (unsigned long phase = 0; phase < 100; ++phase) {
      for (auto lag : {0UL, 1UL, 2UL, 5UL}) {
        for (auto wave : {Wave::Press, Wave::Noisy, Wave::Flat, Wave::Held, Wave::Pulse}) {
          exerciseButton(pin, phase, lag, wave);
        }
      }
    }
    exerciseButton(pin, 30, 2, Wave::Press, true);

    for (auto *gate : {&b_ota, &b_buttonChordSuppressUntilRelease, &b_menu, &b_calibration,
                       &b_softSleep, &charging, &remoteTare, &b_tareByButton, &b_weight_quick_zero,
                       &b_adc_recovery_active, &scaleSignal.invalid, &b_bootTare, &b_bootFreshTarePending}) {
      boot(true);
      pins[pin] = LOW;
      wake();
      assert(energyButtonQualifying());
      *gate = true;
      delay(2);
      serviceScaleButtonInputs(false);
      assert(!energyButtonQualifying() && !getButtonPressData(pin)->active && !sends);
      *gate = false;
    }
    boot(true);
    scaleSignal.lastSampleAt = now - DEFAULT_SIGNAL_TIMEOUT_MS - 1;
    pins[pin] = LOW;
    wake();
    assert(!energyButtonQualifying());
    boot(true);
    t_tareStatus = now;
    pins[pin] = LOW;
    wake();
    assert(!energyButtonQualifying());
    boot(true);
    pins[pin] = LOW;
    wake();
    delay(2);
    pins[1] = pins[2] = LOW;
    serviceScaleButtonInputs(false);
    assert(!energyButtonQualifying());
    boot(true);
    pins[pin] = LOW;
    wake();
    delay(2);
    f_current_raw_value = 133.0f;
    updatePressSampling();
    assert(getButtonPressData(pin)->peakWeight == 133.0f);
    pins[pin] = HIGH;
    serviceScaleButtonInputs(false);
    assert(!energyButtonQualifying() && !sends);
    boot(true);
    pins[pin] = LOW;
    wake();
    delay(25);
    assert(energyPressNeedsEarlyPoll());
    wake();
    assert(presses[pin] == 1 && getButtonPressData(pin)->active);
  }
}
