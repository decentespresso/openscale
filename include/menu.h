#ifndef MENU_H
#define MENU_H

#include "esp32-hal.h"
#include "scale_sample.h"
#include "parameter.h"
#include "timing.h"
#include "fuel_gauge_menu.h"
#if HDS_ENABLE_HDS_DRS
#include "hds_drs.h"
#include "hds_drs_guide_transfer.h"
#endif
#if HDS_FEATURE_WIFI
#include "mdns_name.h"
#include "wifi_setup.h"
#endif
#if HDS_ENABLE_GRINDER
#include "grinder_runtime.h"
#endif
#include <string.h>
const char *const weights[] = { "Exit", "50g", "100g", "200g", "500g", "1000g" };
const float weight_values[] = { 0.0, 50.0, 100.0, 200.0, 500.0, 1000.0 };
String actionMessage = "Default";
String actionMessage2 = "Default";
unsigned long t_actionMessage = 0;
int t_actionMessageDelay = 1000;
constexpr unsigned long MENU_SAFETY_REFRESH_INTERVAL_MS = 100;
bool menuFrameDirty = true;
bool menuFrameShowsActionMessage = false;
unsigned long lastMenuFrameRender = 0;

inline void invalidateMenuFrame() {
  menuFrameDirty = true;
}

bool menuInfoPageActive() {
  return b_showAbout || b_showLogo || b_showWifiData || b_showStatusData;
}

void clearMenuInfoPage() {
  b_showAbout = false;
  b_showLogo = false;
  b_showWifiData = false;
  b_showStatusData = false;
  b_menuCirclePressPending = false;
  b_menuSquarePressPending = false;
  b_menuCircleLongHandled = false;
  b_menuSquareLongHandled = false;
  invalidateMenuFrame();
}

void processMenuInfoPageExit() {
  if (!menuInfoPageClearPending) return;
  if (menuInfoPageClearPending.exchange(false)) clearMenuInfoPage();
}

void dismissMenuInfoPage() {
  if (b_showLogo) b_showNumber = !b_showNumber;
  clearMenuInfoPage();
}

bool handleMenuInfoPageButton(int pin, uint8_t eventType) {
  processMenuInfoPageExit();
  if (!b_menu || !menuInfoPageActive()) return false;
  if (pin == BUTTON_SQUARE && eventType == AceButton::kEventReleased) dismissMenuInfoPage();
  return true;
}

inline bool menuFrameNeedsRender(unsigned long now) {
  const bool actionMessageVisible = now - t_actionMessage < t_actionMessageDelay;
  return menuFrameDirty
      || hdsIntervalElapsed(now, lastMenuFrameRender, MENU_SAFETY_REFRESH_INTERVAL_MS)
      || (menuFrameShowsActionMessage && !actionMessageVisible);
}

inline void menuActionMessageChanged() {
  t_actionMessage = millis();
  invalidateMenuFrame();
}

void waitForMenuButtonRelease() {
  while (digitalRead(BUTTON_CIRCLE) == LOW || digitalRead(BUTTON_SQUARE) == LOW) {
    if (b_ota) return;
    if (!b_menu) return;
    serviceMenuEditor();
    serviceFuelGauge();
    delay(20);
  }
}

template<typename T> int getMenuSize(T &menu) {
  return sizeof(menu) / sizeof(menu[0]);
}

struct Menu {
  const char *name;
  void (*action)();
  const Menu *subMenu;
  const Menu *parentMenu;
};

void exitMenu();
void backMenu();
#ifdef BUZZER
void toggleBuzzer();
#endif
#if HDS_FEATURE_WIFI
void toggleWifi();
void resetWifi();
void showWifiStatus();
#endif
void toggleHeartbeat();
void toggleBatteryProtect();
void calibrate();
void drawButton();
#if HDS_FEATURE_PULL_OTA
void wifiUpdate();
void wifiUpdate(const PullOtaTargetVersion &target);
void customBuildMenu();
void customBuildRelinkMenu();
bool customBuildRelinkAvailable();
#endif
void showStatus();
void showAbout();
void showMenu();
void showLogo();
void calibrateVoltage();
void navigateMenu(int direction);
void selectMenu();
void enableDebug();
void toggleFlipScreen();
void toggleTimeOnTop();
void toggleAppText();
void toggleBtnFuncWhileConnected();
void toggleAutoSleep();
void toggleQuickBoot();
void cycleDriftComp();
#ifdef ADS1232ADC
void cycleWakeOnWeight();
#endif
void toggleTapTare();
void toggleTapTimer();
void refreshMenuRows();
#if HDS_ENABLE_GRINDER
void toggleGrinder();
void grinderSelectPlugMenu();
void grinderCancelPlugSelection();
void grinderTargetMenu();
void grinderMaxRateMenu();
void grinderSafetyMenu();
void grinderZeroRangeMenu();
#endif
#if HDS_FEATURE_WIFI
void wifi_init();
#endif

extern const Menu menuScaleBack;
extern const Menu menuConnectionsBack;
extern const Menu menuDisplayBack;
extern const Menu menuPowerBack;
extern const Menu menuInfoBack;
#if HDS_ENABLE_GRINDER
extern const Menu menuGrinderBack;
#endif

const Menu menuExit = { "Exit", exitMenu, NULL, NULL };
const Menu menuScale = { "Scale", NULL, &menuScaleBack, NULL };
const Menu menuConnections = { "Connections", NULL, &menuConnectionsBack, NULL };
const Menu menuDisplay = { "Display", NULL, &menuDisplayBack, NULL };
const Menu menuPower = { "Power", NULL, &menuPowerBack, NULL };
const Menu menuInfo = { "Info", NULL, &menuInfoBack, NULL };
const Menu menuStatus = { "Status", showStatus, NULL, &menuInfo };
const Menu menuAbout = { "About", showAbout, NULL, &menuInfo };
const Menu menuBatInfo = { "Bat. Info", showBatInfo, NULL, &menuInfo };
const Menu menuLogo = { "Show Logo", showLogo, NULL, &menuDisplay };
#if HDS_ENABLE_GRINDER
const Menu menuGrinder = { "Grind by weight", NULL, &menuGrinderBack, NULL };
#endif

char menuDriftLabel[18] = "Drift: 0.05g";
char menuTapTareLabel[] = "2x Tap Tare o";
char menuTapTimerLabel[] = "3x Tap Timer o";
char menuHeartbeatLabel[] = "Heartbeat o";
char menuBleButtonsLabel[] = "BLE Buttons o";
char menuFlipScreenLabel[] = "Flip Screen o";
char menuTimeOnTopLabel[] = "Top: Weight";
char menuAppTextLabel[] = "App Text o";
char menuAutoSleepLabel[] = "Auto Sleep o";
char menuQuickBootLabel[] = "Quick Boot o";
char menuBatteryProtectLabel[] = "Battery Protect o";
#ifdef ADS1232ADC
char menuWakeOnWeightLabel[24] = "WakeOnWeight o";
#endif
#if HDS_FEATURE_WIFI
char menuWifiLabel[] = "WiFi o";
#endif
#ifdef BUZZER
char menuBuzzerLabel[] = "Buzzer o";
#endif

const Menu menuScaleBack = { "Back", NULL, NULL, &menuScale };
const Menu menuCalibrate = { "Calibrate", calibrate, NULL, &menuScale };
const Menu menuDriftComp = { menuDriftLabel, cycleDriftComp, NULL, &menuScale };
const Menu menuTapTare = { menuTapTareLabel, toggleTapTare, NULL, &menuScale };
const Menu menuTapTimer = { menuTapTimerLabel, toggleTapTimer, NULL, &menuScale };
const Menu *const scaleMenu[] = { &menuScaleBack, &menuCalibrate, &menuDriftComp,
                                 &menuTapTare, &menuTapTimer };

const Menu menuConnectionsBack = { "Back", NULL, NULL, &menuConnections };
#if HDS_FEATURE_WIFI
const Menu menuWifiToggle = { menuWifiLabel, toggleWifi, NULL, &menuConnections };
const Menu menuWiFiStatusOption = { "WiFi Status", showWifiStatus, NULL, &menuConnections };
#if HDS_FEATURE_PULL_OTA
const Menu menuWiFiPullUpdateOption = { "WiFi Update", wifiUpdate, NULL, &menuConnections };
const Menu menuCustomBuildOption = { "Custom Build", customBuildMenu, NULL, &menuConnections };
const Menu menuCustomRelinkOption = { "Relink", customBuildRelinkMenu, NULL, &menuConnections };
#endif
const Menu menuWiFiResetOption = { "Reset WiFi", resetWifi, NULL, &menuConnections };
#endif
const Menu menuHeartbeat = { menuHeartbeatLabel, toggleHeartbeat, NULL, &menuConnections };
const Menu menuBleButtons = { menuBleButtonsLabel, toggleBtnFuncWhileConnected, NULL, &menuConnections };
const Menu *const connectionsMenu[] = {
  &menuConnectionsBack,
#if HDS_FEATURE_WIFI
  &menuWifiToggle,
#endif
  &menuHeartbeat,
  &menuBleButtons,
#if HDS_FEATURE_WIFI
  &menuWiFiStatusOption,
#if HDS_FEATURE_PULL_OTA
  &menuWiFiPullUpdateOption,
  &menuCustomBuildOption,
#endif
  &menuWiFiResetOption,
#endif
#if HDS_FEATURE_WIFI && HDS_FEATURE_PULL_OTA
  &menuCustomRelinkOption,
#endif
};

int connectionsMenuSize() {
#if HDS_FEATURE_WIFI && HDS_FEATURE_PULL_OTA
  return getMenuSize(connectionsMenu) - (customBuildRelinkAvailable() ? 0 : 1);
#else
  return getMenuSize(connectionsMenu);
#endif
}

const Menu menuDisplayBack = { "Back", NULL, NULL, &menuDisplay };
const Menu menuFlipScreen = { menuFlipScreenLabel, toggleFlipScreen, NULL, &menuDisplay };
const Menu menuTimeOnTop = { menuTimeOnTopLabel, toggleTimeOnTop, NULL, &menuDisplay };
const Menu menuAppText = { menuAppTextLabel, toggleAppText, NULL, &menuDisplay };
#ifdef BUZZER
const Menu menuBuzzer = { menuBuzzerLabel, toggleBuzzer, NULL, &menuDisplay };
#endif
const Menu *const displayMenu[] = { &menuDisplayBack, &menuFlipScreen,
                                   &menuTimeOnTop, &menuAppText,
#ifdef BUZZER
                                   &menuBuzzer,
#endif
                                   &menuLogo };

