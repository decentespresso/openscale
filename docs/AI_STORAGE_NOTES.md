# AI Storage Notes

Read this when changing persistent settings, defaults, migrations, NVS namespaces, LittleFS update state, or browser storage. Skip it for changes that only use runtime globals.

## Source Of Truth

`include/storage.h` is the firmware settings source of truth and `tools/test_storage_migration_contract.py` is its contract check.

Do not reconstruct the active settings layout from the old address declarations in `include/parameter.h`. Those declarations are replaced by named keys in the `hds` NVS namespace.

## Storage Ownership

| Store | Owner | Purpose |
| --- | --- | --- |
| NVS `hds` | `include/storage.h` | Scale settings and their schema version. |
| NVS `wifi` | `src/wifi_settings.cpp` | WiFi SSID and password, plus the `mdns_name` device name (default `hds`). |
| NVS `ota_fs` | `include/pull_ota.h` | Pending staged LittleFS metadata. |
| NVS `ota_verify` | `include/ota_rollback.h` | OTA boot-verification attempt count. |
| NVS `ota_recovery` | `include/filesystem_recovery.h` | Persisted filesystem-free recovery state. |
| NVS `ota_custom` | `include/custom_build_ota.h` | Random device ID and device authentication secret. |
| LittleFS | `include/webserver.h`, OTA code | On-device web application files. |
| Browser `localStorage` | Files under `plugins/default-web-apps/assets/` | Per-browser application data; unrelated to device NVS. |

Keep these namespaces independent. A settings reset or migration must not clear WiFi credentials or OTA recovery state unless that behavior is explicitly requested.

The device name lives in `wifi`, not `hds`, so renaming a scale never touches the settings schema or its migration. Reset WiFi posts `{"ssid":""}` and clears credentials only. Name values are normalized and validated by `include/mdns_name.h`; invalid stored names fall back to the default at boot.

New WiFi credentials use the `credentials` blob: version byte `1`, a 33-byte terminated SSID buffer, and a 65-byte terminated password buffer. `WiFiParams` reads the old `ssid` and `pass` keys only when the blob is absent. It does not trim existing stored values. A network-change candidate stays in RAM until the worker observes a fresh DHCP address and three seconds of stability. Before modifying legacy keys, the worker ensures that the previous active credentials have a verified blob. It writes and reads back the legacy pair before committing the new blob and updating its active credentials. An interrupted write therefore leaves a complete previous or new blob; startup repairs the legacy pair from that blob. A failed save attempts to restore both stores and reports failure, including a separate diagnostic if restoration fails. Reset verifies removal of both legacy keys before committing an empty blob. It never clears the namespace or touches calibration, pairing, or device-name keys.

Only a confirmed NVS key miss permits fallback to legacy credentials or empty fields. If the record is unreadable or invalid, retry on the next initialization and block saves, resets and legacy downgrade preparation until the stored state can be read. An empty SSID in memory is not proof of an empty store.

Signed OTA calls `prepareLegacyDowngrade()` when the target or known rollback firmware predates `3.1.15`. The storage owner verifies or repairs the legacy pair and removes the blob only after verification. A storage failure cancels installation before pending LittleFS state or firmware writes. The surviving legacy pair supports rollback to the running firmware, and allows a later upgrade to read credentials changed by `v3.1.14`. The two legacy strings are not atomic; this guarantee relies on the verified OTA gate. A raw USB or firmware-upload downgrade bypasses it: after changing credentials on older firmware, a remaining blob can still override those changes on re-upgrade. Validate those unmanaged paths separately; do not claim arbitrary downgrade round-trip compatibility.

Current setup pages submit byte-exact SSIDs and passwords with `preserve_edges:true`, including meaningful edge spaces during manual AP provisioning. When manually entered values have leading or trailing whitespace, a confirmation offers Keep spaces, Remove spaces, or Cancel without displaying credentials. Removal is explicit and revalidated before sending; scanned SSIDs are never trimmed. Direct API requests that omit this optional boolean retain Unicode edge trimming. Selecting a scan result still requires the submitted SSID to exactly match the latest completed scan, independently of edge preservation. UTF-8, control-character, and byte-length validation still applies. The older-firmware dashboard fallback retains manual trimming. A failed scan clears the browser's old choices. Recovery AP retries the saved network after ten minutes, with a 20-second deadline before reopening the AP if that retry fails.

