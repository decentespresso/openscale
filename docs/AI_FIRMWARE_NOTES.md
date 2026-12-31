# AI Firmware Notes

Read this when changing firmware behavior, transports, sleep, calibration, web serving, or shared state. Skip it for web-app-only or release-only tasks.

## Project Shape

This is Half Decent Scale firmware for ESP32-S3 hardware with a load-cell amplifier, OLED, BLE, WiFi, and LittleFS-hosted web apps. PlatformIO builds an Arduino sketch, but most implementation code lives in `include/*.h`, not in `.cpp` files.

Treat the firmware as a unity-style build. Do not include implementation headers from extra translation units unless you have checked for duplicate definitions.

Core files:

- `src/hds.ino`: `setup()`, `loop()`, buttons, scale output, OLED helpers.
- `src/wifi_setup.cpp`: STA/AP setup, mDNS, reconnect supervision; `src/wifi_settings.cpp` owns saved credentials.
- `include/config.h`: board and feature selection.
- `include/parameter.h`: global state.
- `include/declare.h`: shared object instances.
- `include/decent_protocol.h`: shared Decent protocol helpers.
- `include/ble.h`: BLE GATT server and Decent protocol parser.
- `include/usbcomm.h`: USB protocol and ADS debug packets.
- `include/webserver.h`: AsyncWebServer, LittleFS routes, websocket object.
- `include/websocket.h`: `/snapshot` WebSocket protocol and pending-command deferral.
- `include/power.h`: battery monitoring, shutdown, deep sleep teardown.
- `include/menu.h` and `include/display.h`: OLED UI and menu actions.
- `include/finger_detection.h`: touch-button press classifier.

## HDS 9.0.5 Battery Safety

`src/fuel_gauge.cpp` owns discovery and charger control on the loop task.
`src/fuel_gauge_engine.cpp` cooperatively configures, recovers, and samples the
gauge. Each service call performs at most one I2C transaction, with a 50 ms Wire
timeout. `src/fuel_gauge_config.cpp` retains one-byte writes, bus-free spacing,
checksums, and readback. Millisecond waits advance between service calls.
Normal measurements are read at most once per second; getters and OLED frames
use the cached snapshot. Blocking menu flows service the gauge through `power_off()`.

On the shared `V8_1` image without an accelerometer, the normal non-USB
startup shows the logo before gauge detection. Five address probes, spaced
at least 200 ms apart, run during the
existing 900 ms ADS1232 stabilization period. An acknowledgment schedules
configuration without restarting ADC stabilization. Configuration starts only
after setup's firmware-validity/filesystem-recovery decision, and never on a
boot awaiting an OTA reboot. Weighing proceeds while battery telemetry and
charging remain unavailable. Legacy accessory power and ADS1115 initialization
wait for confirmed legacy identity. Other board profiles retain their startup
order and orientation checks.

An address acknowledgment retains gauge-board identity even if device-type or
configuration validation fails. GPIO6 never falls back to ADC and GPIO14 never
becomes accessory output on that board. Before detection, neither legacy pin
role is assumed, including an aborted button wake.

Invalid/short reads disable charging, mark telemetry unavailable, and do not
advance the battery sample sequence or freshness timestamp. The last valid
value remains cached for existing transports. Valid sampling runs once per second;
failed sampling and configuration recover after ten seconds. No new automatic shutdown policy
is applied to invalid data. Fresh low-voltage samples retain existing shutdown
confirmation. Configuration and OTA pauses also keep charging disabled.

Battery Protect stops charging at 80% and resumes at 75%. USB presence keeps the
ESP32 awake even when charging pauses or completes, so the normal loop continues
sampling and controlling the charger. Automatic shutdown requests are cancelled
before display or hardware teardown while USB is connected. Explicit Off shows
the normal Off screen for one second, then enters charging standby instead of
deep sleep; the charging-display preference still controls whether its screen
is visible. Charger supervision continues during the Off screen. Charging and
Battery Protect remain active. Explicit Off remains available in every grinder
state. Before the Off screen, fuel-gauge cleanup, USB standby, or battery
shutdown, the scale sends grinder OFF and waits at most 250 ms for a matching
relay-OFF reply, then closes the connection even without confirmation. The plug
turns its relay OFF on disconnect. Waking requires a fresh connection and tare
before grinding can re-arm. If USB arrives during battery shutdown and cancels
sleep, normal weighing resumes without leaving grinder progression paused.
Hold either button to return to weighing, or tap with Quick Boot enabled. Wake
presses are consumed rather than interpreted as tare or timer actions. Holding
both buttons for 500 ms from USB standby opens Main, even if one button wakes
the scale before the other is pressed. The second button must join within
one second of the first press, not of wake. Grinder and SofronioDRS shortcuts
apply to weighing, not standby.
Consumed releases reset and prime AceButton's click state before normal input
resumes. Ignored short presses and BLE disconnects leave a blank charging screen
off. BLE disconnect display restoration is queued and checked on the main loop.
USB text tare/set routing identifies charging mode independently of OLED visibility.

