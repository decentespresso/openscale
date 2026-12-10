#ifndef GRINDER_SETTINGS_PERSISTENCE_H
#define GRINDER_SETTINGS_PERSISTENCE_H

static inline bool grinderSaveMaxRateGps(float value) {
  Preferences preferences;
  if (!preferences.begin("grinder", false)) return false;
  const bool saved = preferences.putFloat("max_rate", value) == sizeof(value);
  preferences.end();
  if (saved) grinderSettings.maxRateGps = value;
  return saved;
}

static inline void grinderMarkSettingsDirty() {
  grinderRuntime.settingsDirty = true;
}

static inline void grinderFlushSettingsIfDirty() {
  if (grinderRuntime.settingsDirty) {
    grinderSaveSettings();
  }
}

#endif
