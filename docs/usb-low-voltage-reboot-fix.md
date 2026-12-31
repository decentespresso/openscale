# USB/CHRG wake low-voltage recovery (HDS 2.0)

| Wake / hardware | Behavior |
| --- | --- |
| USB_DET or CHRG wake, external power confirmed, BQ27427, valid >3300 mV | Continue normal boot |
| Same with <=3300 mV or invalid reading | Keep OLED in reset and ADCs off; enter recovery sleep |
| USB/charger wake on unknown hardware without detected fuel gauge | Original legacy startup; no new charger GPIO writes |
| Previously identified gauge does not respond | Fail closed; recovery sleep |
| Ordinary non-USB boot or button-only wake | Original startup |
| Recovery timer, external power still present | Recheck after 60 seconds with peripheral rail off |
| Recovery timer after detach | Return to normal button/USB wake without display startup |

The guard uses the BQ27427 voltage register (0x04), not the UI cache, with
three bounded attempts and the existing I2C timeout. Exactly 3300 mV does
not permit OLED initialization. Unknown shared-image hardware initially
powers the peripheral rail for legacy I2C probe compatibility while keeping
the OLED reset and ADC power-down asserted. A retained gauge identity enables
subsequent probes without the switched rail. A raw EXT1 charging wake takes
precedence for the guard even when a button wake bit is also present. If USB
or CHRG remains asserted, this genuine raw EXT1 wake bypasses the button
debounce path; a transient external wake that has deasserted retains normal
debounce behavior. Ordinary
cold/brownout boots without corresponding wake evidence are not changed.

The special sleep path avoids immediate re-wake from asserted USB_DET/CHRG,
invalidates Wake-on-Weight and retries in 60 seconds when needed. It holds an
authorized charge state only if the existing gauge engine has completed
configuration and established a fresh valid reading with charging permitted.
The headless configuration attempt is limited to 12 seconds plus existing
bounded cleanup, and prohibited during pending OTA/filesystem recovery.
Ordinary deep-sleep charger GPIO behavior is unchanged. Legacy hardware,
Battery Protect, normal USB-connected standby and OTA acceptance are unchanged.

## Verification

Run `python3 tools/test_fuel_gauge_runtime.py`. Its boot guard tests exercise
3299/3300/3301 mV, invalid reads, absent/known gauge cases, both external wake
sources, retry/recovery and rail/charger/wake-pin state. Before merge, validate
low-voltage wake on actual gauge hardware with a suitable protected battery
fixture: verify display remains off at or below the threshold, CHRG/USB wake
and repeated sleep behave safely, battery charging and unplug recovery work,
and normal legacy startup is unaffected. The low-voltage scenario has not yet
been physically validated; this is a draft until that evidence is available.
