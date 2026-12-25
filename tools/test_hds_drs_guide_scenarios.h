#ifndef TEST_HDS_DRS_GUIDE_SCENARIOS_H
#define TEST_HDS_DRS_GUIDE_SCENARIOS_H

void testEspressoProfile() {
  uint8_t packet[] = {1, DrsWire::Start, 1, 0, 0, 1, 160, 0, 20};
  assert(DrsWire::valid(packet, 6) && DrsWire::valid(packet, 9));
  assert(!DrsWire::valid(packet, 7) && !DrsWire::valid(packet, 8));
  const auto profile = DrsWire::startProfile(packet, 9);
  packet[5] = 0;
  assert(!DrsWire::valid(packet, 9));
  packet[5] = 1;
  packet[6] = 161;
  assert(!DrsWire::valid(packet, 9));
  packet[6] = 160;
  packet[8] = 41;
  assert(!DrsWire::valid(packet, 9));
  hdsDrsExitExtraction();
  assert(hdsDrsSetMode(0, false));
  hdsDrsRequestBrewStart(profile);
  assert(!b_extraction);
  assert(hdsDrsSetMode(1, false));
  const auto previousDose = drsEspressoDose;
  const auto previousRatio = drsEspressoTargetRatio;
  const auto previousTarget = drsEspressoTargetEnabled;
  drsEspressoDose = 18;
  drsEspressoTargetRatio = 25;
  drsEspressoTargetEnabled = false;
  f_displayedValue = 80;
  hdsDrsRequestBrewStart(profile);
  hdsDrsServiceRecipeStart();
  hdsDrsTimerStop();
  hdsDrsOnTareComplete(false);
  assert(f_weight_dose == 18 && !drsBrewCapture.profile.doseDg);
  tareAccepted = false;
  hdsDrsRequestBrewStart(profile);
  hdsDrsServiceRecipeStart();
  assert(snapshot().start == DrsBrewStartPhase::TareFailed && f_weight_dose == 18);
  tareAccepted = true;
  for (const bool cancel : {true, false}) {
    hdsDrsRequestBrewStart(profile);
    hdsDrsServiceRecipeStart();
    hdsDrsOnTareComplete(false);
    assert(f_weight_dose == 16 && drsBrewCapture.targetWeight == 32);
    if (cancel) {
      hdsDrsTimerStop();
      assert(f_weight_dose == 18 && drsUseDefaultDose);
    }
  }
  sample(clockMs + 200, 2.0f);
  sample(clockMs + 100, 2.0f);
  sample(clockMs + 200, 32.0f);
  assert(snapshot().shotDose == 16 && snapshot().shotTarget == 32);
  assert(hdsDrsTargetState() == DrsTargetState::Reached && hdsDrsBrewRatio() == 2);
  hdsDrsTimerStop();
  assert(drsBrewResult.valid && drsBrewResult.ratio == 2);
  assert(drsEspressoDose == 18 && drsEspressoTargetRatio == 25 && !drsEspressoTargetEnabled);
  hdsDrsRequestBrewStart();
  hdsDrsServiceRecipeStart();
  hdsDrsOnTareComplete(false);
  assert(drsBrewCapture.dose == 18 && drsBrewCapture.targetWeight == 0);
  hdsDrsExitExtraction();
  drsEspressoDose = previousDose;
  drsEspressoTargetRatio = previousRatio;
  drsEspressoTargetEnabled = previousTarget;
}

void confirmTestPour(unsigned long at) {
  sample(at, 1.2f);
  sample(at + 200, 1.6f);
  assert(!stopWatch.isRunning());
  assert(!sample(at + 400, 2.0f) && stopWatch.isRunning());
}

