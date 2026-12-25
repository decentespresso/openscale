#ifndef PULL_OTA_PICKER_H
#define PULL_OTA_PICKER_H

void pullOtaDraw(const char *line1, const char *line2 = "", const char *line3 = "") {
  if (b_screenFlipped)
    u8g2.setDisplayRotation(U8G2_R0);
  else
    u8g2.setDisplayRotation(U8G2_R2);
  u8g2.setFont(FONT_S);
#if HDS_ENABLE_ENERGY_MENU
  invalidateEnergyOledFrame();
#endif
  u8g2.firstPage();
  do {
    if (line1 && line1[0] != '\0') u8g2.drawUTF8(AC(line1), 14, line1);
    if (line2 && line2[0] != '\0') u8g2.drawUTF8(AC(line2), 36, line2);
    if (line3 && line3[0] != '\0') u8g2.drawUTF8(AC(line3), 58, line3);
  } while (u8g2.nextPage());
}

void pullOtaDrawProgress(const char *label, uint8_t percent) {
  char percentLine[24];
  snprintf(percentLine, sizeof(percentLine), "%u%%", percent);
  pullOtaDraw(label, percentLine);
}

bool pullOtaFail(const char *line1, const char *line2 = "") {
  Serial.printf("[pull-ota] error %s %s\n", line1, line2);
  pullOtaDraw(line1, line2);
  delay(2000);
  return false;
}

bool pullOtaWaitForRelease(unsigned long timeoutMs) {
  unsigned long startedAt = millis();
  while (millis() - startedAt < timeoutMs) {
    if (digitalRead(BUTTON_SQUARE) == HIGH && digitalRead(BUTTON_CIRCLE) == HIGH) {
      return true;
    }
    delay(20);
  }
  return false;
}

void pullOtaDrawReleaseChoice(
    const PullOtaReleaseList &catalog,
    const PullOtaReleaseSelection &selection,
    uint8_t index) {
  char page[24];
  snprintf(page, sizeof(page), "%u/%u O next Sq ok", index + 1, selection.count);
  pullOtaDraw(
      "Install version",
      catalog.releases[selection.indices[index]].version.c_str(),
      page);
}

bool pullOtaPickRelease(
    const PullOtaReleaseList &catalog,
    const PullOtaReleaseSelection &selection,
    uint8_t *selectedCatalogIndex) {
  if (selection.count == 0 || selectedCatalogIndex == nullptr) {
    return false;
  }
  pullOtaWaitForRelease(1000);
  uint8_t index = 0;
  bool circleWasDown = false;
  bool squareWasDown = false;
  unsigned long circleDownAt = 0;
  unsigned long startedAt = millis();
  pullOtaDrawReleaseChoice(catalog, selection, index);
  while (millis() - startedAt < HDS_OTA_PICK_TIMEOUT_MS) {
    bool circleDown = digitalRead(BUTTON_CIRCLE) == LOW;
    bool squareDown = digitalRead(BUTTON_SQUARE) == LOW;
    if (circleDown && !circleWasDown) {
      circleDownAt = millis();
    }
    if (circleDown && circleDownAt > 0 &&
        millis() - circleDownAt >= HDS_OTA_CONFIRM_HOLD_MS) {
      return pullOtaFail("Update cancelled");
    }
    if (circleWasDown && !circleDown) {
      index = (index + 1) % selection.count;
      pullOtaDrawReleaseChoice(catalog, selection, index);
      startedAt = millis();
      circleDownAt = 0;
    }
    if (squareDown && !squareWasDown) {
      *selectedCatalogIndex = selection.indices[index];
      pullOtaWaitForRelease(1000);
      return true;
    }
    circleWasDown = circleDown;
    squareWasDown = squareDown;
    delay(20);
  }
  return pullOtaFail("Update cancelled");
}

bool pullOtaConfirmInstall(const PullOtaManifest &manifest) {
  pullOtaWaitForRelease(3000);
  char versionLine[32];
  snprintf(versionLine, sizeof(versionLine), "%s -> %s",
           pullOtaCurrentVersion().c_str(), manifest.version.c_str());
  pullOtaDraw("Install version", versionLine, "Hold square");
  unsigned long startedAt = millis();
  unsigned long heldSince = 0;
  while (millis() - startedAt < HDS_OTA_CONFIRM_TIMEOUT_MS) {
    if (digitalRead(BUTTON_SQUARE) == LOW) {
      if (heldSince == 0) {
        heldSince = millis();
      }
      if (millis() - heldSince >= HDS_OTA_CONFIRM_HOLD_MS) {
        return true;
      }
    } else {
      heldSince = 0;
    }
    delay(20);
  }
  return pullOtaFail("Update cancelled");
}

#endif