const Menu menuPowerBack = { "Back", NULL, NULL, &menuPower };
const Menu menuAutoSleep = { menuAutoSleepLabel, toggleAutoSleep, NULL, &menuPower };
const Menu menuQuickBoot = { menuQuickBootLabel, toggleQuickBoot, NULL, &menuPower };
const Menu menuBatteryProtect = { menuBatteryProtectLabel, toggleBatteryProtect, NULL, &menuPower };
#ifdef ADS1232ADC
const Menu menuWakeOnWeight = { menuWakeOnWeightLabel, cycleWakeOnWeight, NULL, &menuPower };
#endif
#if HDS_ENABLE_ENERGY_MENU
#include "energy_menu.h"
#endif
const Menu *const powerMenu[] = { &menuPowerBack, &menuAutoSleep, &menuQuickBoot,
#ifdef ADS1232ADC
                                  &menuWakeOnWeight,
#endif
#if HDS_ENABLE_ENERGY_MENU
                                  &menuEnergyOledRedraw, &menuEnergyOledIdle,
                                  &menuEnergyLightSleep,
                                  &menuEnergyUsbSleepTest,
#endif
                                  &menuBatteryProtect,
};

int powerMenuSize() {
  return getMenuSize(powerMenu) - (b_hasFuelGauge ? 0 : 1);
}

const Menu menuInfoBack = { "Back", NULL, NULL, &menuInfo };
const Menu *const infoMenu[] = { &menuInfoBack, &menuStatus, &menuAbout, &menuBatInfo };

#if HDS_ENABLE_HDS_DRS
extern const Menu menuDrsBack;
const Menu menuDrs = { "SofronioDRS", NULL, &menuDrsBack, NULL };
const Menu menuDrsBack = { "Back", NULL, NULL, &menuDrs };
const Menu *const drsMenu[] = { &menuDrsBack };
#endif

#if HDS_ENABLE_GRINDER
const Menu menuGrinderBack = { "Back", NULL, NULL, &menuGrinder };
char menuGrinderEnabledLabel[] = "Enabled o";
char menuGrinderTargetLabel[22] = "Target: 15.0g";
char menuGrinderSafetyLabel[22] = "Safety: 2.0g";
char menuGrinderZeroLabel[22] = "Zero Range: 1.0g";
const Menu menuGrinderEnabled = { menuGrinderEnabledLabel, toggleGrinder, NULL, &menuGrinder };
const Menu menuGrinderSelect = { "Select Plug", grinderSelectPlugMenu, NULL, &menuGrinder };
const Menu menuGrinderTarget = { menuGrinderTargetLabel, grinderTargetMenu, NULL, &menuGrinder };
const Menu menuGrinderMaxRate = { "Max Rate", grinderMaxRateMenu, NULL, &menuGrinder };
const Menu menuGrinderSafety = { menuGrinderSafetyLabel, grinderSafetyMenu, NULL, &menuGrinder };
const Menu menuGrinderZero = { menuGrinderZeroLabel, grinderZeroRangeMenu, NULL, &menuGrinder };
const Menu *const grinderMenu[] = { &menuGrinderBack, &menuGrinderEnabled,
                                   &menuGrinderSelect, &menuGrinderTarget,
                                   &menuGrinderMaxRate,
                                   &menuGrinderSafety, &menuGrinderZero };
#endif

const Menu *const mainMenu[] = {
  &menuExit,
  &menuScale,
  &menuConnections,
#if HDS_ENABLE_HDS_DRS
  &menuDrs,
#endif
  &menuDisplay,
  &menuPower,
#if HDS_ENABLE_GRINDER
  &menuGrinder,
#endif
  &menuInfo,
};
const Menu *const *currentMenu = mainMenu;
const Menu *currentSelection = mainMenu[0];
int currentMenuSize = getMenuSize(mainMenu);
int currentIndex = 0;
const int linesPerPage =
  4;
int currentPage = 0;
int totalPages = currentMenuSize / linesPerPage + 1;

void exitMenu() {
  invalidateMenuFrame();
  u8g2.setFont(FONT_M);
  invalidateEnergyOledFrame();
  u8g2.firstPage();
  do {
    u8g2.drawStr(AC((char *)"Exit Menu"), AM(), (char *)"Exit Menu");
  } while (u8g2.nextPage());
#ifdef BUZZER
  buzzer.off();
#endif
  delay(1000);
#if HDS_ENABLE_GRINDER
  grinderCancelPlugSelection();
  grinderResumeAfterMenu();
#endif
  leaveMenu();
#if HDS_ENABLE_HDS_DRS
  drsMenuDirectEntry = false;
#endif
#if HDS_ENABLE_GRINDER
  b_grinderMenuDirectEntry = false;
#endif
  currentMenu = mainMenu;
  currentMenuSize = getMenuSize(mainMenu);
  currentIndex = 0;
  currentSelection = currentMenu[currentIndex];
  t_menuExitTime = millis();
}

inline void updateToggleLabel(char *label, bool enabled) {
  label[strlen(label) - 1] = enabled ? 'x' : 'o';
}

inline void showStoredAction(const char *label, bool enabled, bool stored) {
  actionMessage = stored ? String(label) : "Save Failed";
  actionMessage2 = stored ? (enabled ? "ON" : "OFF") : String(label);
  menuActionMessageChanged();
  t_actionMessageDelay = 1000;
}

void toggleAppText() {
  const bool enabled = !appTextIsEnabled();
  const bool stored = saveAppTextEnabled(enabled);
  updateToggleLabel(menuAppTextLabel, appTextIsEnabled());
  showStoredAction("App Text", enabled, stored);
  invalidateEnergyOledFrame();
}

#if HDS_ENABLE_GRINDER || HDS_ENABLE_PRESSENSOR || HDS_ENABLE_HDS_DRS
void blockIntegrationChange() {
#if HDS_ENABLE_GRINDER
  if (grinderRuntime.shutdownUnconfirmed && grinderRuntime.state == GRINDER_STATE_ERROR) {
    grinderRuntimeReset();
  }
#endif
  actionMessage = "Change Blocked";
  actionMessage2 = "Confirm Stop";
  menuActionMessageChanged();
  t_actionMessageDelay = 1500;
}

void toggleIntegration(IntegrationMode mode) {
  if (!integrationCanRestart()) {
    blockIntegrationChange();
    return;
  }
  const IntegrationMode next = selectedIntegration == mode ? IntegrationMode::None : mode;
  if (!storeIntegrationMode(next)) {
    showStoredAction("Integration", next != IntegrationMode::None, false);
    return;
  }
#if HDS_ENABLE_HDS_DRS
  if (hdsDrsIsActive()) {
    drsWebTarePending = false;
    b_tareByButton = false;
    b_weight_quick_zero = false;
    hdsDrsExitExtraction();
  }
#endif
#if HDS_ENABLE_GRINDER
  grinderFlushSettingsIfDirty();
  grinderSettings.enabled = false;
  grinderRuntimeReset();
#endif
#if HDS_ENABLE_PRESSENSOR
  pressensorSettings.enabled = false;
  pressensorApplyLinkTarget();
  pressensorResetShot();
#endif
  activeIntegration = next;
  selectedIntegration = next;
#if HDS_ENABLE_GRINDER
  grinderSettings.enabled = next == IntegrationMode::Grinder;
  if (grinderSettings.enabled) {
    grinderRuntimeBegin();
    grinderPauseForMenu();
  }
#endif
#if HDS_ENABLE_PRESSENSOR
  pressensorSettings.enabled = next == IntegrationMode::Pressensor;
  pressensorShot.pressureReady = true;
  if (pressensorSettings.enabled) pressensorApplyLinkTarget();
#endif
#if HDS_ENABLE_HDS_DRS
  hdsDrsRefreshSnapshots();
  invalidateEnergyOledFrame();
#endif
  refreshMenuRows();
  showStoredAction("Integration", next != IntegrationMode::None, true);
}
#endif

template<typename State>
bool toggleStoredBool(State &state, const char *key, const char *label,
                      char *row) {
  const bool enabled = !static_cast<bool>(state);
  const bool stored = storagePutBool(key, enabled);
  if (stored) state = enabled;
  updateToggleLabel(row, static_cast<bool>(state));
  showStoredAction(label, enabled, stored);
  return stored;
}

void toggleBatteryProtect() {
  if (toggleStoredBool(b_batteryProtect, KEY_BAT_PROTECT, "Battery Protect",
                       menuBatteryProtectLabel)) {
    fuelGaugeProtectSet(b_batteryProtect);
  }
}

#ifdef BUZZER
void toggleBuzzer() {
  const bool enabled = !static_cast<bool>(b_beep);
  const bool stored = storagePutInt(KEY_BEEP, enabled);
  if (stored) {
    b_beep = enabled;
    if (enabled) buzzer.beep(1, BUZZER_DURATION);
  }
  updateToggleLabel(menuBuzzerLabel, b_beep);
  showStoredAction("Buzzer", enabled, stored);
}
#endif

#if HDS_FEATURE_WIFI
void toggleWifi() {
  const bool enabled = !b_wifiOnBoot;
  const bool stored = storagePutBool(KEY_WIFI_BOOT, enabled);
  if (stored) {
    b_wifiOnBoot = enabled;
    markMenuRestartRequired();
  }
  updateToggleLabel(menuWifiLabel, b_wifiOnBoot);
  showStoredAction("WiFi", enabled, stored);
}