void testPourLiftBeforeWater(bool guided, bool manualTare) {
  hdsDrsExitExtraction();
  drsApiBle = false;
  assert(hdsDrsSetMode(0, false));
  const DrsGuideRecipe recipe{"V60", 150, 1, DrsGuideTiming::Time, {{500, 10, 10, ""}}};
  drsGuideActiveRecipe = guided ? &recipe : nullptr;
  f_displayedValue = 100.0f;
  tareAccepted = true;
  if (manualTare) hdsDrsEnterExtraction();
  else {
    hdsDrsRequestBrewStart();
    hdsDrsServiceRecipeStart();
  }
  hdsDrsOnTareComplete(false);
  clockMs += 4000;
  for (float weight : {0.0f, 1.2f, 4.1f, 3.4f, 2.8f, 1.8f, -70.0f, -100.0f, -100.0f}) {
    sample(clockMs + 100, weight);
    const auto state = snapshot();
    assert(!state.timerRunning && !state.shotTiming.id && !state.result.valid);
    if (guided) assert(state.guide.phase == DrsGuideDisplayPhase::AwaitingWater);
  }
  sendWebsocketWeightAll(-100.0f, clockMs);
  assert(websocket.frame.find("\"weight\":-100.00") != std::string::npos);
  assert(websocket.frame.find("\"trun\":0") != std::string::npos);
  drsApiBle = true;
  linkMtu = guided ? 73 : 23;
  drsSession.fragmentsOnly = false;
  drsSubscriber = connId;
  drsActiveSubscription = drsSubscription;
  drsSession.generation = bleFff4ConnectionGeneration;
  const int before = sent;
  drsSendFrame(clockMs, connId);
  DrsFrame frame{};
  memcpy(&frame, payload, sizeof(frame));
  assert(sent - before == (guided ? 1 : 4) && frame.weight == -10000 && !frame.id && !(frame.flags & 4));
  assert(frame.timerStart == UINT32_MAX && frame.sample == UINT32_MAX);
  sample(clockMs + 100, 0.0f);
  sample(clockMs + 100, 1.3f);
  sample(clockMs + 500, 1.4f);
  sample(clockMs + 100, 2.0f);
  sample(clockMs + 100, INFINITY);
  for (float weight : {1.2f, 1.6f, 2.0f, 2.5f}) {
    sample(clockMs + 100, weight);
    assert(!stopWatch.isRunning());
  }
  sample(clockMs + 100, 3.0f);
  assert(snapshot().timerRunning && drsBrewCapture.hasDrink);
  drsSendFrame(clockMs, connId);
  memcpy(&frame, payload, sizeof(frame));
  assert(frame.id && (frame.flags & 4) && frame.weight == 300);
  drsApiBle = false;
  sendWebsocketWeightAll(3.0f, clockMs);
  assert(websocket.frame.find("\"trun\":1") != std::string::npos);
  hdsDrsExitExtraction();
  drsGuideActiveRecipe = nullptr;
}