## HDS Schema Version 1

`include/storage.h` defines the exact names, types, and defaults. The current schema is:

| Key | Type | Default |
| --- | --- | --- |
| `cal1` | float | `CALIBRATION_VALUE_DEFAULT` |
| `container` | float | `0.0` |
| `mode` | int | `0` |
| `pourover` | float | `16.0` |
| `espresso` | float | `18.0` |
| `beep` | int | `1` |
| `welcome` | string | `WELCOME1` |
| `bat_cal` | float | `1.66` on V7.2, otherwise `1.06` |
| `heartbeat` | bool | `true` |
| `screen_flip` | bool | `false` |
| `time_on_top` | bool | `false` |
| `app_text` | bool | `false` |
| `btn_conn` | bool | `false` |
| `wifi_boot` | bool | `false` |
| `auto_sleep` | bool | `true` |
| `quick_boot` | bool | `false` |
| `drift_max` | float | `0.05` |
| `tap_tare` | bool | `false` |
| `tap_timer` | bool | `false` |
| `wow_interval` | int | `0` (off); indices 1-3 select 2-4 second sleep intervals. |
| `bat_protect` | bool | `false` |
| `bat_cap_set` | bool | `false`; legacy capacity-adoption hint. |
| `bat_capacity` | int | `0`; gauge capacity migration pending. |
| `bat_reseal` | bool | `false`; persistent gauge resealing obligation, cleared only after verified cleanup. |

`schema` is a `uint16_t`, currently `1`. Do not rename a key or change its stored type in place. Add an explicit migration, preserve old data until the new schema is complete, then increment the schema version.

Read stored floats as exactly four bytes. Arduino Preferences can copy a short
blob into part of a default float. An unreadable `cal1` uses the temporary
default and reports `storage_failed`; boot never writes that fallback over an
existing calibration. A missing key still receives the normal default.
Malformed boolean bytes use each setting's default. An invalid Wake-on-Weight
index starts at Off before menu arithmetic.

USB `cv`, `vf` and `cp` require a complete finite numeric argument. The scale
accepts either load-cell polarity. Legacy analog battery calibration also
requires a positive ADC measurement and a factor in the board's boot range.
Apply these settings only after successful storage readback. On a failed save,
check or restore the previous bytes; `storage_uncertain` means the previous
value could not be confirmed. This is not a guarantee against power loss
between a write and its verification.

`bat_capacity` persists the selected 300-2000 mAh value. Gauge initialization resolves
the zero sentinel from a retained custom capacity or the 700 mAh fallback; see
`docs/AI_FIRMWARE_NOTES.md` for POR, capacity migration, and charger safety.

`bat_reseal` is optional and is not eagerly created during defaults or migration.
An absent key means false, so adding it cannot block an otherwise valid upgrade
when NVS is full. Its native NVS reader distinguishes a missing key from a failed
read: malformed values, type mismatches, and namespace/read errors remain unknown
and cannot authorize unsealing or Legacy hardware. Before unsealing, writing and
reading back true must still succeed; a full NVS store therefore disables that
operation rather than preventing weighing.

Energy-menu settings use `energy_schema` and `ENERGY_FEATURE_KEYS` in `include/storage.h`, independently of the base settings schema. Missing or invalid booleans receive validated defaults.

App Text stores only its local opt-in. Its text, cancellation, and BLE session
remain in protected RAM. Missing or invalid `app_text` receives the Off default;
the menu saves before applying a runtime change.