With USB absent, deep sleep holds the charger disabled. USB detection is an EXT1
wake source alongside the buttons and charger-status pin, including when Battery
Protect has disabled charging. Wake-on-Weight retains its existing timer and
weight detection; USB attachment interrupts that micro-wake path for a normal
boot. Low-voltage USB/CHRG recovery is a separate timer wake; I2C is not
accessed during deep sleep.

For USB_DET/CHRG EXT1 wakes, including a simultaneously asserted button,
keep the OLED reset and both ADCs powered down until gauge detection. A
confirmed BQ27427 must return a valid voltage strictly greater than 3300 mV
before display startup. At or below 3300 mV or on invalid readings, turn off
the peripheral rail and enter the special deep-sleep path. If firmware and
filesystem verification permit it, allow the existing gauge engine up to
12 seconds to establish a valid, authorized charging state. Hold charge only
if the existing policy allows it; otherwise leave it disabled. Retry after
60 seconds with the rail off; do not arm an already-asserted USB/CHRG wake
level. Cable detach restores normal button/USB wake without enabling OLED.
No gauge detected on unknown hardware retains legacy startup; a missing
response on a retained, previously identified gauge fails closed. Non-USB
boot and genuine button-only wake retain their original behavior. OTA validity
or rollback is not bypassed.

The integer `bat_capacity` NVS key persists the selected 300-2000 mAh capacity,
including USB `bc` changes. Zero means migration is pending: adopt an existing
custom capacity only when the old `bat_cap_set` flag is true and ITPOR is clear;
otherwise select 700 mAh. Gauge POR triggers restoration of capacity, chemistry,
and CC_GAIN before measurements or charging are trusted. The old Boolean key
and storage schema remain compatible. A custom capacity already lost to a gauge
reset before this migration cannot be recovered from the old Boolean alone.
If migration observes POR, persist the 700 mAh fallback before cleanup clears
POR, including a cleanup-only boot followed by a filesystem-update reboot.

The Boolean `bat_reseal` defaults false. Its verified persistent write must
succeed before unsealing a sealed gauge. Only verified resealing with normal
flags clears it. A restart resolves that obligation before ordinary configuration
or charging; missing ACKs with an obligation remain Unknown, never Legacy.
Main-task quiesce finishes an active command/block-write group, skips optional
changes, exits configuration, and restores sealing within eight seconds. OTA
allows ten seconds for the pause handshake and cannot flash without successful
cleanup. Sleep/reset perform bounded cleanup before teardown; failed sleep
cleanup retains the obligation and holds charging disabled on proven Gauge
hardware. USB standby keeps servicing the gauge with rails powered.

Host tests: `python tools/test_fuel_gauge_runtime.py` and
`python tools/test_fuel_gauge_battery.py`. Physical sign-off still requires
battery/charger specifications plus cold boot, gauge reset, sleep/wake, and
charging-threshold tests on both 8.x and 9.0.5 boards. Host/CI tests do not provide
hardware certification.

## Threading Model

The Arduino sketch runs on the main loop task. `websocket.onEvent(...)` runs on the AsyncTCP task, potentially on another core.

Unsafe from AsyncTCP callbacks:

- `u8g2.*`
- power-gating via `digitalWrite(PWR_CTRL, ...)` or `digitalWrite(ACC_PWR_CTRL, ...)`
- `stopWatch.*`
- I2C, SPI, OLED, sensor, or blocking hardware work

Allowed from AsyncTCP callbacks:

- state changes protected by the affected subsystem's existing critical section, queue, or other synchronization
- `Serial.print*`
- `client->printf`
- `websocket.printfAll`, when heap-gated for broadcasts

`volatile` can be appropriate for hardware registers, ISR-visible flags, or an existing API contract, but it does not provide atomicity, memory ordering, or task synchronization.

The WebSocket callback updates visible state and queues hardware work. `loop()` drains pending work at the top via `processWsPendingCmds()`, before the soft-sleep guard, so queued wake and shutdown work can still run.

The pending mask and BLE response counters support atomic idle checks. Their
payloads and compound updates still require the owning critical section.
Sample the clock after acquiring the mailbox lock: a timestamp published
between a clock read and the lock can otherwise look overdue after unsigned
subtraction. The main loop publishes weight, battery, drift and timer readings
together; the WebSocket callback copies them before formatting the response.

