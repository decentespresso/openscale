# AI Display Notes

Read this when changing the OLED controller, U8g2 rendering, setup menus, weighing-screen layout, icons, display rotation, or a user-configurable display option. Skip it for changes limited to scale filtering, transport payloads, or web-app UI.

## Source Of Truth

| Concern | Primary source |
| --- | --- |
| Board profile, OLED controller, bus, pins, margins | `include/config.h` |
| U8g2 object, font aliases, alignment macros, XBM icons | `include/display.h` |
| Setup-menu model, actions, navigation, calibration UI | `include/menu.h` |
| Main weighing frame and normal button dispatch | `src/hds.ino` |
| Runtime UI state and refresh interval | `include/parameter.h` |
| Normal-mode tare/timer press classification | `include/finger_detection.h` |
| Persistent UI settings | `include/storage.h`, `docs/AI_STORAGE_NOTES.md` |

The firmware is a unity-style build. `include/display.h` and `include/menu.h` contain definitions, not only declarations. Do not include them from a new translation unit without checking for duplicate definitions.

## Current Hardware Profile

The default `V8_1` configuration selects hardware SPI and an SH1106-family 128x64 constructor. The code also contains SSD1306, SSD1312, SH1106, and SH1116 paths.

A request that calls the panel “SSD1306” may be referring generically to the OLED. Do not change the constructor, bus, or pins for a layout-only request. Confirm the target PCB and controller before changing display hardware macros.

Software SPI selects the SH1106 constructor for SH1106/SH1116 and the SSD1306 constructor otherwise. Each board profile must instantiate exactly one global `u8g2` object.

## Rendering Ownership

The constructors use a 1,024-byte U8g2 full buffer. A complete frame still owns this pattern:

```cpp
u8g2.firstPage();
do {
  // Draw the complete frame.
} while (u8g2.nextPage());
```

The page body runs once with the full buffer. Keep it deterministic so a paged
constructor can still be used for comparison or on a memory-constrained board.

Do not perform these operations inside a page body:

- update application state
- write NVS
- start or stop timers
- delay or wait for input
- perform network, filesystem, ADC, or power work
- allocate large transient objects

Calculate a state snapshot before `firstPage()`, then render it inside the loop.

Do not nest page loops. A helper called from `updateOled()` draws into the existing frame and must not call `firstPage()` or `nextPage()`.

All `u8g2.*`, SPI, I2C, and display-power operations remain on the main loop task. AsyncTCP and WebSocket callbacks may update protected state or queue work, but must not render.

Use `oledTransport.asleep` on the main task to skip rendering. It follows power
commands accepted by the U8x8 driver, not the requested `b_u8g2Sleep` status.
Wake makes the next weighing or charging frame due, restarts App Text scrolling
and marks the current menu dirty. Never skip control work (including calibration
or discovery) just because the display is asleep.

All builds compare rendered pixels in `include/oled_transport.h`. For each
128-byte row, U8x8 sends the span from the first changed tile to the last,
using the original driver for addressing. No GUI-field signature is needed.
Initialization, power or flip commands and unsupported writes invalidate the
shadow. The first frame at least one second after the last repair sends all
rows again, even if the image is unchanged.

## Main Weighing Frame

Normal display flow:

```text
loop()
  -> pureScale()
  -> updateOled()
       -> prepareWeighingFrame() once per rendered frame
       -> drawWeight(weighingFrame) on each page
       -> drawTime(weighingFrame)
       -> drawBattery()
       -> drawButton()
       -> drawBle()
       -> drawHeartBeat()
       -> drawTare()
       -> drawShutdownFail()
       -> drawAbout()
       -> drawDebug()
```

`i_oled_print_interval` is 100 ms for normal weighing, short App Text, and scroll
holds. Long App Text scrolls at 52 pixels per second, requesting each pixel's
redraw at 19-20 ms intervals. Keep those deadlines in the Energy Menu main-loop
wait calculation; do not increase the normal display cadence globally.

The visible weight source is `f_displayedValue`, after the scale-processing pipeline. A visual-only request must not replace it with raw ADC data or alter drift, tracking, stable-output, or tare logic.

`updateOled()` draws weight and time first, then icons and overlays. Later functions can overwrite or invert earlier pixels. Place passive icons early and full-screen messages late.

App Text replaces the timer and button icons only on the available weighing
screen. `updateOled()` snapshots its protected state before the page loop and
uses `drawWeight(weighingFrame, LCDHeight - 30)` plus a clipped scrolling line. Keep rendering and scroll
updates on the main loop; retain `appTextScreenAvailable()` exclusions for menus,
charging, OTA, recovery, and active integrations. See `docs/AI_PROTOCOL_NOTES.md`
for session and local-opt-in rules.

Other states own separate screens:

- setup menu
- calibration
- charging
- OTA
- ADC recovery
- debug and about overlays

Put state-specific rendering in the state that owns it rather than adding every screen to `drawWeight()`.

## Text And Layout Rules

`drawStr()` and `drawUTF8()` use a baseline `y`, not a top coordinate.