void showWifiStatus() {
  b_showWifiData = true;

  const bool accessPoint = (WiFi.getMode() & WIFI_AP) != 0;
  const bool connected = !accessPoint && WiFi.isConnected();
  const String ssid = accessPoint ? WiFi.softAPSSID() : (connected ? WiFi.SSID() : "N/A");
  const String ip = accessPoint ? WiFi.softAPIP().toString() : (connected ? WiFi.localIP().toString() : "0.0.0.0");
  const char *status = accessPoint ? "Setup AP" : (connected ? "Enabled" : "Disabled");

  char nameLine1[MDNS_NAME_OLED_LINE1_BYTES];
  const char *nameLine2 =
    mdnsNameSplitOledLine1(wifiDeviceName(), nameLine1, sizeof(nameLine1));

#if HDS_ENABLE_ENERGY_MENU
  invalidateEnergyOledFrame();
#endif
  u8g2.firstPage();
  do {

    u8g2.setFont(u8g2_font_6x12_tr);

    u8g2.drawStr(0, 10, "WiFi Status:");
    u8g2.drawStr(72, 10, status);

    u8g2.drawStr(0, 22, "SSID:");
    u8g2.drawStr(40, 22, ssid.c_str());

    u8g2.drawStr(0, 34, "IP:");
    u8g2.drawStr(40, 34, ip.c_str());

    u8g2.drawStr(0, 46, "Name:");
    u8g2.drawStr(40, 46, nameLine1);
    if (nameLine2[0] != 0) {
      u8g2.drawStr(0, 58, nameLine2);
    }

  } while (u8g2.nextPage());
  menuFrameDirty = false;
}
#endif

void showStatus() {
  b_showStatusData = true;

  char wifiLine[32];
  char bleLine[32];
  char sleepLine[32];
  char driftLine[32];
#if HDS_ENABLE_GRINDER
  char grinderLine[32];
#endif
#if HDS_FEATURE_WIFI
  const char *wifiRunState = "Idle";
  if (b_wifiEnabled) {
    if (WiFi.getMode() == WIFI_AP) {
      wifiRunState = "AP";
    } else if (WiFi.status() == WL_CONNECTED) {
      wifiRunState = "Conn";
    } else {
      wifiRunState = "Wait";
    }
  }

  snprintf(wifiLine, sizeof(wifiLine), "WiFi:%s %s %s",
           b_wifiOnBoot ? "On" : "Off",
           wifiCredentialsSaved() ? "Saved" : "NoCred",
           wifiRunState);
#else
  snprintf(wifiLine, sizeof(wifiLine), "WiFi:Unavailable");
#endif
  snprintf(bleLine, sizeof(bleLine), "BLE:%s Btn:%s HB:%s",
           b_ble_enabled ? "On" : "Off",
           b_btnFuncWhileConnected ? "On" : "Off",
           b_requireHeartBeat ? "On" : "Off");
  snprintf(sleepLine, sizeof(sleepLine), "Sleep:%s Quick:%s",
           b_autoSleep ? "On" : "Off",
           b_quickBoot ? "On" : "Off");
  snprintf(driftLine, sizeof(driftLine), "T:%s Drift:%.3fg",
           b_timeOnTop ? "Top" : "Bot",
           f_maxDriftCompensation);
#if HDS_ENABLE_GRINDER
  snprintf(grinderLine, sizeof(grinderLine), "Gr:%s %.1fg",
           grinderRuntime.status[0] ? grinderRuntime.status : grinderStateText(grinderRuntime.state),
           grinderSettings.targetGrams);
#endif

  invalidateEnergyOledFrame();
  u8g2.firstPage();
  do {
    u8g2.setFont(u8g2_font_6x12_tr);
    u8g2.drawStr(0, 10, "Status");
    u8g2.drawStr(0, 22, wifiLine);
    u8g2.drawStr(0, 34, bleLine);
    u8g2.drawStr(0, 46, sleepLine);
#if HDS_ENABLE_GRINDER
    u8g2.drawStr(0, 58, grinderSettings.enabled ? grinderLine : driftLine);
#else
    u8g2.drawStr(0, 58, driftLine);
#endif
  } while (u8g2.nextPage());
  menuFrameDirty = false;
}

#if HDS_FEATURE_WIFI
void resetWifi() {
  const bool saved = resetWifiCredentials();
  actionMessage = saved ? "WiFi Reset" : "WiFi Reset Failed";
  actionMessage2 = saved ? "Restart on exit" : "Storage error";
  menuActionMessageChanged();
  t_actionMessageDelay = 1000;
  if (saved) markMenuRestartRequired();
}
#endif

void toggleHeartbeat() {
  toggleStoredBool(b_requireHeartBeat, KEY_HEARTBEAT, "Heartbeat",
                   menuHeartbeatLabel);
}

void toggleTapTare() {
  toggleStoredBool(b_tapTareEnabled, KEY_TAP_TARE, "2x Tap Tare",
                   menuTapTareLabel);
}

void toggleTapTimer() {
  toggleStoredBool(b_tapTimerEnabled, KEY_TAP_TIMER, "3x Tap Timer",
                   menuTapTimerLabel);
}

void toggleFlipScreen() {
  if (toggleStoredBool(b_screenFlipped, KEY_SCREEN_FLIP, "Flip Screen",
                       menuFlipScreenLabel)) {
    u8g2.setDisplayRotation(b_screenFlipped ? U8G2_R0 : U8G2_R2);
  }
}

void toggleTimeOnTop() {
  const bool enabled = !b_timeOnTop;
  const bool stored = storagePutBool(KEY_TIME_ON_TOP, enabled);
  if (stored) b_timeOnTop = enabled;
  snprintf(menuTimeOnTopLabel, sizeof(menuTimeOnTopLabel), "Top: %s",
           b_timeOnTop ? "Time" : "Weight");
  showStoredAction("Top", enabled, stored);
}

void toggleBtnFuncWhileConnected() {
  toggleStoredBool(b_btnFuncWhileConnected, KEY_BTN_CONN, "BLE Buttons",
                   menuBleButtonsLabel);
}

void toggleAutoSleep() {
  toggleStoredBool(b_autoSleep, KEY_AUTO_SLEEP, "Auto Sleep",
                   menuAutoSleepLabel);
}

void toggleQuickBoot() {
  toggleStoredBool(b_quickBoot, KEY_QUICK_BOOT, "Quick Boot",
                   menuQuickBootLabel);
}

#ifdef ADS1232ADC
void updateWakeOnWeightLabel() {
  static const char *const labels[] = { "o", "2", "3", "4" };
  const uint8_t index = (i_wow_interval > 0 && i_wow_interval < WOW_INTERVAL_COUNT)
                            ? i_wow_interval
                            : 0;
  snprintf(menuWakeOnWeightLabel, sizeof(menuWakeOnWeightLabel),
           "WakeOnWeight %s", labels[index]);
}

void cycleWakeOnWeight() {
  const bool calibrated = f_calibration_value != CALIBRATION_VALUE_DEFAULT &&
                          isValidCalibrationValue(f_calibration_value);
  if (!calibrated && i_wow_interval == 0) {
    actionMessage = "WakeOnWeight";
    actionMessage2 = "Please calibrate";
    menuActionMessageChanged();
    t_actionMessageDelay = 2000;
    return;
  }
  const int next = calibrated ? (i_wow_interval + 1) % WOW_INTERVAL_COUNT : 0;
  const bool stored = storagePutInt(KEY_WOW_INTERVAL, next);
  if (stored) i_wow_interval = next;
  updateWakeOnWeightLabel();
  static const char *const valueText[] = { "Off", "Sleep 2s", "Sleep 3s", "Sleep 4s" };
  actionMessage = stored ? "WakeOnWeight" : "Save Failed";
  actionMessage2 = stored ? valueText[next] : "WakeOnWeight";
  menuActionMessageChanged();
  t_actionMessageDelay = 1000;
}
#endif

void cycleDriftComp() {
  constexpr float values[] = { 0.0f, 0.05f, 0.075f, 0.10f, 0.20f };
  uint8_t current = 0;
  for (uint8_t index = 0; index < getMenuSize(values); ++index) {
    if (fabsf(f_maxDriftCompensation - values[index]) < 0.0001f) current = index;
  }
  const float next = values[(current + 1) % getMenuSize(values)];
  const bool stored = storagePutFloat(KEY_DRIFT_MAX, next);
  if (stored) setMaxDriftCompensation(next);
  refreshMenuRows();
  actionMessage = stored ? "Drift" : "Save Failed";
  actionMessage2 = stored ? String(menuDriftLabel + 7) : "Drift";
  menuActionMessageChanged();
  t_actionMessageDelay = 1000;
}

#if HDS_ENABLE_GRINDER
void grinderSetActionMessage(const char *line1, const char *line2 = nullptr) {
  actionMessage = line1;
  actionMessage2 = line2 == nullptr ? "Default" : line2;
  menuActionMessageChanged();
  t_actionMessageDelay = 1500;
}

void toggleGrinder() {
  toggleIntegration(IntegrationMode::Grinder);
}

void grinderSelectPlugMenu() {
  if (!grinderSettings.enabled) {
    grinderSetActionMessage("Enable Mode", "First");
    return;
  }
  if (!integrationCanRestart()) {
    blockIntegrationChange();
    return;
  }
  if (!grinderBleAvailable()) {
    grinderSetActionMessage("BLE Off", "No Plugs");
    return;
  }
  grinderDisconnectToFinding();
  grinderRuntime.discoveredCount = 0;
  grinderPlugPicker = GrinderPlugPicker::Disconnecting;
  grinderPlugPickerStartedAt = millis();
  grinderPlugPickerIndex = 0;
  invalidateMenuFrame();
}

void grinderDrawPlugList(uint8_t selected) {
  const uint8_t total = grinderRuntime.discoveredCount + 1;
  const uint8_t rows = 6;
  uint8_t first = (selected / rows) * rows;
  invalidateEnergyOledFrame();
  u8g2.firstPage();
  do {
    u8g2.setFont(u8g2_font_5x8_tr);
    for (uint8_t row = 0; row < rows; row++) {
      const uint8_t choice = first + row;
      if (choice >= total) {
        break;
      }
      const uint8_t y = 9 + row * 10;
      if (choice == selected) {
        u8g2.drawStr(0, y, ">");
      }
      if (choice == 0) {
        u8g2.drawStr(8, y, "Back");
      } else {
        u8g2.drawStr(8, y, grinderRuntime.discovered[choice - 1].mac);
      }
    }
  } while (u8g2.nextPage());
}