void testRecipeStart() {
  hdsDrsExitExtraction();
  const DrsGuideRecipe recipe{"V60 \"test\\\"", 150, 3, DrsGuideTiming::Time,
    {{500, 10, 10, "Bloom"}, {0, 20, 0, "Swirl \"gently\""}, {1000, 10, 10, ""}}};
  drsGuideActiveRecipe = &recipe;
  f_displayedValue = 400.0f;
  clockMs = 190000;
  tareAccepted = true;
  const int requests = tareRequests;
  const int discards = staleTareDiscards;
  const int writes = modeWrites;
  assert(snapshot().guide.phase == DrsGuideDisplayPhase::Setup);
  hdsDrsRequestRecipeStart();
  assert(b_extraction && snapshot().guide.phase == DrsGuideDisplayPhase::Taring && !stopWatch.isRunning());
  hdsDrsServiceRecipeStart();
  hdsDrsRequestRecipeStart();
  hdsDrsServiceRecipeStart();
  assert(tareRequests == requests + 1 && staleTareDiscards == discards + 1 && !stopWatch.isRunning());
  assert(!hdsDrsSetMode(1, false) && !hdsDrsSetMode(1) && modeWrites == writes && drsBrewMode == 0);
  hdsDrsOnTareComplete(false);
  auto guide = snapshot().guide;
  assert(guide.phase == DrsGuideDisplayPhase::AwaitingWater && guide.step == 1 && guide.targetDg == 500);
  assert(guide.paceDg == -1 && guide.remainingMs == 0 && !stopWatch.isRunning() && stopWatch.elapsed() == 0);
  assert(!drsShotTiming.sampleValid && drsShotTiming.id == 0 && drsFlowWindow.count == 0);
  sendWebsocketWeightAll(0.0f, clockMs);
  assert(websocket.frame.find("\"phase\":\"awaiting_water\",\"step\":1") != std::string::npos);
  sample(196000, 0.3f);
  hdsDrsCheckRecipeStart(clockMs);
  assert(snapshot().guide.phase == DrsGuideDisplayPhase::AwaitingWater && !hdsDrsSetMode(1, false));
  sample(196010, 1.2f);
  sample(196010, 1.4f);
  assert(!stopWatch.isRunning());
  sample(196020, 0.2f);
  sample(196030, 1.2f);
  sample(196481, 1.4f);
  assert(!stopWatch.isRunning());
  sample(196500, INFINITY);
  sample(196510, 1.4f);
  assert(!stopWatch.isRunning() && !drsShotTiming.sampleValid && f_flow_rate == 0.0f);
  sample(196610, 3.2f, true);
  sample(196710, 4.0f, true);
  sample(196810, 1.2f);
  assert(!stopWatch.isRunning());
  sample(199600, 1.2f);
  sample(199800, 1.4f);
  sample(200000, 1.8f);
  assert(stopWatch.isRunning() && drsShotTiming.originMs == 200000 && drsShotTiming.timerStartMs == 0);
  assert(drsShotTiming.sampleValid && drsBrewCapture.hasDrink && drsBrewCapture.lastWeight == 1.8f);
  assert(drsFlowWindow.count == 1 && f_flow_rate == 0.0f && !hdsDrsSetMode(1, false));
  sample(200250, 3.05f);
  assert(fabsf(f_flow_rate - 5.0f) < 0.01f);
  sample(200350, 60.0f, true);
  assert(drsGuideRun.step == 0 && !drsGuideRun.reached && !drsShotTiming.sampleValid);

  sample(204000, 18.0f);
  assert(drsBleSampleMs(snapshot().shotTiming) == 204000);
  guide = snapshot().guide;
  assert(guide.phase == DrsGuideDisplayPhase::Pour && guide.paceDg == 200 && guide.remainingMs == 6000);
  assert(guide.paceState == DrsGuidePaceState::InRange && guide.targetDg == 500 && !guide.nextDg);
  sample(204010, 17.8f);
  assert(snapshot().guide.paceState == DrsGuidePaceState::Below);
  sample(204020, 22.2f);
  assert(snapshot().guide.paceState == DrsGuidePaceState::Above);
  sendWebsocketWeightAll(22.2f, clockMs);
  assert(websocket.frame.find("\"name\":\"V60 \\\"test\\\\\\\"\"") != std::string::npos);
  assert(websocket.frame.find("\"pace_state\":\"above\",\"next_g\":null") != std::string::npos);
  assert(websocket.frame.find("\"dose_g\":15.0,\"cue\":\"Bloom\",\"pace_g_s\":5.0") != std::string::npos);
  clockMs = 204100;
  guide = snapshot().guide;
  assert(guide.paceDg == 201 && guide.paceState == DrsGuidePaceState::Above);
  clockMs = 204400;
  guide = snapshot().guide;
  assert(guide.paceDg == 220 && guide.paceState == DrsGuidePaceState::None);
  sample(204500, 20.0f);
  sample(204600, 18.0f);
  const auto falling = snapshot();
  assert(drsBleSampleMs(falling.shotTiming) == 204600 && !falling.shotTiming.sampleValid);
  assert(falling.weight == 18.0f && falling.flow == 0 && drsBrewCapture.lastWeight == 22.2f);
  sendWebsocketWeightAll(18.0f, clockMs);
  assert(websocket.frame.find("\"sample_ms\":204600,") != std::string::npos);
  sample(204700, 2.0f);
  assert(drsBleSampleMs(snapshot().shotTiming) == 204700 && !drsGuideRun.reached);
  for (unsigned long at = 204800; at <= 208800; at += 100) {
    sample(at, 2.0f);
    const auto plateau = snapshot();
    assert(!plateau.shotTiming.sampleValid && drsBleSampleMs(plateau.shotTiming) == at);
    assert(drsBrewCapture.lastWeight == 22.2f && !drsGuideRun.reached);
    sendWebsocketWeightAll(2.0f, clockMs);
    assert(websocket.frame.find("\"weight\":2.00,\"flow\":0.00") != std::string::npos);
    assert(websocket.frame.find("\"sample_ms\":" + std::to_string(at) + ",") != std::string::npos);
  }
  sample(208900, 1.0f, true);
  assert(drsBleSampleMs(snapshot().shotTiming) == UINT32_MAX);
  sendWebsocketWeightAll(1.0f, clockMs);
  assert(websocket.frame.find("\"sample_ms\":null") != std::string::npos);
  sample(209000, INFINITY);
  assert(drsBleSampleMs(snapshot().shotTiming) == UINT32_MAX);
  sendWebsocketWeightAll(2.0f, clockMs);
  assert(websocket.frame.find("\"sample_ms\":null") != std::string::npos);
  sample(210000, 50.0f);
  guide = snapshot().guide;
  assert(guide.phase == DrsGuideDisplayPhase::Wait && guide.step == 2 && guide.nextDg == 1000 && guide.paceDg == -1);
  sendWebsocketWeightAll(50.0f, clockMs);
  assert(websocket.frame.find("\"cue\":\"Swirl \\\"gently\\\"\",\"pace_g_s\":null") != std::string::npos);
  sample(234000, 70.0f);
  guide = snapshot().guide;
  assert(guide.phase == DrsGuideDisplayPhase::Pour && guide.step == 3 && guide.paceDg == 700);
  sample(240000, 100.0f);
  guide = snapshot().guide;
  assert(guide.phase == DrsGuideDisplayPhase::Drawdown && guide.targetDg == 1000 && !hdsDrsSetMode(1, false));
  sendWebsocketWeightAll(100.0f, clockMs);
  assert(websocket.frame.find("\"phase\":\"drawdown\",\"step\":0,\"count\":3,\"target_g\":100.0") != std::string::npos);
  sample(241100, 100.0f);
  assert(stopWatch.isRunning() && drsPourStable);
  sample(241200, 0.0f);
  assert(stopWatch.isRunning());
  sample(241300, 100.0f);
  assert(stopWatch.isRunning());
  sample(241400, -150.0f);
  assert(stopWatch.isRunning());
  sample(241500, -150.0f);
  assert(!stopWatch.isRunning() && drsBrewMode == 0 && drsBrewResult.weight == 100.0f);
  assert(hdsDrsSetMode(1, false) && hdsDrsSetMode(0, false));

  hdsDrsTimerReset();
  hdsDrsOnTareComplete(false);
  assert(snapshot().guide.phase == DrsGuideDisplayPhase::Ready);
  hdsDrsRequestRecipeStart();
  hdsDrsServiceRecipeStart();
  assert(!stopWatch.isRunning() && drsRecipeStart == DrsRecipeStart::AwaitingWater && tareRequests == requests + 1);
  scaleTimer();
  sample(241600, 1.6f);
  sample(241700, 2.0f);
  assert(!stopWatch.isRunning() && drsRecipeStart == DrsRecipeStart::Idle);

  hdsDrsOnTareComplete(false);
  sample(241800, 4.0f);
  assert(snapshot().guide.phase == DrsGuideDisplayPhase::Setup);
  hdsDrsRequestRecipeStart();
  hdsDrsServiceRecipeStart();
  assert(drsRecipeStart == DrsRecipeStart::AwaitingTare && tareRequests == requests + 2);
  hdsDrsOnTareComplete(false);
  assert(!stopWatch.isRunning() && drsRecipeStart == DrsRecipeStart::AwaitingWater);

  hdsDrsPrepareManualTare();
  b_tareByButton = b_weight_quick_zero = true;
  hdsDrsRequestRecipeStart();
  hdsDrsServiceRecipeStart();
  assert(tareRequests == requests + 2 && !stopWatch.isRunning());
  b_tareByButton = b_weight_quick_zero = false;
  hdsDrsOnTareComplete(false);
  assert(tareRequests == requests + 2 && !stopWatch.isRunning() && drsRecipeStart == DrsRecipeStart::AwaitingWater);

  hdsDrsTimerReset();
  drsBrewResult = {60.0f, 4.0f, 1.0f, 2.0f, 30, true};
  tareAccepted = false;
  hdsDrsRequestRecipeStart();
  hdsDrsServiceRecipeStart();
  assert(!stopWatch.isRunning() && drsBrewResult.valid && snapshot().guide.phase == DrsGuideDisplayPhase::TareFailed);
  tareAccepted = true;
  scaleTimerLegacy();
  assert(hdsDrsRecipeStartPending() && drsBrewResult.valid);
  hdsDrsServiceRecipeStart();
  clockMs += 5000;
  hdsDrsCheckRecipeStart(clockMs);
  hdsDrsOnTareComplete(false);
  assert(!stopWatch.isRunning() && snapshot().guide.phase == DrsGuideDisplayPhase::TareFailed);

  hdsDrsRequestRecipeStart();
  hdsDrsServiceRecipeStart();
  hdsDrsTimerStop();
  hdsDrsOnTareComplete(false);
  assert(!stopWatch.isRunning() && !hdsDrsRecipeStartPending());
  assert(drsBrewResult.valid && snapshot().guide.phase == DrsGuideDisplayPhase::Finished);
  hdsDrsTimerReset();
  hdsDrsRequestRecipeStart();
  hdsDrsServiceRecipeStart();
  hdsDrsExitExtraction();
  hdsDrsOnTareComplete(false);
  assert(!stopWatch.isRunning() && !b_extraction && snapshot().guide.phase == DrsGuideDisplayPhase::Setup);
  assert(hdsDrsSetMode(1, false));
  hdsDrsRequestRecipeStart();
  assert(!b_extraction && snapshot().guide.phase == DrsGuideDisplayPhase::None);
  sendWebsocketWeightAll(0.0f, clockMs);
  assert(websocket.frame.find("\"guide\":null") != std::string::npos);
  drsGuideActiveRecipe = nullptr;
}