The main loop starts pull updates. The worker clears `b_ota` before clearing
`b_pullOtaRunning` on exit. The browser upload watchdog checks the pull flag
first so it cannot mistake a finishing pull update for an idle browser upload.

Use `wsQueuePending(bits)` for single actions. Use `wsReplacePending(set, clear)` for mutually exclusive pairs such as display, low power, and sleep. Timer START/ZERO reset effects survive a newer STOP until the main loop drains the batch; a newer START or ZERO supersedes earlier timer intent. The shared helper applies this composition to BLE and WebSocket commands.

## Auto-Off And Light Sleep

`AutoOffWeightActivityTracker` in `include/auto_off_activity.h` refreshes the auto-off timer from meaningful changes in the displayed weight. Static loads, invalid samples, and small drift must not count as continuous activity. `tools/test_auto_off_weight_activity.py` covers the threshold and timing behavior.

Light Sleep boosts CPU performance briefly after a button wake. `serviceScaleButtonInputs(true)` runs before wake debounce completion and deferred remote work; setup primes button inputs before enabling Light Sleep. Preserve that ordering and validate it with `tools/check_energy_button_regressions.py` using the pinned AceButton library.

## WiFi And BLE

The WiFi initialization task stays alive as the WiFi worker. Only that task runs `wifiSupervise()`; calls from the main loop remain harmless. `wifi_setup_control.cpp` handles bounded requests and status snapshots; `wifi_scan.cpp` handles scans. Shared fields live in `include/parameter.h` behind `wifiSetupMux`. `wifiRadioMutex` serializes the worker with synchronous shutdown and OLED credential reset. Network callbacks record events without taking either blocking mutex. Information pages return to the main loop, and the worker remains independent of menu and OTA activity. Tests from a saved STA network use STA-only mode. Tests from the setup AP use AP+STA to keep the browser's network available, then return to that same AP without recreating it. A failed AP test reports on the AP even when older credentials remain saved. Final activation and direct switches use STA-only mode. The deferred saved-network retry clears test-only state before restoration, so retry success or timeout releases the WiFi reservation.

Set `WiFi.persistent(false)` before `WiFi.config()` starts the station so the driver does not persist test credentials. The worker uses `WiFi.isConnected()` because Arduino-ESP32 3.3.11 can leave `WiFi.status()` at `WL_CONNECTED` on authentication expiry. New GOT_IP events refresh the cached IP and SSID. The effective mDNS hostname is checked even when those fields are unchanged.

The worker allows 20 seconds for startup and pending association or DHCP. After an established link drops, confirmed failures back off for 5, 10, 20, 40, then 60 seconds. Shutdown and setup AP mode disarm retries; an unexpected radio stop does not.

During OTA the worker caps saved-network backoff at 20 seconds to allow a retry within the 45-second admission window. OTA checks the live link under the radio mutex. The worker does not process setup requests, scans, mDNS advertisement, or the heap reboot watchdog during OTA. OTA owns the WiFi operation reservation; official pull, assigned custom installs, pairing/relink, and firmware uploads must not start over an existing network switch. Non-rebooting OTA exits release their reservation.

WiFi and BLE share the 2.4 GHz radio. Keep Arduino-ESP32 default modem sleep. Do not call `WiFi.setSleep(false)`.

Disabling WiFi sleep while BLE is connected can cause packet loss, duplicate pings, and multi-second HTTP stalls.

## ADC Library

The load-cell driver is the external `decentespresso/ADS1232_ADC` dependency pinned by commit in `platformio.ini`. Keep it pinned.

Stay in polling mode. Do not call `scale.beginTask()`. The library task can run on the same core as AsyncTCP and starve `/snapshot`; this firmware calls `scale.update()` synchronously from `loop()` and calibration paths.

`setSamplesInUse()` clears the ring buffer and resets valid samples. After a sensitivity or sample-window change, `getData()` can briefly return `0.0` and then ramp. A physical load step also restarts the smoothing ramp. One-shot measurements after either event must wait until readings plateau for consecutive reads.

Tare averages the current buffer, often one sample in fast mode, so it is noisier than a fixed full-window tare.

Drift compensation uses its own raw-weight reference at 100 ms intervals, never the held display value. Load transitions restart a three-interval settling window; tare, ADC discontinuities, and Drift Comp changes clear the filter history. A change of at least 0.1 g arms one settled correction below the normal output hold. Once settled, smaller changes accumulate against that hold instead of continually releasing it for noise plateaus.