void grinderCancelPlugSelection() {
  if (grinderPlugPicker != GrinderPlugPicker::Idle) {
    grinderBleStopScan();
    grinderPlugPicker = GrinderPlugPicker::Idle;
    invalidateMenuFrame();
  }
}

static bool grinderRenderPlugSelection() {
  const unsigned long now = millis();
  if (grinderPlugPicker == GrinderPlugPicker::Disconnecting) {
    if (!grinderBleBusy() && grinderBleStartScan(nullptr)) {
      grinderPlugPicker = GrinderPlugPicker::Scanning;
      grinderPlugPickerStartedAt = now;
    } else if (now - grinderPlugPickerStartedAt >= 1000) {
      grinderCancelPlugSelection();
      grinderSetActionMessage("BLE Busy", "Try Again");
    }
  }
  if (grinderPlugPicker == GrinderPlugPicker::Scanning &&
      (!grinderBleScanActive() || now - grinderPlugPickerStartedAt >= 3000)) {
    grinderBleStopScan();
    grinderRuntime.discoveredCount = grinderBleCopyDiscoveries(grinderRuntime.discovered,
                                                                 getMenuSize(grinderRuntime.discovered));
    if (grinderRuntime.discoveredCount) {
      grinderPlugPicker = GrinderPlugPicker::Choosing;
      invalidateMenuFrame();
    } else {
      grinderCancelPlugSelection();
      grinderSetActionMessage("No Plugs");
    }
  }
  if (grinderPlugPicker == GrinderPlugPicker::Idle) return false;
  if (menuFrameDirty) {
    if (grinderPlugPicker == GrinderPlugPicker::Choosing) grinderDrawPlugList(grinderPlugPickerIndex);
    else refreshOLED((char *)"Finding", (char *)"Plugs");
    menuFrameDirty = false;
  }
  return true;
}

static void grinderConfirmSelectedPlug() {
  if (grinderPlugPicker != GrinderPlugPicker::Choosing) return;
  grinderCancelPlugSelection();
  if (grinderPlugPickerIndex == 0) return;
  grinderCopyCString(grinderSettings.selectedMac, sizeof(grinderSettings.selectedMac),
                     grinderRuntime.discovered[grinderPlugPickerIndex - 1].mac);
  grinderSaveSettings();
  grinderRuntimeReset();
  Serial.printf("[grinder] selected mac=%s\n", grinderSettings.selectedMac);
  grinderSetActionMessage("Plug Selected", "Saved");
}

static inline float grinderClampDraft(float value, float minValue, float maxValue) {
  if (value < minValue) {
    return minValue;
  }
  if (value > maxValue) {
    return maxValue;
  }
  return value;
}

static inline void grinderDrawNumberEditor(const char *title, float value, uint8_t selected, const char *unit) {
  char valueLine[24];
  snprintf(valueLine, sizeof(valueLine), "%.1f%s Save", value, unit);
  invalidateEnergyOledFrame();
  u8g2.firstPage();
  do {
    u8g2.setFont(u8g2_font_6x12_tr);
    u8g2.drawStr(0, 10, title);
    const char *lines[] = { "Back", "-0.1", "+0.1", valueLine };
    for (uint8_t row = 0; row < 4; row++) {
      const uint8_t y = 25 + row * 12;
      if (row == selected) {
        u8g2.drawStr(0, y, ">");
      }
      u8g2.drawStr(10, y, lines[row]);
    }
  } while (u8g2.nextPage());
}

static inline float grinderApplyDraftStep(float draft, float step, float minValue, float maxValue) {
  return grinderClampDraft(draft + step, minValue, maxValue);
}

static inline float grinderHandleDraftAdjust(const char *title, float draft, float step, float minValue, float maxValue, uint8_t selected, const char *unit) {
  const uint32_t startedAt = millis();
  uint32_t lastStepAt = 0;
  bool held = false;
  while (digitalRead(BUTTON_SQUARE) == LOW) {
    if (b_ota) return draft;
    if (!b_menu) return draft;
    serviceMenuEditor();
    power_off(-1);
    const uint32_t now = millis();
    if (now - startedAt >= 650 && now - lastStepAt >= 250) {
      draft = grinderApplyDraftStep(draft, step * 10.0f, minValue, maxValue);
      grinderDrawNumberEditor(title, draft, selected, unit);
      lastStepAt = now;
      held = true;
    }
    delay(20);
  }
  if (!held) {
    draft = grinderApplyDraftStep(draft, step, minValue, maxValue);
  }
  return draft;
}

static inline bool grinderEditNumber(const char *title, float *output, float minValue, float maxValue, const char *unit = "g") {
  float draft = *output;
  uint8_t selected = 0;
  waitForMenuButtonRelease();
  while (true) {
    if (b_ota) return false;
    if (!b_menu) return false;
    serviceMenuEditor();
    power_off(-1);
    grinderDrawNumberEditor(title, draft, selected, unit);
    if (digitalRead(BUTTON_CIRCLE) == LOW) {
      selected = (selected + 1) % 4;
      waitForMenuButtonRelease();
    }
    if (digitalRead(BUTTON_SQUARE) == LOW) {
      if (selected == 0) {
        waitForMenuButtonRelease();
        return false;
      }
      if (selected == 1) {
        draft = grinderHandleDraftAdjust(title, draft, -0.1f, minValue, maxValue, selected, unit);
      } else if (selected == 2) {
        draft = grinderHandleDraftAdjust(title, draft, 0.1f, minValue, maxValue, selected, unit);
      } else {
        *output = draft;
        waitForMenuButtonRelease();
        return true;
      }
    }
    delay(40);
  }
}

void grinderTargetMenu() {
  float value = grinderSettings.targetGrams;
  if (grinderEditNumber("Target g", &value, GRINDER_TARGET_MIN_GRAMS, GRINDER_TARGET_MAX_GRAMS)) {
    grinderSettings.targetGrams = value;
    grinderNormalizeSettings();
    grinderResetAdaptiveSafety();
    grinderSaveSettings();
    grinderSetActionMessage("Target Saved");
  }
}

void grinderSafetyMenu() {
  float value = grinderSettings.safetyMarginGrams;
  if (grinderEditNumber("Safety g", &value, 0.0f, grinderMaxSafetyGrams(grinderSettings.targetGrams))) {
    grinderSettings.safetyMarginGrams = value;
    grinderResetAdaptiveSafety();
    grinderSaveSettings();
    grinderSetActionMessage("Safety Saved");
  }
}

void grinderMaxRateMenu() {
  float value = grinderSettings.maxRateGps;
  if (grinderEditNumber("Max Rate", &value, GRINDER_MIN_RATE_GPS, GRINDER_MAX_RATE_GPS, " g/s")) {
    const bool saved = grinderSaveMaxRateGps(roundf(value * 10.0f) / 10.0f);
    grinderSetActionMessage(saved ? "Max Rate Saved" : "Save Failed");
  }
}

void grinderZeroRangeMenu() {
  float value = grinderSettings.zeroMaxGrams;
  if (grinderEditNumber("Zero +/-g", &value, 0.1f, 20.0f)) {
    grinderSettings.zeroMinGrams = -value;
    grinderSettings.zeroMaxGrams = value;
    grinderSaveSettings();
    grinderSetActionMessage("Zero Saved");
  }
}
#endif

void calibrate() {
  calibrationReturnToMenu = b_menu;
  b_menu = false;
  i_cal_weight = 0;
  i_button_cal_status = 1;
  b_calibration = true;
  i_calibration = 0;
}

struct CalibrationRawCapture {
  long raw = 0;
  long firstRaw = 0;
  long secondRaw = 0;
  long spread = 0;
  uint8_t validSamples = 0;
  bool signalTimeout = false;
  bool dataOutOfRange = false;
};

static bool b_calibrationSampleWindowActive = false;
static bool b_calibrationZeroCaptured = false;
static CalibrationRawCapture calibrationZeroCapture;

void calibrationSetStatus(CalibrationRejectReason reason) {
  snprintf(c_calibrationStatus, sizeof(c_calibrationStatus), "%s",
           calibrationRejectReasonText(reason));
  b_calibrationInvalid = reason != CAL_REJECT_NONE;
}

void calibrationResetLastDiagnostics() {
  f_lastCalibrationCandidate = 0.0f;
  f_lastCalibrationVerifiedWeight = 0.0f;
  i_lastCalibrationZeroRaw = 0;
  i_lastCalibrationLoadRaw = 0;
  i_lastCalibrationRawDelta = 0;
  i_lastCalibrationSpread = 0;
}

void calibrationEnsureSampleWindow() {
  if (!b_calibrationSampleWindowActive) {
#if HDS_ENABLE_GRINDER
    if (grinderRuntimeLocksScaleSampling()) {
      Serial.println("Calibration samples locked by grinder");
      return;
    }
#endif
    scale.setSamplesInUse(16);
    b_calibrationSampleWindowActive = true;
  }
}

void calibrationRestoreSampleWindow() {
  if (b_calibrationSampleWindowActive) {
    setScaleSamplesInUseWhenReady(1, "calibration restore");
    b_calibrationSampleWindowActive = false;
  }
}

void calibrationFinish(bool returnToMenu) {
  const bool needsBootTare = b_bootTare && !b_calibrationZeroCaptured;
  const bool restoreMenu = returnToMenu || calibrationReturnToMenu;
  calibrationReturnToMenu = false;
  i_button_cal_status = 0;
  b_calibration = false;
  b_calibrationZeroCaptured = false;
  clearPendingAutomaticTareState();
  consumeScaleTareStatus();
  calibrationRestoreSampleWindow();
  if (needsBootTare) {
    b_bootTare = true;
    t_bootTare = millis();
  }
  if (restoreMenu) {
    b_menu = true;
    invalidateMenuFrame();
  }
}

