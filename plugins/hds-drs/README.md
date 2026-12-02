# SofronioDRS

SofronioDRS adds pour-over and espresso extraction screens to OpenScale and
a WiFi dashboard at `/apps/hds-drs/`. You can use extraction on the scale with
WiFi off.

## Enable DRS

DRS starts off on a fresh install. In Settings, open **SofronioDRS** and
select the **DRS** row to turn it on. Select the same row again to turn it off.

Settings save one active integration across restarts; choosing one turns the
others off.
If the grinder has not confirmed a safe stop, Settings block the change and
show **Confirm Stop**. Confirm the grinder has stopped before retrying.

## Controls

- **Square, short:** Enter extraction from weighing. DRS uses the displayed
  dose if it is at least 3 g, or the configured dose for the current mode.
  In extraction, short press cycles through start, stop, and reset.
- **Square, long:** Leave extraction or cancel container capture.
- **Circle, short:** Tare. In extraction, this stops a running timer or
  resets a stopped one before taring.
- **Circle, long:** Switch between pour-over and espresso. App Text takes
  display priority while a prompt is visible; long press dismisses it.

For pour-over, tare before pouring. The timer starts on a weight gain above
1 g after the three-second delay and stops when you remove the cup (a drop of
at least 50 g from a stable reading). For espresso, enter extraction with an
empty scale. Placing a stable cup over 30 g starts the timer once the cup tare
completes by default. The DRS **Start** setting can instead start the timer at
the first detected drop. Both show the delay from cup tare to first drop.
Auto-stop requires a first drop and settled weight at least seven
seconds after that drop. The OLED shows weight, timer, first-drop time (in
espresso), flow, dose, and brew ratio. Flow is estimated over a short window
of fresh weight samples. If drift compensation masks a slow pour, adjust it
in the Scale menu.

The OLED holds the last result after a completed brew, even after the cup
is lifted. It shows the final net weight, time, ratio, and average and peak
flow. Reset, start another brew, or leave extraction to clear the result.
It is not saved across restarts.

For another automatic espresso shot, remove the cup and use **Reset**, in
either order. Reset clears the result but does not tare the cup if it is
still in place. Once the empty platform settles and zeros, place the next
empty cup and let DRS auto-tare it.

Open `/apps/hds-drs/` before brewing to record net weight and flow in the
browser. The settings cog contains the theme toggle, shot history, and
import and export commands. Until a theme choice is saved, DRS follows your
device. DRS works without the default web apps and shares their theme
preference when they are served at the same address.

Both plots start at the same zero as the OLED timer. With **1st drop**
selected, the plots stay empty while waiting and mark the first drop at zero.
With **Cup tare** selected, the plots start at tare and mark the drop later.
On phones, the live weight and timer stay visible while scrolling the plots.
Completed traces with samples are saved automatically in this browser.
Shot history highlights the trace on screen. Select a saved trace to view
it, use the pencil to name or rename it, or select **Live trace** to return
to the current shot. History keeps the newest 100 entries and removes the
oldest when it saves or imports another one. It is specific to the browser
and scale address; clearing site data removes it.

CSV and JSON downloads use `timer_elapsed_ms` for samples and keep the event
offsets, dose, and final result. **Import** recognizes SofronioDRS JSON and
CSV exports by their contents. JSON also preserves saved names and target
details. Importing a trace that is already saved opens the local copy
without changing its name or position in the list. Late arrivals and
dropped connections during a shot can leave a partial recording with gaps.
Closing the page during a shot can lose unsaved samples. No curve is
stored on the scale.

Use **Target: On/Off** in the DRS settings to enable or disable warnings.
Use the **Ratio + / -** rows to adjust from 1:1.0 to 1:4.0, even while the
target is off. The scale remembers the ratio. New setups start off at 1:2.0.
Changes apply to the next shot. For an 18 g dose and a 1:2.0 target, the OLED
warns at 34 g and marks the target reached at 36 g. This is only a visual
cue; it does not stop the timer or the machine.
The dashboard shows progress toward the target and colors the bar and weight
blue below the range, green within 2 g below or at the target, and red above
it. The completed result keeps its own color and target even after the cup
is lifted.
Espresso shots with no target stay neutral and show `No target set`.

Use **Set Container** to capture the empty container. Tare the clear scale,
place the container, and wait for a stable reading of at least 1 g. Toggle
**Cont** to subtract the container during weighing when gross weight is
between container weight minus 5 g and plus 25 g. The mode label shows `*`
while subtraction applies. Extraction weight uses tare instead.

## WebSocket additions

The dashboard sends `drs toggle`, `drs pour`, `drs espresso`, `drs tare`, and
`drs timer start|stop|zero` to `/snapshot`. Its controls require an active DRS
connection; the timer controls also require extraction. Dashboard mode
changes apply for the current boot without writing settings.

Status frames add `drs_enabled`, `drs_mode`, `drs_extraction`, `drs_weight`,
`drs_flow`, `drs_ratio`, and `drs_dose`. Weight frames add `drs` with
`enabled`, `extract`, `mode`, `weight`, `flow`, `ratio`, `dose`, `timer`, and
`trun`. DRS presentation weight lives in `drs_weight` or `drs.weight`; the
top-level `grams` and `ms` retain their stock meaning. The mode is `0` for
pour-over and `1` for espresso; timer values are in seconds.

Weight frames also add `drs.shot_id`, `drs.phase`, and `drs.sample_ms`, the
device timestamp of the accepted weight and flow sample, or `null`. Status
replies include `drs_shot` with the shot ID, phase, mode, dose, shot origin,
timer start and first-drop offsets in milliseconds, and the held result.
For a shot with an espresso target, `target_g` and `target_min_g` give the
goal and the lower edge of the target range; otherwise both are `null`.
The origin is cup tare for automatic espresso, otherwise the manual or
pour-over timer start. Missing events and results use `null`. Phase is
`0` idle, `1` waiting for the first drop, `2` brewing, or `3` finished.
The firmware does not change the WebSocket rate to record a trace.

## Compatibility

- Requires `webserver`, `websocket`, and `littlefs`.
- Supports `main`, `v3.1.18`, and `v3.1.17`. On these refs, it can share a build with
  `pressensor`, `grind-by-weight`, `energy-menu`, and `default-web-apps`.
- Uses existing WiFi setup and standard Decent BLE and USB interfaces.
  DRS-specific BLE commands are not implemented.
- Stores container settings, dose defaults, and locally selected brew mode
  in the `hds-drs` NVS namespace. Missing settings use pour-over mode, doses
  of 16 g and 18 g, and no container subtraction. DRS adds no required keys
  to the base settings store.
- Earlier PR builds' shared `hds` entries are left untouched, not imported.
  Configure DRS once after updating from those builds.

## Validation status

On the main firmware base, PlatformIO reports 23,212 additional bytes of
program flash and 624 additional bytes of static RAM for the DRS build.
The dashboard uses 83,289 bytes of staged LittleFS assets, including both
the originals and their gzip copies.

Run `node plugins/hds-drs/test_web.cjs` for dashboard status and control checks
with mocked WebSocket frames. The firmware patch includes host checks for
extraction, storage, integration handoff, and OLED priority, plus the plugin
contract used by the custom-build pipeline. This revision has not undergone
live hardware validation.

## License

GPLv3. Extraction behavior is derived from SofronioDRS; see the repository
license and the DRS project for original provenance.