`include/integration_settings.h` owns `hds/integration` (UChar): None `0`,
Pressensor `1`, Grinder `2`, or SofronioDRS `3`. When absent, it migrates the legacy `enabled`
booleans in the separate `pressensor` and `grinder` namespaces. Exactly one enabled
and available legacy integration survives migration. An unavailable integration
is inactive in the running build, but its stored selection or sole legacy flag
is preserved for a build that supports it. An explicit menu choice replaces it.
The authoritative selection supplies runtime enable flags. Integration
changes save/read back the choice before stopping the previous integration and
starting the selected one in the menu. The menu controls reflect the running
selection; sensor and plug discovery need no restart. A pending or unconfirmed
grinder stop blocks a mode change. Other restart requests retain the final
grinder shutdown guard.
Sensor, plug, and tuning keys remain in their existing namespaces. DRS keeps
its doses, target, brew mode and transport preference in `hds-drs` via
`include/hds_drs_storage.h`, independent of the active integration.
Legacy migration restores the pre-grinder WiFi boot preference. The BLE grinder
does not change WiFi settings and keeps the saved factory plug MAC across upgrades.
Run `python tools/test_app_text.py` for migration, failed-save, and restart guards.

## Legacy EEPROM Migration

Migration is one-way for new firmware but deliberately non-destructive for rollback:

1. Open the `hds` namespace read/write.
2. If the stored schema is current, ensure missing keys receive defaults and do not open EEPROM.
3. If the schema is missing and not all keys exist, read the legacy `eeprom/eeprom` blob through read-only NVS. A clean device with no blob uses defaults.
4. Write only missing NVS keys. Confirm absence with native NVS before writing: an error from Preferences can also look like a missing key. A retry must not overwrite keys already migrated by an earlier partial attempt.
5. Confirm every required key exists before writing the schema marker.

The retained EEPROM blob lets pre-NVS firmware recover its old settings after a rollback. Do not call `EEPROM.begin(512)`: the Arduino implementation can resize the rollback copy. Only complete fields within the first 512 bytes are decoded. The read buffer is bounded by the 0x5000-byte NVS partition in `partitions/default_8MB.csv`.

The legacy layout depends on `float == 4`, `int == 4`, and `bool == 1`, enforced by `static_assert`. The welcome slot is 128 bytes and begins with `HDSW`. Calibration, mode, buzzer, boolean, finite-number, and board-specific battery values are validated before migration; erased or invalid values fall back to defaults.

If NVS initialization, migration, or the final schema write fails, `storageInit()` fails and ordinary startup stops rather than using partially trusted settings. A selected boot rollback continues only far enough to attempt safe gauge cleanup; see `docs/AI_OTA_NOTES.md`.

## Browser Storage

Browser `localStorage` is scoped to the browser origin, not to an individual app directory. The dosing preset manager uses `decentScaleDosingPresets` and `lastUsedDosingPreset`; Quality Control Assistant uses `decentScaleQCPresets` and `lastUsedQCPreset`. Each preset store contains `{version: 1, presets: {...}}`. The apps ignore unsupported versions and refuse to overwrite them.

The old shared keys, `decentScalePresets` and `lastUsedPreset`, contain incompatible preset shapes. Each app reads compatible legacy presets and selections only while its own preset store is absent. Its first save copies those presets and any compatible last-used selection without changing the shared data. An existing app-specific store ends both legacy fallbacks, even when its last-used selection is missing.

New browser-persisted data should use an app-specific key and a versioned object when its shape can evolve. Verify keys in implementation code: a README claim alone is not a storage contract.

## Checks

Run the smallest relevant checks:

```sh
python tools/test_storage_migration_contract.py
python tools/test_storage_migration_runtime.py
python tools/test_storage_reseal_runtime.py
python tools/test_calibration_persistence.py
python tools/test_calibration_capture_runtime.py
python tools/test_wifi_setup_runtime.py
python tools/test_wifi_setup_contract.py
python tools/test_pull_ota_contract.py
python tools/test_preset_isolation.py
pio run -e esp32s3
```

For a release-bound migration, also exercise a device upgrade with populated EEPROM, an interrupted migration retry, a clean-device boot, and rollback to pre-NVS firmware.