Zero-display recovery checks drift-corrected weight before tracking. It resets stuck tracking/output filters without discarding valid drift compensation or displaying uncorrected raw weight. The existing +/-2 g compensation budget applies at zero as under load; the previous raw-weight watchdog's incidental 0.5 g limit is not a thermal-drift discriminator. Weight-only compensation cannot distinguish sufficiently slow real loading from thermal drift. Use Drift Comp Off when that slow-load sensitivity is required, and validate hot cups and slow pours on hardware.

`tareScaleWhenAdcReady()` uses a full, fresh window immediately. Otherwise it
requests one bounded refill. Validate every conversion: the pinned driver's
`refreshDataSet()` counts saturated samples and only reports the last range flag.
Check DOUT immediately after a raw zero, not later when the next conversion may
already be ready. A stuck-low line is not a valid zero.

Boot tare starts with an empty four-sample window. Only commit after validating
the fourth sample; the driver's automatic fresh tare commits before that check.
Runtime tare consumes the driver's one-shot status immediately and retains it
for `completeScaleTare()` in the weighing loop. After an ADC reset, wait for a
normal reading before broadcasting weight. See `tools/test_adc_sampling_runtime.py`
and `tools/test_tare_freshness_runtime.py`.

The shared USB/BLE ADS debug packet keeps its 41-byte framing and checksum. Byte 24 is the raw reset reason captured at boot. Bytes 25-37 are zero-filled because the current library does not precompute stats. Byte 38 bit 0 describes the last raw conversion even after discarding its sample window, which clears the driver's range flag but retains the raw value. A timeout sets bit 1 independently.

Reject invalid samples immediately. Only the OLED can hold the last good weight, until 300 ms after the sample. Tare, failed recovery and startup without a good weight do not use that hold. Repeated bad samples never extend it. Show `ADC RANGE` for a recent signed 24-bit limit and `ADC RECOVER` or `ADC ERROR` for missing conversions. The first accepted sample clears the warning without a button press. This does not rearm the grinder or bypass the fresh startup tare.

## Scale-Top Taps

`include/tap_detector.h` processes the existing `f_current_raw_value` after
`pureScale()` in the weighing loop. It does not alter ADS polling or filtering.
The states are Settling, Ready, Rising (including unloading), Valley, and Locked.
Five stable samples at 100 ms intervals arm the first rise. Subsequent rises use
their local valley, not the original baseline; rejected rebounds also start a
new valley so an old undershoot cannot inflate a later peak's prominence.

Thresholds are grouped in `TapDetector`: rises exceed 2 g per observed change.
The first prominence exceeds 10 g; repeats rise more than 6 g from their local
valley and their height above the original baseline exceeds 35% of the strongest
accepted height. Keeping those tests separate admits overlapping taps without
letting a negative undershoot inflate a small ringing peak. A peak unloading by
at least 6 g and 45% of its local prominence arms the next valley. Action completion separately requires
70% unloading of the final peak relative to the original baseline (with a 2 g
floor). This rejects half-released holds without requiring deep unloading
between taps. The relative height floor does not shrink after weaker accepted peaks.

Rise onsets must be at least 50 ms apart. Preserve the original 400 ms wait for
another rise and 600 ms maximum contact duration, including slower gestures.
The wait starts at the confirmed drop and restarts once at final unloading,
not on every cached sample or subsequent fluctuation. A double is emitted on
the first tick beyond that wait, unless another rise is being evaluated. A
held candidate cancels the sequence rather than falling back to tare. Triple
is emitted as soon as the third peak satisfies the final unloading condition;
until then no fourth peak can replace it.
There is no additional 100 ms action delay: unloading is already confirmed and
the double decision already reserves the full third-tap window. Local tare/timer
actions and their enable settings are unchanged, including the existing tare delay.

COM5 hardware capture on 2026-09-09 measured about 10 SPS. A natural double had
401 ms between observed rises; a triple had about 60% initial unloading and
7.6 g second prominence. The earlier 300 ms onset window, 200 ms duration,
70% intermediate unloading, and 10 g repeat floor rejected those signals.
Captured double/triple/held traces and original slower sequences are native
regression tests. Observation timestamps can lag ADC acquisition by one debug
poll interval, so hardware confirmation is still required after changing thresholds.

A later fast series exposed a 48% initial fall and a 7.4 g local repeat rise
while still above baseline; another light first peak fell only 7.2 g. The
6 g / 45% drop and separate local-rise / baseline-height tests cover these
captured traces. A captured 0.64 g second rise remains rejected deliberately:
counting that as a tap would undermine noise and held-finger rejection.