void calibrationPrintDiagnostics(CalibrationRejectReason reason,
                                 float previousFactor,
                                 float candidateFactor,
                                 const CalibrationRawCapture *zeroCapture,
                                 const CalibrationRawCapture *loadCapture,
                                 float verifiedWeight) {
  long zeroRaw = zeroCapture != nullptr ? zeroCapture->raw : 0;
  long loadRaw = loadCapture != nullptr ? loadCapture->raw : 0;
  long rawDelta = loadRaw - zeroRaw;
  Serial.print(F("Calibration "));
  Serial.print(reason == CAL_REJECT_NONE ? F("accepted") : F("failed"));
  Serial.print(F(": reason="));
  Serial.print(calibrationRejectReasonText(reason));
  Serial.print(F(" prev="));
  Serial.print(previousFactor, 6);
  Serial.print(F(" candidate="));
  Serial.print(candidateFactor, 6);
  Serial.print(F(" verified_g="));
  Serial.print(verifiedWeight, 4);
  Serial.print(F(" zero_raw="));
  Serial.print(zeroRaw);
  Serial.print(F(" load_raw="));
  Serial.print(loadRaw);
  Serial.print(F(" delta="));
  Serial.print(rawDelta);
  Serial.print(F(" zero_spread="));
  Serial.print(zeroCapture != nullptr ? zeroCapture->spread : 0);
  Serial.print(F(" load_spread="));
  Serial.println(loadCapture != nullptr ? loadCapture->spread : 0);
}

void calibrationRecordDiagnostics(CalibrationRejectReason reason,
                                  float candidateFactor,
                                  const CalibrationRawCapture *zeroCapture,
                                  const CalibrationRawCapture *loadCapture,
                                  float verifiedWeight) {
  calibrationSetStatus(reason);
  f_lastCalibrationCandidate = candidateFactor;
  f_lastCalibrationVerifiedWeight = verifiedWeight;
  i_lastCalibrationZeroRaw = zeroCapture != nullptr ? zeroCapture->raw : 0;
  i_lastCalibrationLoadRaw = loadCapture != nullptr ? loadCapture->raw : 0;
  i_lastCalibrationRawDelta = i_lastCalibrationLoadRaw - i_lastCalibrationZeroRaw;
  long zeroSpread = zeroCapture != nullptr ? zeroCapture->spread : 0;
  long loadSpread = loadCapture != nullptr ? loadCapture->spread : 0;
  i_lastCalibrationSpread = zeroSpread > loadSpread ? zeroSpread : loadSpread;
}

void calibrationShowFailure(CalibrationRejectReason reason) {
  const char *reasonText = calibrationRejectReasonText(reason);
  const char *displayText = calibrationRejectReasonDisplayText(reason);
  Serial.print(F("Calibration failed: "));
  Serial.println(reasonText);
  invalidateEnergyOledFrame();
  u8g2.firstPage();
  u8g2.setFont(FONT_S);
  do {
    u8g2.drawUTF8(AC((char *)"Calibration failed"),
                  u8g2.getMaxCharHeight() + i_margin_top,
                  (char *)"Calibration failed");
    u8g2.drawUTF8(AC((char *)displayText), LCDHeight - i_margin_bottom,
                  (char *)displayText);
  } while (u8g2.nextPage());
#ifdef BUZZER
  buzzer.off();
#endif
  delay(1000);
}

void calibrationShowUsbWarning() {
  Serial.println(F("Calibration warning: USB connected"));
  invalidateEnergyOledFrame();
  u8g2.firstPage();
  u8g2.setFont(FONT_S);
  do {
    u8g2.drawUTF8(AC((char *)"Unplug USB"),
                  u8g2.getMaxCharHeight() + i_margin_top,
                  (char *)"Unplug USB");
    u8g2.drawUTF8(AC((char *)"Cal in 5s"), LCDHeight - i_margin_bottom,
                  (char *)"Cal in 5s");
  } while (u8g2.nextPage());
#ifdef BUZZER
  buzzer.off();
#endif
  delay(5000);
}

long calibrationRawSpread(long firstRaw, long secondRaw) {
  long spread = secondRaw - firstRaw;
  return spread < 0 ? -spread : spread;
}

void calibrationStoreRawCapture(CalibrationRawCapture &capture,
                                const ADS1232DebugInfo &firstInfo,
                                const ADS1232DebugInfo &secondInfo,
                                long spread) {
  capture.firstRaw = firstInfo.smoothedValue;
  capture.secondRaw = secondInfo.smoothedValue;
  capture.spread = spread;
  capture.raw = (capture.firstRaw + capture.secondRaw) / 2;
  capture.validSamples = firstInfo.validSamples < secondInfo.validSamples
                           ? firstInfo.validSamples
                           : secondInfo.validSamples;
  capture.signalTimeout = firstInfo.signalTimeout || secondInfo.signalTimeout;
  capture.dataOutOfRange = firstInfo.dataOutOfRange || secondInfo.dataOutOfRange;
}

bool calibrationCaptureRaw(CalibrationRawCapture &capture,
                           CalibrationRejectReason unstableReason,
                           CalibrationRejectReason &failureReason) {
  calibrationEnsureSampleWindow();
  capture = CalibrationRawCapture();
  unsigned long start = millis();
  unsigned long lastUpdate = start;
  float stabilityLimit = calibrationStabilityRawLimit(f_calibration_value);
  int previousReadIndex = -1;
  bool hasPrevious = false;
  uint8_t stableReads = 0;
  unsigned long stableStartedAt = 0;
  long stableMin = 0;
  long stableMax = 0;
  ADS1232DebugInfo previousInfo;

  while (millis() - start < CALIBRATION_CAPTURE_TIMEOUT_MS) {
    if (b_ota) return false;
    serviceFuelGauge();
    if (scale.update()) {
      lastUpdate = millis();
      ADS1232DebugInfo currentInfo = scale.getDebugInfo();
      if (!scaleSampleFresh(currentInfo)) {
        capture.signalTimeout = true;
        failureReason = CAL_REJECT_ADC_TIMEOUT;
        return false;
      }
      if (!scaleConversionInRange(currentInfo)) {
        capture.dataOutOfRange = true;
        failureReason = CAL_REJECT_ADC_RANGE;
        return false;
      }
      if (currentInfo.validSamples >= CALIBRATION_MIN_VALID_SAMPLES &&
          currentInfo.readIndex != previousReadIndex) {
        previousReadIndex = currentInfo.readIndex;
        if (hasPrevious) {
          long spread = calibrationRawSpread(previousInfo.smoothedValue,
                                             currentInfo.smoothedValue);
          calibrationStoreRawCapture(capture, previousInfo, currentInfo, spread);
          if ((float)spread <= stabilityLimit) {
            if (stableReads == 0) {
              stableStartedAt = millis();
              stableMin = previousInfo.smoothedValue;
              stableMax = previousInfo.smoothedValue;
            }
            if (currentInfo.smoothedValue < stableMin) {
              stableMin = currentInfo.smoothedValue;
            }
            if (currentInfo.smoothedValue > stableMax) {
              stableMax = currentInfo.smoothedValue;
            }
            stableReads++;
          } else {
            stableReads = 0;
            stableStartedAt = 0;
          }
          long stableWindowSpread = stableMax - stableMin;
          if ((float)stableWindowSpread > stabilityLimit) {
            stableReads = 0;
            stableStartedAt = 0;
          }
          if (stableReads >= CALIBRATION_STABLE_READS_REQUIRED &&
              millis() - stableStartedAt >= CALIBRATION_STABLE_HOLD_MS &&
              (float)stableWindowSpread <= stabilityLimit) {
            failureReason = CAL_REJECT_NONE;
            return true;
          }
        } else {
          capture.raw = currentInfo.smoothedValue;
          capture.validSamples = currentInfo.validSamples;
          hasPrevious = true;
        }
        previousInfo = currentInfo;
      }
    } else if (millis() - lastUpdate > 1500 || scale.getSignalTimeoutFlag()) {
      capture.signalTimeout = true;
      failureReason = CAL_REJECT_ADC_TIMEOUT;
      return false;
    }
    delay(2);
    yield();
  }

  ADS1232DebugInfo info = scale.getDebugInfo();
  failureReason = capture.validSamples < CALIBRATION_MIN_VALID_SAMPLES &&
                          info.validSamples < CALIBRATION_MIN_VALID_SAMPLES
                    ? CAL_REJECT_INSUFFICIENT_SAMPLES
                    : unstableReason;
  return false;
}

void calibrationFail(CalibrationRejectReason reason,
                     float previousFactor,
                     float candidateFactor,
                     const CalibrationRawCapture *zeroCapture,
                     const CalibrationRawCapture *loadCapture,
                     float verifiedWeight) {
  f_calibration_value = previousFactor;
  scale.setCalFactor(f_calibration_value);
  calibrationRecordDiagnostics(reason, candidateFactor, zeroCapture, loadCapture,
                               verifiedWeight);
  calibrationPrintDiagnostics(reason, previousFactor, candidateFactor,
                              zeroCapture, loadCapture, verifiedWeight);
  calibrationShowFailure(reason);
  calibrationFinish(false);
}

bool calibrationSave(float previousCalibrationValue,
                     float newCalibrationValue,
                     const CalibrationRawCapture &zeroCapture,
                     const CalibrationRawCapture &loadCapture,
                     float verifiedWeight) {
  const CalibrationRejectReason result = storageSaveCalibration(newCalibrationValue);
  if (result != CAL_REJECT_NONE) {
    calibrationFail(result, previousCalibrationValue, newCalibrationValue,
                    &zeroCapture, &loadCapture, verifiedWeight);
    return false;
  }
  f_calibration_value = newCalibrationValue;
  scale.setCalFactor(f_calibration_value);
  calibrationRecordDiagnostics(CAL_REJECT_NONE, f_calibration_value,
                               &zeroCapture, &loadCapture, verifiedWeight);
  calibrationPrintDiagnostics(CAL_REJECT_NONE, previousCalibrationValue,
                              f_calibration_value, &zeroCapture, &loadCapture,
                              verifiedWeight);
  return true;
}