void testKasuyaFirstPour() {
  const DrsGuideRecipe recipe{"Kasuya 4:6", 200, 5, DrsGuideTiming::Time,
    {{500, 45, 0, ""}, {1200, 45, 0, ""}, {1800, 40, 0, ""}, {2400, 30, 0, ""}, {3000, 50, 0, ""}}};
  assert(hdsDrsSetMode(0, false));
  drsGuideActiveRecipe = &recipe;
  f_displayedValue = 400.0f;
  hdsDrsRequestRecipeStart();
  hdsDrsServiceRecipeStart();
  hdsDrsOnTareComplete(false);
  const auto armedAt = clockMs;
  sample(armedAt + 8000, 0.0f);
  assert(!stopWatch.isRunning() && snapshot().guide.phase == DrsGuideDisplayPhase::AwaitingWater);
  sample(armedAt + 8100, 1.0f);
  sample(armedAt + 8300, 1.5f);
  const auto start = armedAt + 8500;
  sample(start, 2.0f);
  assert(stopWatch.isRunning() && drsShotTiming.originMs == start);
  sample(start + 10000, 50.0f);
  sample(start + 11000, 50.0f);
  sample(start + 44999, 50.0f);
  auto guide = snapshot().guide;
  assert(stopWatch.isRunning() && guide.step == 1 && guide.reached && guide.remainingMs == 1);
  sample(start + 45000, 50.0f);
  guide = snapshot().guide;
  assert(stopWatch.isRunning() && drsBrewMode == 0 && guide.step == 2 && guide.targetDg == 1200 && guide.remainingMs == 45000);
  hdsDrsExitExtraction();
  drsGuideActiveRecipe = nullptr;
}