Set the font before measuring text. `AC()` and `AR()` call `getUTF8Width()` with the current font.

```cpp
u8g2.setFont(FONT_S);
int x = AC(label);
u8g2.drawStr(x, y, label);
```

Use `drawStr()` for ASCII and `drawUTF8()` only when both the text and selected font support the needed glyphs.

Prefer `LCDWidth` and `LCDHeight` over new hard-coded display dimensions. Existing fixed coordinates may remain when they deliberately target the 128x64 layout.

Use fixed-size `char` buffers and `snprintf()` in the hot path. Do not reintroduce temporary `String` objects for timer or weight formatting.

Every font referenced by the firmware is linked into the image. Build after changing font aliases and check firmware size.

## Weight And Timer Layout

`prepareWeighingFrame()` in `include/weighing_frame.h` runs before the first page. It:

1. detects positive overweight using `OVER_WEIGHT`
2. rounds to tenths
3. preserves the sign for values between `-1.0` and `0.0`
4. measures the integer, decimal point, decimal digit, and unit
5. centers the complete visual group
6. chooses a baseline based on timer visibility and `b_timeOnTop`

`drawTime()` skips the empty timer prepared when elapsed seconds are zero.

The existing persistent `Time On Top` menu option controls whether time or weight occupies the upper position. Reuse that state rather than adding a duplicate timer-position option.

When changing weight format or fonts, test at least:

```text
-1000.0, -999.9, -0.1, 0.0, 0.1, 9.9, 10.0,
99.9, 100.0, 999.9, 1000.0, OVER_WEIGHT
```

Also test timer stopped, timer running, and both `b_timeOnTop` values.

Showing two decimal places is not only a format-string change because the existing renderer manually separates one decimal digit. Rework the complete measurement and centering path, and do not imply measurement accuracy the sensor pipeline does not provide.

If hiding or changing the `g` suffix, update the width calculation as well as the draw call.

## Icons And Overlays

XBM data belongs in `include/display.h`. Add a small `draw...()` helper in `src/hds.ino` and call it from `updateOled()` in the required layer order.

Occupied regions include:

- top corners: pressed-button icons
- bottom left: BLE and WiFi
- bottom right: battery
- bottom center: tare marker
- center and upper/lower areas: weight and timer

Check every persistent icon against both rotations and all connection states.

`drawBatteryIcon(now)` selects the charging bolt from `BATTERY_CHARGING`, not
USB presence. The weighing and charging screens share its battery buckets,
first-reading guard and low-battery blink. `chargingOLED()` refreshes at 500 ms.
Keep the legacy `b_is_charging` USB-control assignment in `updateOledChargingState()`
separate from this display decision. Update it before rendering, even if the frame
is skipped. Resolve About dismissal and shutdown-warning expiry before choosing
overlays, never from a draw helper that can run once per page.

For a full-screen transient overlay:

1. gate it with runtime state and `millis()`
2. clear the frame area with draw color 0
3. restore draw color 1 for text
4. call it late in `updateOled()`
5. do not use `delay()` in the normal weighing frame

Restore the draw color and font assumptions required by later helpers.

## Setup Menu Model

The setup menu has one ordinary category level:

```text
Main
  Scale
  Connections
  Display
  Power
  Grind by weight (HDS_ENABLE_GRINDER)
  Pressensor (Pressensor patch only)
  Info
```

Energy rows are part of `Power` only when `HDS_ENABLE_ENERGY_MENU` is enabled. Stock firmware includes the Grind by weight menu, but the integration is off by default. Custom builds can omit the menu by compiling without `HDS_ENABLE_GRINDER`. Pressensor remains absent from the normal tree and is added by its approved patch.

`Light Sleep` is one on/off row. See `docs/AI_FIRMWARE_NOTES.md` for button-wake ordering. The weighing screen hides the BLE icon when BLE is disabled; validate that behavior with `tools/check_energy_ble_redraw.py`.

The menu item type is:

```cpp
struct Menu {
  const char *name;
  void (*action)();
  const Menu *subMenu;
  const Menu *parentMenu;
};
```

Circle short advances and Circle long moves to the previous row. Square short toggles, cycles, activates, or enters the selected category. Square long returns to Main, or exits when already on Main. Every category retains a visible `Back` row. Returning to Main selects the category that was just exited.

Menu short actions are classified on button release. A recognized long press suppresses its release action, so it cannot also trigger the short action. Normal weighing-mode gestures remain unchanged.

With USB connected, holding both buttons for 500 ms opens Main without an off/on
cycle. An active grinder retains its direct grinder-menu shortcut. USB standby
and charging screens support the same chord even with the charging OLED disabled.
Hold either button to wake weighing; Quick Boot permits a tap. Wake and chord
presses are consumed until release, without tare or timer actions. Charging
continues in weighing and menus.

Display order comes from pointer arrays such as `mainMenu[]`, not declaration order.