void calibration(int input) {
  if (b_calibration == true) {
    char c_calval[25];
    if (input == 1) {
      calibrationFail(CAL_REJECT_SMART_CAL_DISABLED, f_calibration_value, 0.0f,
                      nullptr, nullptr, 0.0f);
      return;
    }
    if (i_button_cal_status == 1) {
      if (input == 0) {
        if (!b_calibrationSampleWindowActive) {
          calibrationResetLastDiagnostics();
          b_calibrationZeroCaptured = false;
        }
        calibrationEnsureSampleWindow();
        invalidateEnergyOledFrame();
        u8g2.firstPage();
        do {
          if (b_screenFlipped)
            u8g2.setDisplayRotation(U8G2_R0);
          else
            u8g2.setDisplayRotation(U8G2_R2);
          u8g2.setFontMode(1);
          u8g2.setDrawColor(1);
          u8g2.setFont(FONT_S);
          int x, y;
          x = 0;
          y = u8g2.getMaxCharHeight();
          u8g2.drawUTF8(x, y, "Calibration Weight");
          x += 5;
          y += u8g2.getMaxCharHeight();
          u8g2.drawUTF8(x, y, weights[0]);
          x = 64;
          u8g2.drawUTF8(x, y, weights[3]);
          x = 5;
          y += u8g2.getMaxCharHeight();
          u8g2.drawUTF8(x, y, weights[1]);
          x = 64;
          u8g2.drawUTF8(x, y, weights[4]);
          x = 5;
          y += u8g2.getMaxCharHeight();
          u8g2.drawUTF8(x, y, weights[2]);
          x = 64;
          u8g2.drawUTF8(x, y, weights[5]);
          if (i_cal_weight == 0 || i_cal_weight == 3)
            y = y - u8g2.getMaxCharHeight() * 2;
          if (i_cal_weight == 1 || i_cal_weight == 4)
            y = y - u8g2.getMaxCharHeight();
          if (i_cal_weight == 0 || i_cal_weight == 1 || i_cal_weight == 2)
            x = 0;
          else
            x = 64 - 5;
          int x0 = x;
          int x1 = x;
          int x2 = x0 + 4;
          int y0 = y - u8g2.getMaxCharHeight() + 6;
          int y1 = y;
          int y2 = y - (y1 - y0) / 2;
          u8g2.drawTriangle(x0, y0, x1, y1, x2, y2);

          u8g2.setDrawColor(2);
          drawButton();
        } while (u8g2.nextPage());
      }
      if (input == 1) {
        calibrationEnsureSampleWindow();
        invalidateEnergyOledFrame();
        u8g2.firstPage();
        u8g2.setFont(FONT_S);
        do {
          u8g2.drawUTF8(AC((char *)"Remove all weight"),
                        u8g2.getMaxCharHeight() + i_margin_top + 3,
                        (char *)"Remove all weight");
          u8g2.drawUTF8(AC((char *)"to start calibration"),
                        LCDHeight - i_margin_bottom - 3,
                        (char *)"to start calibration");
        } while (u8g2.nextPage());
      }
    }
    if (i_button_cal_status == 2) {
      Serial.println("Before if check, i_cal_weight = " + String(i_cal_weight));

      if (i_cal_weight == 0) {
        calibrationFinish(true);
        return;
      }
      if (b_is_charging) {
        calibrationShowUsbWarning();
      }
      if (input == 0) {
        invalidateEnergyOledFrame();
        u8g2.firstPage();
        u8g2.setFont(FONT_S);
        do {
          u8g2.drawUTF8(AC((char *)"Remove weight"),
                        u8g2.getMaxCharHeight() + i_margin_top,
                        (char *)"Remove weight");
          u8g2.drawUTF8(AC((char *)"from scale"), LCDHeight - i_margin_bottom,
                        (char *)"from scale");
        } while (u8g2.nextPage());
#ifdef BUZZER
        buzzer.off();
#endif
        delay(2000);
      }
      invalidateEnergyOledFrame();
      u8g2.firstPage();
      u8g2.setFont(FONT_S);
      do {
        u8g2.drawUTF8(AC((char *)"Calibrating 0g"),
                      u8g2.getMaxCharHeight() + i_margin_top,
                      (char *)"Calibrating 0g");
        u8g2.drawUTF8(AC((char *)"Wait: 3s"), LCDHeight - i_margin_bottom,
                      (char *)"Wait: 3s");
      } while (u8g2.nextPage());
#ifdef BUZZER
      buzzer.off();
#endif
      delay(1000);
      invalidateEnergyOledFrame();
      u8g2.firstPage();
      u8g2.setFont(FONT_S);
      do {
        u8g2.drawUTF8(AC((char *)"Calibrating 0g"),
                      u8g2.getMaxCharHeight() + i_margin_top,
                      (char *)"Calibrating 0g");
        u8g2.drawUTF8(AC((char *)"Wait: 2s"), LCDHeight - i_margin_bottom,
                      (char *)"Wait: 2s");
      } while (u8g2.nextPage());
#ifdef BUZZER
      buzzer.off();
#endif
      delay(1000);

      invalidateEnergyOledFrame();
      u8g2.firstPage();
      u8g2.setFont(FONT_S);
      do {
        u8g2.drawUTF8(AC((char *)"Calibrating 0g"),
                      u8g2.getMaxCharHeight() + i_margin_top,
                      (char *)"Calibrating 0g");
        u8g2.drawUTF8(AC((char *)"Wait: 1s"), LCDHeight - i_margin_bottom,
                      (char *)"Wait: 1s");
      } while (u8g2.nextPage());
#ifdef BUZZER
      buzzer.off();
#endif
      delay(1000);

      invalidateEnergyOledFrame();
      u8g2.firstPage();
      u8g2.setFont(FONT_S);
      do {
        u8g2.drawUTF8(AC((char *)"Calibrating 0g"), AM(),
                      (char *)"Calibrating 0g");
      } while (u8g2.nextPage());

      float previousCalibrationValue = f_calibration_value;
      CalibrationRejectReason zeroFailureReason = CAL_REJECT_NONE;
      if (!calibrationCaptureRaw(calibrationZeroCapture,
                                 CAL_REJECT_UNSTABLE_ZERO,
                                 zeroFailureReason)) {
        if (b_ota) {
          calibrationFinish(false);
          return;
        }
        calibrationFail(zeroFailureReason, previousCalibrationValue, 0.0f,
                        &calibrationZeroCapture, nullptr, 0.0f);
        return;
      }
      scale.tare();
      consumeScaleTareStatus();
      if (scale.getSignalTimeoutFlag()) {
        calibrationFail(CAL_REJECT_ADC_TIMEOUT, previousCalibrationValue, 0.0f,
                        &calibrationZeroCapture, nullptr, 0.0f);
        return;
      }
      b_calibrationZeroCaptured = true;
      i_lastCalibrationZeroRaw = calibrationZeroCapture.raw;
      i_lastCalibrationLoadRaw = 0;
      i_lastCalibrationRawDelta = 0;
      i_lastCalibrationSpread = calibrationZeroCapture.spread;
      Serial.print(F("0g raw captured: "));
      Serial.print(calibrationZeroCapture.raw);
      Serial.print(F(" spread="));
      Serial.print(calibrationZeroCapture.spread);
      Serial.print(F(" valid="));
      Serial.println(calibrationZeroCapture.validSamples);
      Serial.println(F("0g calibration done"));
      invalidateEnergyOledFrame();
      u8g2.firstPage();
      u8g2.setFont(FONT_S);
      do {
        u8g2.drawUTF8(AC((char *)"0g calibration done"), AM(),
                      (char *)"0g calibration done");
      } while (u8g2.nextPage());
#ifdef BUZZER
      buzzer.beep(1, BUZZER_DURATION);

      buzzer.off();
#endif
      delay(1000);
      i_button_cal_status++;
    }
    if (i_button_cal_status == 3) {
      if (input == 0) {
        if (i_cal_weight <= 0 || i_cal_weight >= getMenuSize(weight_values)) {
          calibrationFail(CAL_REJECT_UNKNOWN_MASS, f_calibration_value, 0.0f,
                          &calibrationZeroCapture, nullptr, 0.0f);
          return;
        }
        scale.update();
        const float known_mass = weight_values[i_cal_weight];
        char buffer[50];
        snprintf(buffer, sizeof(buffer), "Place %s weight",
                 weights[i_cal_weight]);

        invalidateEnergyOledFrame();
        u8g2.firstPage();
        u8g2.setFont(FONT_S);
        do {
          u8g2.drawUTF8(AC((char *)trim(buffer)),
                        u8g2.getMaxCharHeight() + i_margin_top,
                        (char *)trim(buffer));
          u8g2.drawUTF8(AC((char *)"Wait: 3s"), LCDHeight - i_margin_bottom,
                        (char *)"Wait: 3s");
        } while (u8g2.nextPage());
#ifdef BUZZER
        buzzer.off();
#endif
        delay(1000);

        invalidateEnergyOledFrame();
        u8g2.firstPage();
        u8g2.setFont(FONT_S);
        do {
          u8g2.drawUTF8(AC((char *)trim(buffer)),
                        u8g2.getMaxCharHeight() + i_margin_top,
                        (char *)trim(buffer));
          u8g2.drawUTF8(AC((char *)"Wait: 2s"), LCDHeight - i_margin_bottom,
                        (char *)"Wait: 2s");
        } while (u8g2.nextPage());
#ifdef BUZZER
        buzzer.off();
#endif
        delay(1000);

        invalidateEnergyOledFrame();
        u8g2.firstPage();
        u8g2.setFont(FONT_S);
        do {
          u8g2.drawUTF8(AC((char *)trim(buffer)),
                        u8g2.getMaxCharHeight() + i_margin_top,
                        (char *)trim(buffer));
          u8g2.drawUTF8(AC((char *)"Wait: 1s"), LCDHeight - i_margin_bottom,
                        (char *)"Wait: 1s");
        } while (u8g2.nextPage());
#ifdef BUZZER
        buzzer.off();
#endif
        delay(1000);

        invalidateEnergyOledFrame();
        u8g2.firstPage();
        u8g2.setFont(FONT_S);
        do {

          u8g2.drawUTF8(AC((char *)"Calibrating"), AM(), (char *)"Calibrating");
        } while (u8g2.nextPage());
#ifdef BUZZER
        buzzer.off();
#endif
        delay(1000);
        float previousCalibrationValue = f_calibration_value;
        if (!b_calibrationZeroCaptured) {
          calibrationFail(CAL_REJECT_UNSTABLE_ZERO, previousCalibrationValue,
                          0.0f, nullptr, nullptr, 0.0f);
          return;
        }

        CalibrationRawCapture loadCapture;
        CalibrationRejectReason loadFailureReason = CAL_REJECT_NONE;
        if (!calibrationCaptureRaw(loadCapture, CAL_REJECT_UNSTABLE_LOAD,
                                   loadFailureReason)) {
          if (b_ota) {
            calibrationFinish(false);
            return;
          }
          calibrationFail(loadFailureReason, previousCalibrationValue, 0.0f,
                          &calibrationZeroCapture, &loadCapture, 0.0f);
          return;
        }

        long rawDelta = loadCapture.raw - calibrationZeroCapture.raw;
        float candidateCalibrationValue = (float)rawDelta / known_mass;
        CalibrationRejectReason validationReason =
          validateCalibrationCandidateBasics(known_mass, rawDelta,
                                             candidateCalibrationValue);
        if (validationReason != CAL_REJECT_NONE) {
          calibrationFail(validationReason, previousCalibrationValue,
                          candidateCalibrationValue, &calibrationZeroCapture,
                          &loadCapture, 0.0f);
          return;
        }

        scale.setCalFactor(candidateCalibrationValue);
        float verifiedWeight = scale.getData();
        validationReason = validateCalibrationVerification(known_mass,
                                                           verifiedWeight);
        if (validationReason != CAL_REJECT_NONE) {
          calibrationFail(validationReason, previousCalibrationValue,
                          candidateCalibrationValue, &calibrationZeroCapture,
                          &loadCapture, verifiedWeight);
          return;
        }

        if (!calibrationSave(previousCalibrationValue, candidateCalibrationValue,
                             calibrationZeroCapture, loadCapture, verifiedWeight)) {
          return;
        }
        Serial.print(F("New calibration value f: "));
        Serial.println(f_calibration_value);
        formatFloatSafe(c_calval, sizeof(c_calval), f_calibration_value, 2);
        Serial.print(F("New calibration value c: "));
        Serial.println(trim(c_calval));

        invalidateEnergyOledFrame();
        u8g2.firstPage();
        u8g2.setFont(FONT_S);
        do {
          u8g2.drawUTF8(AC((char *)"Recalibration done"), AM(),
                        (char *)"Recalibration done");
        } while (u8g2.nextPage());
#ifdef BUZZER
        buzzer.off();
#endif
        delay(1000);
#ifdef BUZZER
        buzzer.beep(1, BUZZER_DURATION);
        buzzer.off();
#endif
        delay(1000);
        calibrationFinish(false);
        return;
      }
    }
  }
}