void testFlowTiming() {
  for (const int hz : {10, 80}) {
    hdsDrsResetFlow();
    for (int i = 0; i <= 3 * hz; ++i) {
      const unsigned long ms = i * 1000 / hz;
      drsExtractionWeight = ms < 1000 ? ms * 0.006f : ms < 2000 ? 6.0f : 6.0f + (ms - 2000) * 0.004f;
      hdsDrsUpdateFlow(ms);
      if (ms < 200) assert(f_flow_rate == 0.0f);
      if (ms >= 200 && ms <= 1000) assert(fabsf(f_flow_rate - 6.0f) < 0.01f);
      if (ms >= 1700 && ms <= 2000) assert(f_flow_rate < 0.01f);
      if (ms >= 2700) assert(fabsf(f_flow_rate - 4.0f) < 0.01f);
    }
    hdsDrsUpdateFlow(3400);
    assert(drsFlowWindow.count == 1 && f_flow_rate == 0.0f);
  }
  drsExtractionWeight = 0.0f;
  hdsDrsResetFlow();
}

void testGuidePaceJson() {
  DrsGuideSnapshot guide{};
  guide.phase = DrsGuideDisplayPhase::Pour;
  char buffer[drsGuideJsonSize];
  const auto json = [&]() { return std::string(websocketDrsGuide(buffer, guide)); };
  guide.paceDg = -1;
  assert(json().find("\"pace_g\":null,") != std::string::npos);
  guide.paceDg = 0;
  assert(json().find("\"pace_g\":0.0,") != std::string::npos);
  guide.paceDg = INT16_MAX;
  assert(json().find("\"pace_g\":3276.7,") != std::string::npos);
}

#endif
