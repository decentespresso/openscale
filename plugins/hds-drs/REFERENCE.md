# SofronioDRS reference

[Illustrated guide](README.md) | [Built-in recipes](#built-in-recipes) |
[Recipe sizes](#recipe-sizes) | [Create a recipe](#create-a-recipe) |
[Flow and sound](#flow-and-sound) | [History](#history-and-exports) |
[Developer notes](#developer-notes)

## Scale controls

- While weighing, tap **Circle** to tare. Hold **Circle** to switch between
  pour-over and espresso. Hold **Square** to browse the recipes.
  If the buttons don't respond, disconnect any other Bluetooth app.
- To edit a dose or ratio, select **+** or **-** with Circle and tap Square
  to adjust. **Step** switches between x1 and x10. **Save** commits the
  value. **Back** discards the edit.
- The scale remembers separate manual doses for pour-over and espresso.
  You can also change them in the dashboard's **Settings**. The free-pour
  ratio on the scale applies to starts with Square. **Pour-over > Manual**
  uses the water or ratio you enter in that dashboard.
- Under **Espresso > Ratio**, select **Ristretto** (1:1.5), **Espresso**
  (1:2), **Lungo** (1:3) or **Custom** (1:1 to 1:4). Choosing a ratio
  turns on target warnings. **Drop** shows the delay from tare to first drop.
  Recording can end automatically when flow settles after the minimum shot
  time. Follow the machine manufacturer's instructions for releasing pressure.
- Under **Settings > Startup**, choose **Last used**, **Free pour**,
  **Espresso** or **Quick menu**. With no completed brew, **Last used**
  opens the quick menu. Stopping a recipe before **LET DRAIN** shows
  **BREW STOPPED** and leaves **Last used** unchanged.

## Built-in recipes

Times mark the start of each pour. Weights are cumulative. The recipe
timer covers the instructions, not necessarily the time it takes the
coffee to drain. The scale cannot detect a swirl or an empty dripper.

| Guide and source | Coffee / water | Pour starts and targets |
| --- | --- | --- |
| [Hoffmann 1-Cup](https://www.hario-usa.com/blogs/recipes-and-more-from-friends/james-hoffmann-1-cup-v60-technique) | 15 g / 250 g | 0:00 to 50 g, 0:45 to 100 g, 1:10 to 150 g, 1:30 to 200 g, 1:50 to 250 g. Swirl at 0:10 and 2:00. |
| [Kasuya 4:6](https://www.hario-europe.com/blogs/hario-community/v60-ambassadors-tetsu-kasuya) | 20 g / 300 g | 0:00 to 50 g, 0:45 to 120 g, 1:30 to 180 g, 2:10 to 240 g, 2:40 to 300 g. Remove the dripper at 3:30. |
| [Howell V60](https://georgehowellcoffee.com/pages/brew-guide-hario-v60) | 26 g / 390 g | Pour 65 g every 30 seconds from 0:00 to 2:30. Pour for 15 seconds, then pause for 15 seconds. |
| [Kurasu Wave](https://kurasu.kyoto/blogs/kurasu-journal/kalita-wave-brewing-guide-how-we-do-it-at-kurasu) | 15 g / 250 g | 0:00 to 30 g, 0:35 to 150 g, 1:45 to 250 g. |
| [Switch Hybrid](https://coffeechronicler.com/hario-switch/) | 20 g / 320 g | Start open. Pour to 160 g. At 0:45 close the valve, then pour to 320 g. Open the valve at 2:00. |
| [Chemex 3-Cup](https://cdn.shopify.com/s/files/1/0550/4119/6267/files/ChemexCombined_1125.pdf?v=1764614585) | 26 g / 390 g | 0:00 to 100 g, 1:00 to 200 g, 2:00 to 300 g, 3:00 to 390 g. |

For the Kasuya guide the scale treats 1 mL of water as 1 g. Both George
Howell guides use 26 g from the published 25 to 28 g range. Some pour
speeds are suggestions. See each source for technique.

## Recipe sizes

Use the heart to save a favorite. In **Recipes**, the funnel opens filters
for drink, style, brewer, dose and size. **My gear** limits the results
to your brewers. **Recent** lists recipes from recorded brews.

Search and filters check every available size, not just the one you
last brewed. Search for `18g` to match a dose or target, or `18/300`
for 18 g of coffee and 300 g of water. Each recipe appears once, at
your saved size if it matches. Opening a different size shows the pour
plan first. Closing the preview without **Apply** leaves your choice alone.

Tap a highlighted **Dose** in the carousel or open a pour-over recipe
to see its options. **Scale recipe** changes the batch size.
**Adjust strength** keeps the same water and timing. Check the cumulative
targets before choosing **Apply**. The dashboard remembers your choice.
Choose **Original > Apply** to reset it.

- **Published sizes** follow documented alternatives. Switch Hybrid XL
  needs a Switch 03.
- **Method-based** sizes are estimates. Follow the water level in the
  brewer rather than rushing to match the clock.
- **Strength only** keeps water and timing unchanged.
- **Original only** has no automatic scaling. Use **Edit a copy** to
  customize a built-in pour-over.

### Choosing a brew

| Brewer | Recipe | Coffee / hot water | What to expect |
| --- | --- | --- | --- |
| Hario V60 | [Camber V60](https://www.hario-usa.com/blogs/recipes-and-more-from-friends/v60-recipe-with-camber-coffee) | 20 / 345 g | For anaerobically processed coffees. Bloom with 60 g, reach 200 g by 0:45, then finish from 1:00. |
| Hario Switch | [Partners Switch](https://www.hario-usa.com/blogs/recipes-and-more-from-friends/v60-switch-recipe-with-partners-coffee) | 15 / 240 g | Two pours open. Close at 1:15, pour to 240 g and reopen at 2:30. Close and remove at 4:00. |
| Kalita Wave 185 | [Monarch Wave](https://onyxcoffeelab.com/pages/brew-guides) | 25 / 400 g | Six pours for Onyx Monarch. For a stronger cup at the same dose, **Wave 185** uses 300 g. |
| Fellow Stagg X | [Stagg X Pulse](https://fellowproducts.com/products/stagg-xf-pour-over-set) | 20 / 300 g | Wet with 40 g, wait 30 seconds, then add five 52 g pulses. Weight, not time, advances each pour. |

**Origami Cone** has four [Onyx recipes](https://onyxcoffeelab.com/pages/brew-guides).
Choose Tropical Weather (15 / 250 g), Framily (18 / 280 g), Seasonal
East Africa (20 / 300 g) or Geometry (25 / 400 g). Each has its own grind,
water temperature and pour schedule. Use Hario cone paper for the larger three.

For **B75 Quick Flow**, the 21 / 350 g estimate needs
[taller 185 paper](https://coffeechronicler.com/timemore-b75-review/).
You can enter tenths of a gram for [Stagg X Nest](https://coffeeadastra.com/2020/12/09/brewing-with-the-fellow-stagg-x-dripper/)
(22-26 g), [Pulsar Low Bed](https://coffeeadastra.com/2023/09/13/the-pulsar-dripper/)
(20-30 g) and [Tricolate 1:20](https://pullandpourcoffee.com/scott-rao-tricolate-brew-recipe/)
(18-22 g).

### Iced coffee

The pour target and recorded weight count **hot water only**. The result
shows both ratios: **Hot** uses the measured pour, and **with ice** adds
the recipe's planned ice to that pour.
Saved traces and exports keep the hot-water ratio.

- **Before tare:** Put the ice in the server for Flash Brew, Orea V3 Ice,
  Kyoto Flash and Bloom over Ice. **Kyoto Flash** has two Kurasu options:
  [15 g](https://kurasu.kyoto/blogs/kurasu-journal/flash-brew-iced-coffee-kenya-kangocho-aa-brazil-joao-hamilton)
  or [16 g](https://kurasu.kyoto/blogs/recipe/japanese-brew-guide-on-iced-pour-over-coffee).
  Both use 150 g hot water and 70 g ice.
- **After brewing:** Leave the server empty for Switch on Ice,
  [Wave on Ice](https://kurasu.kyoto/blogs/recipe/new-kalita-wave-iced-coffee-recipe)
  and [Origami on Ice](https://kurasu.kyoto/blogs/recipe/new-origami-dripper-iced-coffee-recipe).
  For the Wave, pour the coffee over 140 g ice in a separate glass.
  For the other two, add 150 g ice to the server after drawdown.

Optional dilution in Orea V4 Bypass also stays out of the pour plan.

### Orea Z1

The [Orea Z1 guide](https://www.orea.uk/guides-z1) gives a 10-18 g range
for the brewer, not for every recipe. Use the dry paper disc and pour
through the Melodrip. Only **Micro** needs the Switch adapter.

| Recipe | Coffee | Water | What changes |
| --- | --- | --- | --- |
| Dara | 12 or 18 g | 200 or 300 g | Four pours at 94 &deg;C. The larger size goes to 60, 135, 225 and 300 g. |
| Easy Does It | 16 or 18 g | 260 g | Five pours at 96 &deg;C. For 18 g, go two clicks coarser on a C40. |
| Lazy Sunday | 15 or 17 g | 250 g | Three pours at 96 &deg;C. Grind coarser for 17 g. |
| Micro | 10 g | 170 g | Immersion at 95 &deg;C. The closed chamber is full, so there is no larger size. |

For the first three recipes, aim for 5 g/s. Start the next spiral as
the water drops close to the bed. The timer gives suggested starts.
Allow about 2:30-3:00 including drawdown.

## Create a recipe

Choose **Recipes > New recipe** or **Edit a copy**. Start with a pour
and add up to 16 steps in total. For example, to pour 50 g in 10 seconds
and wait 35 seconds before pouring another 50 g:

| Action | Total (g) | Time (s) | Pace (s) | Cue |
| --- | ---: | ---: | ---: | --- |
| Pour | 50 | 10 | 10 | Bloom |
| Wait | | 35 | | Swirl gently |
| Pour | 100 | 15 | 15 | |

**Time** controls when the step ends. Set it to zero on a pour to advance
by weight. **Pace** is the intended pouring time, not the rate in g/s.
Set it to zero for no pace target. **Cue** accepts up to 48 printable
ASCII characters and scrolls on the scale if needed.

Use **Save recipe** to keep up to 32 personal recipes in this browser.
**Resume** restores an unfinished draft in the same tab. After a reload,
reselect any local photo. Recipe JSON includes preparation notes and the
illustrated cover choice, but not your photo. The scale receives only
the brew plan.

## Flow and sound

The dashboard compares **Flow** to the planned rate for a timed pour.
If the plan says 60 g in 10 seconds, **Target** stays at 6 g/s even
after a slow start. The OLED's **LOW**, **OK** and **HIGH** compare
the weight so far to the plan, within 2 g. You can be behind on weight
and still be pouring at the right speed.

The scale estimates flow from up to 0.7 seconds of weight data.
**Settings > Dashboard flow smoothing** controls how quickly the display
responds. Choose **Off** or 0.2 to 1.6 seconds (default: 0.4 seconds).
The blue curve, live flow number and pace alerts use the same smoothed
readings. The original measurements are saved unchanged.

- **Step sounds** and **Vibration** start off. Enable one and use **Test
  step cue**. A high note marks a pour. A lower note sounds as soon as
  **Reached** appears, even with time left. A plain wait immediately
  afterward stays silent. Two notes mark drawdown or the end of recording.
- **Pour pace** is independent of step sounds. The recipe tolerance
  defaults to 10%. The cue starts after 0.4 seconds outside the band and
  repeats at most once every 2.5 seconds. Zero flow is too slow during a
  paced pour. Missing readings, rests and reached targets silence it.
- In **Practice**, use a tolerance in g/s. The dashed blue line marks
  your chosen flow and the dashed green line shows the weight at that rate.
- Start from the dashboard or open **Sound & brew cues** in the tab first
  so the browser can play audio. Vibration depends on your device.
  **Keep screen awake** needs a supported browser and HTTPS or localhost.
  It cannot work over plain HTTP at the scale's WiFi address.

**Espresso** offers Manual and six lever profiles. A profile sets the dose
and target for one shot only. **Pace from first drop** draws an estimated
line to the target, not a pressure profile or automatic stop. Clear the
field to hide it.

## History and exports

The scale holds the latest result on its display, not a history of brews.
WiFi and Bluetooth have separate browser storage, as do different scale
addresses. Practice runs are not saved to WiFi history.

- **Export trace** offers JSON and CSV. JSON can include the recorded
  recipe plan without photos or notes. CSV contains measurements.
  **Import trace** accepts both formats.
- If saving fails, use **Retry** or **Export JSON** before closing or
  reloading the tab. A late connection or a gap can leave a partial graph.
- **Use Ghost** compares a new brew with a previous recording. Only
  compatible, complete pour-over recordings offer **OLED Ghost** and
  **Load on scale**. The scale loses that overlay on restart. Espresso
  comparisons stay in the browser.
- Open a compatible pour-over in **History** and choose **Create recipe**
  to turn the recorded pours and pauses into an editable draft.

## Sources and artwork

The 40 g Stagg XF Batch follows [Fellow's double](https://fellowproducts.com/products/stagg-xf-pour-over-set):
bloom with 80 g, rest 30 seconds, then add ten 52 g pulses to reach 600 g.
The pulse size is our choice within Fellow's 40-60 g range. The 40 g
[Chemex Kone](https://ablebrewing.com/blogs/able-blog/beginner-s-guide-to-pour-over-with-kone-and-chemex-1)
estimate keeps the 1:15 ratio and an 80 g bloom. Both smaller plans advance
by weight; the graph shows suggested speeds. The 24 g
[Flash Brew](https://counterculturecoffee.com/pages/quick-easy-iced-coffee)
estimate uses 132 g ice before tare and 268 g hot water.

The [original collection](external/collection.js) and
[36 additional pour-over guides](external/pour-overs.js) include source
links, adaptation notes and image credits. In each recipe, open the
guide details to see which pouring speeds, timings or other settings
are suggested starting points rather than the author's instructions.
The [Spiral 350 photo](https://pxhere.com/en/photo/1488461)
by rawpixel.com was marked [CC0](https://pxhere.com/en/license) on 2026-12-12.
The other 62 covers in these two files are AI-generated illustrations,
not official product photos or endorsements.

The guide's scale images use the firmware's OLED renderer with example
readings. The mobile screenshots show the Bluetooth dashboard and its
built-in simulator.

## Developer notes

Neither dashboard requires a password to start a brew or change DRS settings.

The WiFi dashboard uses the scale's `/snapshot` WebSocket and
`/api/drs/brew-config`. It requests 100 ms updates (10 Hz) on connection.
The rate is shared by WiFi clients and returns to the 500 ms default when
the last one disconnects. The dashboard reconnects without replaying
commands. Check the scale before retrying an unconfirmed action.

Selecting BLE disables the WiFi DRS page, HTTP API and WebSocket commands
and fields, not other WiFi features. See the [BLE wire format](BLE.md).
A live BLE DRS session allows button input without changing the saved
**BLE Buttons** preference. DRS takes display priority over App Text.

### WebSocket messages

The dashboard sends `drs brew start` to tare and arm a brew, and
`drs timer stop` to stop or cancel it. The device reports the
confirmed start state in `drs_start` (status frames) or `drs.start` (weight
frames). States are `idle`, `taring`, `awaiting_water`, `awaiting_drop`, and
`tare_failed`. Existing DRS timer and tare commands remain available.
Dashboard mode changes apply for the current boot without writing settings.

In espresso mode, `drs brew start 160 20` starts one shot at 16 g and
1:2. The two optional integers are dose in decigrams (10 to 1000, in
steps of 5) and ratio in tenths (10 to 40). Send both or neither. Never
retry a rejected or unconfirmed recipe start as a Manual brew.

Status frames add `drs_enabled`, `drs_mode`, `drs_extraction`, `drs_weight`,
`drs_flow`, `drs_ratio`, and `drs_dose`. Weight frames add `drs` with
`enabled`, `extract`, `mode`, `weight`, `flow`, `ratio`, `dose`, `timer`, and
`trun`. DRS presentation weight lives in `drs_weight` or `drs.weight`; the
top-level `grams` and `ms` retain their stock meaning. The mode is `0` for
pour-over and `1` for espresso; timer values are in seconds.

Weight frames also add `drs.shot_id`, `drs.phase`, and `drs.sample_ms`, the
device timestamp of the trace sample, or `null` when unavailable. During
pour-over, the trace follows falling weights and lower plateaus with zero
flow even when the brew result still holds the last accepted weight. Status
replies include `drs_shot` with the shot ID, phase, mode, dose, shot origin,
timer start and first-drop offsets in milliseconds, and the held result.
For a shot with an espresso target, `target_g` and `target_min_g` give the
goal and the lower edge of the target range; otherwise both are `null`.
The origin is cup tare for automatic espresso, otherwise the manual or
pour-over timer start. Missing events and results use `null`. Phase is
`0` idle, `1` waiting for the first drop, `2` brewing, or `3` finished.

The `drs_guide` and `drs.guide` objects also report the recipe `dose_g`,
current `cue`, and optional `pace_g_s`.

### Build and test

Custom builds require `webserver`, `websocket` and `littlefs`. The plugin
budget is 64 KiB of program flash, 3.5 KiB of static RAM and 512 KiB of
LittleFS. These are not measurements of runtime heap. The scale stores
dose defaults, the custom recipe, startup choice and last completed
selection in the `hds-drs` namespace.

After changing shared dashboard sources in `external/`, run:

```sh
node plugins/hds-drs/build_wifi.cjs
node plugins/hds-drs/build_wifi.cjs --check
```

Only the WiFi assets go into LittleFS. The build combines the WiFi and
shared scripts into `dashboard.js` and stages the bundle and its gzip copy.
Test with the staged, compressed filesystem, not the source directory.
The example below uses the standard build's `.pio.nosync/stock-data`.
For a custom build with DRS, substitute `.pio.nosync/custom-data`.
With Node, ws, Chrome and Playwright installed, run from the repository root:

```sh
node plugins/hds-drs/test_web.cjs
node plugins/hds-drs/test_recipes.cjs
node plugins/hds-drs/test_ghost.cjs
node plugins/hds-drs/test_flow_practice.cjs
node plugins/hds-drs/test_recorder_reconnect.cjs
node plugins/hds-drs/test_external.cjs
node plugins/hds-drs/test_wifi.cjs .pio.nosync/stock-data
```

Set `PLAYWRIGHT_MODULE_PATH` if needed and `DRS_SCREENSHOTS` to capture
layouts. For the Bluetooth dashboard, run `node plugins/hds-drs/preview.cjs`
and open [localhost:8306](http://localhost:8306/). The server binds to
loopback and serves static files only. For the mock WiFi scale, use
`node plugins/hds-drs/preview_wifi.cjs .pio.nosync/stock-data` on port 8307.