Status, About, Logo, and WiFi Status are nonblocking information pages. They remain visible without suspending main-loop commands, battery checks, heartbeat enforcement, or OTA admission. Square release dismisses the page without selecting another action; Logo retains its next-preview toggle. Circle input is ignored while a page is open. USB text `set` also dismisses the page. Hiding and reopening the menu returns to its selected row, even when both commands arrive in one USB buffer. OTA owns the display during an update. If an update returns without leaving the menu, including an admission failure, its information page is redrawn. Weighing remains paused while the menu is open.

`Bat. Info` still uses its own blocking flow in `include/fuel_gauge_menu.h`.
It services the gauge through `power_off()` and exits for OTA; do not assume
it has the same input or scheduling behavior as the nonblocking pages.

Adding a category requires all of these:

1. parent and child `Menu` declarations
2. child pointer array
3. parent pointer in `mainMenu[]` or another reachable array
4. `selectMenu()` branch that selects the array and sets its size

Do not add a third ordinary menu level. Dedicated calibration, discovery, OTA, and numeric editors may temporarily own their own interaction flow.

`showMenu()` uses four rows per page. The selected row's `>` sits one pixel above the label baseline. On multi-page menus, the counter sits just left of the right button strip, on the first row with room for it. This can be an empty row; if no row has room, the counter is omitted. Labels do not wrap or move to fit the counter.

Inside that frame, `drawMenuButtonIndicators()` runs after list or action-feedback
content. Each full-height strip is as wide as `>` measured in `FONT_S`
(8 pixels with the current font). Holding Circle XORs the strip at the left edge;
holding Square XORs the strip one pixel in from the right edge. Text beneath those strips
inverts. The helper restores draw color 1 and must not start a page loop.
Nonblocking information pages return before this overlay, and weighing-mode
button icons remain unchanged. Check text overlap and both display rotations.

Ordinary booleans are direct rows with a visible `o` or `x`. Square calculates the desired value, persists and applies it, refreshes the row, shows brief feedback, and remains on the row. A failed persistence call must leave runtime state and the row truthful. Drift compensation cycles directly through `Off`, `0.05g`, `0.075g`, `0.10g`, and `0.20g`. Timer position alternates directly between `Top: Time` and `Top: Weight`.

Menu actions may show temporary feedback through:

```cpp
actionMessage
actionMessage2
t_actionMessage
t_actionMessageDelay
```

Preserve `t_menuExitTime` protection so an exit press does not immediately trigger normal tare, timer, shutdown, or BLE-connected behavior.

## Persistent Display Options

For a setting that survives reboot:

1. add runtime state in `include/parameter.h`
2. add a typed key in `include/storage.h`
3. add its default and migration behavior
4. load it in `setup()`
5. save it from the menu action
6. update `tools/test_storage_migration_contract.py`
7. read `docs/AI_STORAGE_NOTES.md` before changing schema behavior

Use existing `storageGetBool()`, `storagePutBool()`, and other typed helpers. Do not add runtime EEPROM access.

A new independent key with a default does not automatically require a schema bump. Rename, type changes, or reinterpretation require an explicit migration plan.

Use `volatile` only when the state is genuinely shared with another task or interrupt context, and follow the owning subsystem's synchronization pattern.

## Change Routing

| Request | Primary edit points |
| --- | --- |
| Rename or reorder menu item | `include/menu.h` labels and pointer arrays |
| Add direct menu action | `include/menu.h` prototype, item, action, reachable array |
| Add submenu | `include/menu.h` declarations, array, `linkSubmenus()`, `selectMenu()` |
| Add persistent display option | `include/parameter.h`, `include/storage.h`, `src/hds.ino`, `include/menu.h`, storage contract test |
| Change controller, bus, or pins | `include/config.h`, `include/display.h` |
| Change menu font or rows | `include/display.h`, `showMenu()`, `linesPerPage` |
| Change weight font, format, unit, position | `include/display.h`, `drawWeight()` |
| Change timer position | `drawWeight()`, `drawTime()`, existing `b_timeOnTop` |
| Add icon | XBM in `include/display.h`, helper and layer call in `src/hds.ino` |
| Change normal tare/timer button behavior | `src/hds.ino`, `include/finger_detection.h` |
| Change measurement stability | `pureScale()` and firmware notes, not only display code |

## Checks

Run:

```sh
pio run -e esp32s3
python tools/check_oled_transport.py
```

When persistent settings change:

```sh
python tools/test_storage_migration_contract.py
```

When this note or `docs/AI_REPO_MAP.md` changes:

```sh
python tools/test_ai_docs_contract.py
```

Hardware checks for layout work:

- setup-menu first and last pages
- Circle and Square input and release behavior
- menu exit protection
- timer stopped and running
- both timer positions
- positive, negative, large, and overweight values
- BLE, WiFi, battery, charging, tare, ADC recovery, shutdown, debug, and about states
- both rotations
- display sleep and soft-sleep wake
- clipping, controller offset, flicker, and partial-page artifacts

A successful build does not prove the correct OLED controller, column offset, or physical readability. State explicitly when hardware validation was not performed.