Weight-tap recognition is gated during physical Circle/Square presses, their
weight-sampling recovery, the double-click window, BLE shutdown confirmation,
and a queued power-off. Button gestures keep priority over scale-top taps.
`tools/test_tap_button_priority.py` exercises this gate with both tap actions enabled.

Cached readings create no extra edges. Recognition still requires distinct ADC
peaks and valleys: 10 SPS cannot reliably resolve 50 ms taps, and smoothing can
hide fast taps. Do not change sampling to compensate without a separate hardware
review. Deep pressure modulation or large object bounces indistinguishable from
tap traces remain a hardware-validation risk. Serial `tapd on` enables one
`[TAPRAW] timestamp weight` line per fresh ADC reading in the weighing loop;
`tapd off` disables it. It defaults off, is not persisted, and does not change
sampling or filtering. Prefer this stream over repeated USB debug snapshots,
which can miss intermediate samples. Replay timestamped weight traces in
`test/test_tap_detector/test_main.cpp`.

## Async Web Server

- Register handlers before `server.begin()`.
- `server.end()` does not clear handlers; guard repeat init.
- Do not call `addHandler(&websocket)` twice.
- `LittleFS.begin()` is idempotent.
- Multiple WebSocket clients are supported.
- Shared WebSocket session state resets only when the last client disconnects.
- Broadcast with `websocket.printfAll(...)` or `websocket.textAll(...)`, not a manual `getClients()` loop.
- Gate every broadcast-to-all helper with `wsBroadcastHeapOk()`.

The weight broadcast hot path in `sendWebsocketWeightAll()` must format the complete payload into a bounded stack buffer and call `textAll()`. Do not reintroduce per-frame `printfAll()` formatting allocations; keep the heap gate before the broadcast.

Broadcasts allocate a shared payload and per-client queue entries. `printfAll` also allocates a transient formatting buffer. Arduino-ESP32 builds without exceptions, so `std::bad_alloc` aborts and reboots the device. Connection churn and half-open clients can exhaust heap. Low-heap behavior should skip broadcasts, not allocate.

### WebSocket Heap Deep Reference

Verify the named source constants before changing these values:

- `WS_BROADCAST_HEAP_FLOOR = 32000` in `include/websocket.h`.
- `HEAP_CRITICAL = 15000` in `src/wifi_setup.cpp`.
- `WS_MAX_QUEUED_MESSAGES=8` in `platformio.ini`.
- WebSocket client ACK timeout is 30000 ms in `setupWebsocketEvents()`.

Relevant serial patterns:

- `[ws] low heap ... -> skip broadcast`
- `[ws] low heap ... -> skip client reply`
- `[heap] CRITICAL low free=...`
- `[health] uptime=... heap=...`

Connection churn and half-open clients consume heap through queued per-client messages. The broadcast floor prevents new allocations before the critical heap watchdog must reboot the device.

Only act on complete unfragmented text frames:

```c
if (info->final && info->index == 0 && info->len == len && info->opcode == WS_TEXT) {
  String msg((const char *)data, len);
}
```

## Troubleshooting

| Symptom | First place to look |
| --- | --- |
| Device is pingable but HTTP times out mid-body | AsyncTCP starvation from main-loop work or hardware work moved into the callback. |
| `ping` shows duplicates or BLE has packet loss | Look for `WiFi.setSleep(false)`. |
| Device is unreachable after flash but USB enumerates | Check the serial disconnect reason, reconnect attempts, and GOT_IP address before resetting. |
| LittleFS is unavailable | The embedded HTTP setup page remains available; use the scale's WiFi OTA or Custom Build menu to install signed firmware and filesystem together. Firmware-only flashing does not update LittleFS. |
| Flashing becomes much slower than usual | Firmware may be interfering with bootloader handshake. Treat as a serious firmware bug. |
| Panic or abort under multi-client WiFi load | Check the WebSocket heap constants and serial patterns above for connection churn, skipped broadcasts, and critical heap. |

## Focused Checks

Run only the checks matching the change:

```sh
python tools/test_calibration_validation.py
python tools/test_scale_drift_compensation.py
python tools/test_soft_sleep_ads_wake.py
python tools/test_tap_action_contract.py
pio test -e native -f test_tap_detector
pio run -e esp32s3
```

`tools/ws_feature_test.py` and `tools/ws_command_test.py` require a WiFi-enabled scale.

## Keeping Notes Fresh

Add lessons that would have saved debugging time: new footguns, thread-safety constraints, workflow changes, non-obvious symptoms, and cross-file dependencies. Prune stale claims. Prefer fewer, sharper notes over long background.