#if HDS_FEATURE_PULL_OTA
void wifiUpdate(const PullOtaTargetVersion &target) {
  if (b_softSleep) {
    wakeScaleFromSoftSleep("WiFi OTA wake");
  }
#if HDS_ENABLE_ENERGY_MENU
  recordEnergyActivity();
#endif
#ifdef BUZZER
  buzzer.off();
#endif
  if (pullOtaTargetIsAssignedCustomBuild(target)) {
    customBuildStart(false, false);
  } else {
    pullOtaUpdate(target);
  }
  invalidateMenuFrame();
}

void wifiUpdate() {
  wifiUpdate(pullOtaNoTargetVersion());
}
#endif

void showAbout() {
  actionMessage = FIRMWARE_VER;
  actionMessage2 = LINE3;
  String buildIdentity;
#ifdef HDS_CUSTOM_BUILD_COMBINATION_HASH
  const String installedCombination = HDS_CUSTOM_BUILD_COMBINATION_HASH;
  if (installedCombination.length() == 64) {
    String hashPrefix = installedCombination.substring(0, 8);
    hashPrefix.toUpperCase();
    buildIdentity = String("Build: ") + hashPrefix;
  }
#endif
  b_showAbout = true;
  u8g2.setFont(FONT_S);
  invalidateEnergyOledFrame();
  u8g2.firstPage();
  do {
    u8g2.setFont(FONT_S);
    if (u8g2.getUTF8Width(actionMessage.c_str()) > LCDWidth) u8g2.setFont(u8g2_font_5x7_tr);
    u8g2.drawStr(AC(actionMessage.c_str()), AM() - 24, actionMessage.c_str());
    u8g2.setFont(FONT_S);
    u8g2.drawStr(AC(actionMessage2.c_str()), AM() - (buildIdentity.length() ? 8 : 0), actionMessage2.c_str());
    u8g2.drawStr(AC(GIT_REV), AM() + (buildIdentity.length() ? 8 : 24), GIT_REV);
    if (buildIdentity.length()) {
      u8g2.drawStr(AC(buildIdentity.c_str()), AM() + 24, buildIdentity.c_str());
    }
  } while (u8g2.nextPage());
#ifdef BUZZER
  buzzer.off();
#endif
  menuFrameDirty = false;
}

void showLogo() {
  b_showLogo = true;
  invalidateEnergyOledFrame();
  u8g2.firstPage();

  do {
    if (!b_showNumber) {
      u8g2.setFont(u8g2_font_logisoso22_tf);
      u8g2.drawStr(AC("Half"), 26, "Half");
      u8g2.drawBox(4, LCDHeight / 2, LCDWidth - 4 * 2, 2);
      u8g2.drawStr(AC("Decent"), LCDHeight - 2, "Decent");
    } else {
      u8g2.drawXBM(121, 52, 7, 12, image_battery_4);
      u8g2.drawXBM(3, 51, 5, 13, image_ble_enabled);
      u8g2.setFont(FONT_TIMER);
      u8g2.drawStr(AC("345"), LCDHeight - 8, "345");

      float number = 1234.5;
      int i_weightInt = (int)number;
      if (number >= 0) {
        b_negativeWeight = false;
      } else {
        b_negativeWeight = true;
      }

      float decimalPart = number - (float)(i_weightInt);
      int i_weightFirstDecimal = abs((int)(decimalPart * 10));
      char integerStr[10] =
        "-0";
      char decimalStr[10] = "0";
      if (number >= 0 || number <= -1) {
        snprintf(integerStr, sizeof(integerStr), "%d", i_weightInt);
      }
      snprintf(decimalStr, sizeof(decimalStr), "%d", i_weightFirstDecimal);
      u8g2.setFont(FONT_GRAM);
      int gramWidth = u8g2.getUTF8Width("g");
      u8g2.setFont(FONT_WEIGHT);
      int integerWidth = u8g2.getUTF8Width(trim(integerStr));
      int decimalWidth = u8g2.getUTF8Width(trim(decimalStr));
      int decimalPointWidth = u8g2.getUTF8Width(".");
      if (number <= -1000.0)
        gramWidth = 0;
      int x_integer = (128 - (integerWidth + decimalWidth + gramWidth + decimalPointWidth - 6 - 1)) / 2;
      int x_decimalPoint = x_integer + integerWidth - 4;
      int x_decimal = x_decimalPoint + decimalPointWidth - 4;
      int x_gram = x_decimal + decimalWidth - 1;
      int y = AT() - 15;
      u8g2.drawStr(x_decimalPoint, y, ".");
      u8g2.drawStr(x_integer, y,
                   trim(integerStr));
      u8g2.drawStr(x_decimal, y, trim(decimalStr));
      if (number > -1000.0) {
        u8g2.setFont(FONT_GRAM);
        u8g2.drawStr(x_gram, y - 5, "g");
      }
    }
  } while (u8g2.nextPage());
#ifdef BUZZER
  buzzer.off();
#endif
  menuFrameDirty = false;
}

void enableDebug() {
  u8g2.setFont(FONT_M);
  invalidateEnergyOledFrame();
  u8g2.firstPage();
  do {
    u8g2.drawStr(AC((char *)"Exit Menu"), AM(), (char *)"Exit Menu");
  } while (u8g2.nextPage());
#ifdef BUZZER
  buzzer.off();
#endif
  delay(1000);
  b_debug = true;
  leaveMenu();
}

void calibrateVoltage() {
#ifdef ADS1115ADC
  return;
#endif
  if (!fuelGaugeLegacyHardware()) return;
  actionMessage = "Calibrate 4.2v";
  menuActionMessageChanged();
  t_actionMessageDelay = 1000;
  const int numReadings = 50;
  long adcSum = 0;

  for (int i = 0; i < numReadings; i++) {
    adcSum += analogRead(BATTERY_PIN);
    delay(10);
  }

  float adcValue = adcSum / (float)numReadings;

  float voltageAtPin = (adcValue / adcResolution) * referenceVoltage;
  float batteryVoltage = voltageAtPin * dividerRatio;

  const CalibrationRejectReason result =
    storageSaveBatteryCalibration(4.2f, batteryVoltage, f_batteryCalibrationFactor);
  if (result != CAL_REJECT_NONE) {
    actionMessage = calibrationRejectReasonDisplayText(result);
    menuActionMessageChanged();
    Serial.println(calibrationRejectReasonText(result));
    return;
  }

  Serial.print("Battery Voltage Factor set to: ");
  Serial.println(f_batteryCalibrationFactor);
}

#if HDS_ENABLE_HDS_DRS
void toggleDrsApi() {
  actionMessage2 = "";
  if (stopWatch.isRunning() || hdsDrsBrewStartBusy() || drsSession.upload.bytes ||
      drsWebTarePending || b_ota) {
    actionMessage = "DRS busy";
    menuActionMessageChanged();
    return;
  }
  portENTER_CRITICAL(&drsGuideTransferMux);
  const bool pending = drsGuidePendingPayload != nullptr;
  drsGuideTransferShared.ready = false;
  portEXIT_CRITICAL(&drsGuideTransferMux);
  const bool ble = !drsApiBle;
  if (!pending && hdsDrsStoreApi(ble)) {
    portENTER_CRITICAL(&bleFff4Mux);
    drsInboxSize = 0;
    drsApiBle = ble;
    portEXIT_CRITICAL(&bleFff4Mux);
    drsSession.active = false;
    return;
  }
  actionMessage = pending ? "DRS busy" : "Save failed";
  menuActionMessageChanged();
}

void toggleDrsEnabled() {
  toggleIntegration(IntegrationMode::Drs);
}

#include "hds_drs_standalone.h"
#include "hds_drs_menu_oled.h"
#endif

void refreshMenuRows() {
  updateToggleLabel(menuAppTextLabel, appTextIsEnabled());
  updateToggleLabel(menuHeartbeatLabel, b_requireHeartBeat);
  updateToggleLabel(menuBleButtonsLabel, b_btnFuncWhileConnected);
  updateToggleLabel(menuFlipScreenLabel, b_screenFlipped);
  updateToggleLabel(menuAutoSleepLabel, b_autoSleep);
  updateToggleLabel(menuQuickBootLabel, b_quickBoot);
  updateToggleLabel(menuBatteryProtectLabel, b_batteryProtect);
#ifdef ADS1232ADC
  updateWakeOnWeightLabel();
#endif
  updateToggleLabel(menuTapTareLabel, b_tapTareEnabled);
  updateToggleLabel(menuTapTimerLabel, b_tapTimerEnabled);
  snprintf(menuTimeOnTopLabel, sizeof(menuTimeOnTopLabel), "Top: %s",
           b_timeOnTop ? "Time" : "Weight");
  if (fabsf(f_maxDriftCompensation) < 0.0001f) {
    snprintf(menuDriftLabel, sizeof(menuDriftLabel), "Drift: Off");
  } else if (fabsf(f_maxDriftCompensation - 0.075f) < 0.0001f) {
    snprintf(menuDriftLabel, sizeof(menuDriftLabel), "Drift: 0.075g");
  } else {
    snprintf(menuDriftLabel, sizeof(menuDriftLabel), "Drift: %.2fg",
             f_maxDriftCompensation);
  }
#ifdef BUZZER
  updateToggleLabel(menuBuzzerLabel, b_beep);
#endif
#if HDS_FEATURE_WIFI
  updateToggleLabel(menuWifiLabel, b_wifiOnBoot);
#endif
#if HDS_ENABLE_GRINDER
  updateToggleLabel(menuGrinderEnabledLabel, selectedIntegration == IntegrationMode::Grinder);
  snprintf(menuGrinderTargetLabel, sizeof(menuGrinderTargetLabel),
           "Target: %.1fg", grinderSettings.targetGrams);
  snprintf(menuGrinderSafetyLabel, sizeof(menuGrinderSafetyLabel),
           "Safety: %.1fg", grinderSettings.safetyMarginGrams);
  snprintf(menuGrinderZeroLabel, sizeof(menuGrinderZeroLabel),
           "Zero Range: %.1fg", grinderSettings.zeroMaxGrams);
#endif
#if HDS_ENABLE_ENERGY_MENU
  refreshEnergyMenuRows();
#endif
}

void navigateMenu(int direction) {
  processMenuInfoPageExit();
  recordEnergyActivity();
  if (menuInfoPageActive()) return;
#if HDS_ENABLE_HDS_DRS
  if (currentMenu == drsMenu) return drsNavigate(direction);
#endif
#if HDS_ENABLE_GRINDER
  if (grinderPlugPicker != GrinderPlugPicker::Idle) {
    if (grinderPlugPicker == GrinderPlugPicker::Choosing) {
      const int count = grinderRuntime.discoveredCount + 1;
      grinderPlugPickerIndex = (grinderPlugPickerIndex + direction + count) % count;
      invalidateMenuFrame();
    }
    return;
  }
#endif
  if (currentMenu == connectionsMenu) currentMenuSize = connectionsMenuSize();
  currentIndex = (currentIndex + direction + currentMenuSize) % currentMenuSize;
  currentSelection = currentMenu[currentIndex];
  invalidateMenuFrame();
  Serial.print("currentIndex ");
  Serial.println(currentIndex);
}

void backMenu() {
#if HDS_ENABLE_GRINDER
  if (grinderPlugPicker != GrinderPlugPicker::Idle) {
    grinderCancelPlugSelection();
    return;
  }
#endif
  if (currentMenu == mainMenu) {
    exitMenu();
    return;
  }
#if HDS_ENABLE_HDS_DRS
  if (currentMenu == drsMenu) return drsBack();
#endif
#if HDS_ENABLE_GRINDER
  if (currentMenu == grinderMenu && b_grinderMenuDirectEntry) {
    exitMenu();
    return;
  }
#endif
  const Menu *origin = currentSelection->parentMenu;
  currentMenu = mainMenu;
  currentMenuSize = getMenuSize(mainMenu);
  currentIndex = 0;
  for (int index = 0; index < currentMenuSize; ++index) {
    if (currentMenu[index] == origin) currentIndex = index;
  }
  currentSelection = currentMenu[currentIndex];
  invalidateMenuFrame();
}

void selectMenu() {
  processMenuInfoPageExit();
#if HDS_ENABLE_ENERGY_MENU
  recordEnergyActivity();
#endif
#if HDS_ENABLE_HDS_DRS
  if (currentMenu == drsMenu) {
    invalidateMenuFrame();
    if (!drsSelect()) showStoredAction("DRS", false, false);
    return;
  }
#endif
  if (menuInfoPageActive()) {
    dismissMenuInfoPage();
    return;
  }
#if HDS_ENABLE_GRINDER
  if (grinderPlugPicker != GrinderPlugPicker::Idle) {
    grinderConfirmSelectedPlug();
    return;
  }
#endif
  invalidateMenuFrame();
  if (currentSelection->subMenu) {
    if (currentSelection == &menuScale) {
      currentMenu = scaleMenu;
      currentMenuSize = getMenuSize(scaleMenu);
    } else if (currentSelection == &menuConnections) {
      currentMenu = connectionsMenu;
      currentMenuSize = connectionsMenuSize();
#if HDS_ENABLE_HDS_DRS
    } else if (currentSelection == &menuDrs) {
      drsMenuDirectEntry = false;
      drsUi.open(DrsPanel::Quick);
      currentMenu = drsMenu;
      currentMenuSize = getMenuSize(drsMenu);
#endif
    } else if (currentSelection == &menuDisplay) {
      currentMenu = displayMenu;
      currentMenuSize = getMenuSize(displayMenu);
    } else if (currentSelection == &menuPower) {
      currentMenu = powerMenu;
      currentMenuSize = powerMenuSize();
    } else if (currentSelection == &menuInfo) {
      currentMenu = infoMenu;
      currentMenuSize = getMenuSize(infoMenu);
#if HDS_ENABLE_GRINDER
    } else if (currentSelection == &menuGrinder) {
      b_grinderMenuDirectEntry = false;
      currentMenu = grinderMenu;
      currentMenuSize = getMenuSize(grinderMenu);
#endif
    }
    currentIndex = 0;
    currentSelection = currentMenu[currentIndex];
  } else if (currentSelection->action) {
    currentSelection->action();
  } else if (currentSelection->parentMenu) {
    backMenu();
  }
}

bool renderMenuInfoPage() {
  if (!menuInfoPageActive()) return false;
  if (!menuFrameDirty) return true;
#if HDS_FEATURE_WIFI
  if (b_showWifiData) showWifiStatus();
  else
#endif
  if (b_showStatusData) showStatus();
  else if (b_showAbout) showAbout();
  else if (b_showLogo) showLogo();
  return true;
}

void drawMenuButtonIndicators(int width) {
  u8g2.setDrawColor(2);
  if (digitalRead(BUTTON_CIRCLE) == LOW)
    u8g2.drawBox(0, 0, width, LCDHeight);
  if (digitalRead(BUTTON_SQUARE) == LOW)
    u8g2.drawBox(LCDWidth - width - 1, 0, width, LCDHeight);
  u8g2.setDrawColor(1);
}

void showMenu() {
  processMenuInfoPageExit();
#if HDS_ENABLE_GRINDER
  if (grinderRenderPlugSelection()) return;
#endif
  if (renderMenuInfoPage()) return;
  const unsigned long now = millis();
  if (!menuFrameNeedsRender(now)) return;
  refreshMenuRows();
  const bool actionMessageVisible = now - t_actionMessage < t_actionMessageDelay;
  if (b_screenFlipped)
    u8g2.setDisplayRotation(U8G2_R0);
  else
    u8g2.setDisplayRotation(U8G2_R2);

  u8g2.setFont(FONT_S);
  const int buttonIndicatorWidth = u8g2.getStrWidth(">");
  invalidateEnergyOledFrame();
  u8g2.firstPage();
  do {
    if (actionMessageVisible) {
      u8g2.setFont(FONT_M);
      if (AC(actionMessage.c_str()) < 0)
        u8g2.setFont(FONT_S);
      if (actionMessage2 == "Default")
        u8g2.drawStr(AC(actionMessage.c_str()), AM(), actionMessage.c_str());
      else {
        u8g2.drawStr(AC(actionMessage.c_str()), AM() - 12,
                     actionMessage.c_str());
        u8g2.drawStr(AC(actionMessage2.c_str()), AM() + 12,
                     actionMessage2.c_str());
      }
    }
#if HDS_ENABLE_HDS_DRS
    else if (currentMenu == drsMenu) drsDrawMenu();
#endif
    else {
      currentPage = currentIndex / linesPerPage + 1;
      totalPages = (currentMenuSize + linesPerPage - 1) / linesPerPage;
      const int firstMenuIndex = (currentPage - 1) * linesPerPage;
      const int lineHeight = u8g2.getMaxCharHeight();
      const int labelX = 10;
      char pageInfo[10];
      snprintf(pageInfo, sizeof(pageInfo), "%d/%d", currentPage, totalPages);
      bool pageInfoPending = totalPages > 1;
      const int pageInfoX = pageInfoPending ? AR(pageInfo) - buttonIndicatorWidth - 1 : 0;
      for (int row = 0; row < linesPerPage; row++) {
        const int index = firstMenuIndex + row;
        const Menu *entry = index < currentMenuSize ? currentMenu[index] : nullptr;
        const int baseline = lineHeight * (row + 1);
        if (pageInfoPending && (!entry || labelX + u8g2.getStrWidth(entry->name) < pageInfoX)) {
          u8g2.drawStr(pageInfoX, baseline, pageInfo);
          pageInfoPending = false;
        }
        if (!entry) break;
        if (entry == currentSelection)
          u8g2.drawStr(0, baseline - 1, ">");
        u8g2.drawStr(labelX, baseline, entry->name);
      }
    }
    drawMenuButtonIndicators(buttonIndicatorWidth);
  } while (u8g2.nextPage());
  lastMenuFrameRender = now;
  menuFrameShowsActionMessage = actionMessageVisible;
  menuFrameDirty = false;
}

#endif
