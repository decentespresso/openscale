# SofronioDRS

SofronioDRS adds pour-over and espresso extraction screens to OpenScale and
a WiFi dashboard at `/apps/hds-drs/`. You can use extraction on the scale with
WiFi off.

Standard 3.2.0 includes SofronioDRS, disabled on a new scale. Choose
**SofronioDRS > Enable DRS** to use it instead of Grind by Weight or Pressensor.
Updating keeps your existing selection. In a custom build, select the
SofronioDRS plugin to include the feature and its matching app files.

## On-scale WiFi dashboard (main and v3.2.0)

The standard build and custom builds with DRS serve the 57-recipe dashboard
at `/apps/hds-drs/` when the DRS API is set to WiFi. The default web apps
hide the link when the API is set to BLE.

It uses the scale's same-origin `/snapshot` WebSocket and
`/api/drs/brew-config`, not Web Bluetooth. It reconnects without replaying
brew commands. Recipe profiles and system fonts replace the external photos
and fonts. No simulator is installed on the scale. Both have six presets.
References to `main` below also apply to `v3.2.0` unless noted.

The classic dashboard is available on both older versions.
`v3.1.18` has three on-scale presets. On `v3.1.17`, the browser editor
and reference overlay work, but the scale cannot receive a guide.
References below to tagged builds mean those two versions.

WiFi can change the default doses for Manual. An espresso recipe sets the
dose and yield target for one shot only. Pace is a dashboard guide, not an
automatic stop.
History is local to the browser and origin. Practice runs are not saved
to WiFi history.

Both main dashboards have four tabs: **Recipes**, **Espresso**, **Pour-over**
and **History**. In **Pour-over**, choose Manual, a recipe grouped by brewer,
or a saved recipe. Toggle **Practice** next to the picker for flow training.
Turning it off restores the previous selection and manual targets.
In **History**, choose **Use Ghost** on a row or in the brew details.

### Pour-over sizes

On either main dashboard, use **Filters > Recipe size** to find adjustable
recipes. Dose and water filters reflect the sizes shown.

- **Published sizes**: six guides have documented alternatives. Switch
  Hybrid XL requires a Switch 03. Pour speeds can still be estimates.
- **Method-based**: 20 guides offer limited batch sizes calculated from
  the method. Follow water-level cues over approximate start times.
- **Strength only**: six guides vary the coffee dose, not the water or timing.
- **Original only**: 19 guides and personal recipes have no automatic scaling.

The 40 g Stagg XF Batch follows [Fellow's double](https://fellowproducts.com/products/stagg-xf-pour-over-set):
bloom with 80 g, rest 30 seconds, then add ten 52 g pulses to reach 600 g.
The pulse size is our choice within Fellow's 40-60 g range. The 40 g
[Chemex Kone](https://ablebrewing.com/blogs/able-blog/beginner-s-guide-to-pour-over-with-kone-and-chemex-1)
estimate keeps the 1:15 ratio and an 80 g bloom. Both smaller plans advance
by weight; the graph shows suggested speeds. The 24 g
[Flash Brew](https://counterculturecoffee.com/pages/quick-easy-iced-coffee)
estimate uses 132 g ice before tare and 268 g hot water.

Open a recipe from **Recipes** or **Pour-over** and choose **Scale recipe**
or **Adjust strength**. Review the pour amounts and cumulative targets.
For iced coffee the ratio uses hot water only. **Apply** remembers the
size for that recipe in this browser on this dashboard. **Recent** and
**Pour-over** reopen the last applied size, even after a reload. This
doesn't change the original recipe or scale settings. Choose **Original**
then **Apply** to forget the adjustment. Use **Edit a copy** to keep
another variation. Loading or starting a changed preset uses the scale's
single Custom slot.

### Live guidance

When the dashboard has the active recipe, the live view shows the current
instruction, the time left for timed steps, and the next action. This
includes waits, valve changes and drawdown. Switch Hybrid reserves the
first two seconds of its second pour for closing the valve, without
changing the recipe's deadline. The pace bar compares live flow with the
recipe's planned rate. It shares the tolerance set in
**Brew cues** and works even when sounds are off. During a timed pour,
zero flow counts as too slow. A missing sample is not a zero: the bar
keeps its target but the marker and sound pause until readings resume.

In timed pours and Practice, the blue curve, **Flow** and the pace cues
use the same readings. The scale estimates flow from up to 700 ms of
weight data. **Settings > Dashboard flow smoothing** adds an exponential
filter (0.4 s by default, adjustable in 0.2 s steps up to 1.6 s).
Select **Off** to see the scale's estimate directly. A gap resets the filter.
The original readings are saved unchanged.

In **Pour-over > Practice**, the dashed blue line marks your chosen flow.
The dashed green line shows the weight at that rate since the timer
started. At 10 g/s it reaches 100 g at 10 seconds. The pace bar and sounds
use your Practice tolerance in g/s, not the recipe percentage.

Scale controls stay visible but disabled until the dashboard receives
the connected scale's settings. BLE also supports the espresso ratio and
target switch. Sound and flow smoothing remain available offline.

On either dashboard, open **Settings > Sound & brew cues** or tap the bell during
a brew. Step sounds and vibration start off. Enable either and use **Test step cue**
to check your device. A short high note marks a pour. A lower note sounds
as soon as the recipe shows **Reached**, even with time left on the clock.
An ordinary wait immediately afterward stays silent. Timed instructions
such as a swirl still get their cue. Two notes mark drawdown or the end of recording. Vibration
uses short, long and double pulses. The browser remembers these settings.
For sound, start the brew from the dashboard or open Brew cues in this tab
first. Not all devices support vibration.

**Pour pace** is a separate, optional sound for timed recipe pours and Practice. Use
**Too slow** to hear the rising chimes (pour faster) or **Too fast** for
the falling chimes (ease off). Volume and tolerance are adjustable.
In recipes, **Target** is the water to add in this step divided by its planned
pour time, excluding rests and valve holds. A 60 g pour over 10 seconds
stays at 6 g/s even after a slow start. The dashboard waits
0.4 seconds outside the tolerance (default ±10% for recipes) before sounding and
repeats at most once every 2.5 seconds. It goes quiet on pace, at the
target, during rests, or when there is no fresh measurement.

**Keep screen awake** is on by default where supported. The dashboard
requests a screen wake lock only during a visible, connected brew.
Switching tabs, disconnecting or finishing releases it. The browser can
deny a request, for example in battery saver mode. Wake locks require
HTTPS or localhost and are unavailable over plain HTTP at the scale's LAN
address. The bell shows the current status.

### Dashboard assets

In the recipe editor, choose a device icon and an illustrated cover:
Finca, Cherries, Crema, Ice, Grind, Harvest, Rain or Bloom. Both travel with
recipe JSON files and stay out of commands to the scale. The icon does
not change the brew method. WiFi uses the illustrated cover. BLE uses
the same cover when a photo is missing or unreadable. On photo cards,
time and weight follow the ratio. In the preview, the weight plan sits
beside the recipe values below the photo.
Dashed espresso lines are estimates.

The ESP32-S3 custom build with DRS used 54,400 more program flash bytes
and 3,096 more static RAM bytes than the same build with WiFi, web server,
WebSocket and LittleFS but no plugin. The firmware image grew by 57,328
bytes. The plugin budgets are 64 KiB of flash and 3.5 KiB of static RAM.

The host LittleFS test for the main DRS dashboard used 114 of 384
4 KiB blocks (456 KiB), including the launcher and gzip copies. The
512 KiB plugin estimate leaves 56 KiB of headroom. The default apps
alone used 107 blocks (428 KiB); the stock image used 219 (876 KiB).
Recheck after changes.
These estimates do not change the partition layout or measure runtime heap.

After editing shared dashboard sources in `external/`, run
`node plugins/hds-drs/build_wifi.cjs` and check with `--check`.
The generator packs pour steps as arrays and restores their fields at
load time. The main build bundles the twelve WiFi scripts and seven shared
scripts into `dashboard.js` in dependency order. Only the bundle and its gzip copy are
staged, not the individual scripts. For local checks with
Node, ws, Chrome and Playwright, run `node plugins/hds-drs/test_wifi.cjs <custom-data>`
against the staged, compressed main filesystem, not the source directory.
`preview_wifi.cjs <custom-data>` runs a loopback mock scale on port 8307
at the firmware default of one weight reading every 500 ms. The dashboard
requests 100 ms (10 Hz) when it connects. The rate is shared by WiFi
clients and returns to the firmware default when the last one disconnects.

## External dashboard (main and v3.2.0)

Run `node plugins/hds-drs/preview.cjs` and open
[localhost:8306](http://localhost:8306/). The server binds to loopback and
serves only static application files. The external entry point uses seven
existing scripts from the sibling `assets` directory. Only that directory,
not `external`, goes into LittleFS. No scale data passes through Node.

Select **Connect > Simulator** for a local demonstration. Simulated brews
are labelled in history. A Bluetooth error never switches to simulation.
For a real scale, use Chrome or Edge on desktop, Chrome on Android, or
Safari with [Beacio](https://apps.apple.com/gb/app/beacio/id6761301368)
on iPhone. The iPhone bridge needs separate device validation. Use trusted
HTTPS on a phone, or USB port forwarding to localhost on Android.

Enable DRS and the BLE radio, then choose **Settings > API: BLE** in the
quick menu. Select **Connect > Choose scale** or a previously authorized device.
The API row defaults to WiFi, persists across restarts and cannot change
during a brew or transfer. BLE disables the internal DRS dashboard, DRS
HTTP API and DRS WebSocket commands and fields. Other WiFi features stay
available. A dropped connection does not change that selection.

**No client authentication.** The menu choice is the authorization.
Anyone in BLE range who connects and negotiates DRS can operate it and
change its saved settings, including the custom recipe. Use it in a trusted
environment. Only a live DRS session unlocks parallel button input without
changing the normal BLE Buttons preference. On main, DRS takes priority
over external App Text, including during preparation and results. The
App Text preference and recipe cues are independent.

**Stop recording** ends the scale's DRS recording, not the espresso machine.
The scale runs independently on disconnect. The browser reconnects without
replaying commands. Check the scale before retrying an unacknowledged
change. Missing samples split the graph into segments. History, custom
recipes and reduced photos stay in this browser profile and origin.
Photos use a separate IndexedDB database and are never exported or sent.
Loading a new custom recipe replaces the one custom slot on the scale.
Espresso Ghost stays in the browser and leaves the scale's pour-over
selection intact. Only a compatible, complete pour-over Ghost offers
**Load on scale**.

**Recipes** includes six scale presets, 45 more pour-overs, six
manual espresso profiles and up to 32 personal recipes. Search by recipe,
brewer or author. Switch from the carousel to a grid or a compact list.
Use the heart next to the recipe name in the carousel, or in the recipe
toolbar, grid or list, to mark a favorite.
**Recent** lists recipes from saved brews, newest first. Choose your
brewers under **My gear** and use the pencil
to edit them. Favorites, gear, view and filters stay in this browser on
this dashboard. Search text clears on reload.

The funnel opens a side panel on desktop or a bottom sheet on mobile.
Combine drink, brew style, filter type and recipe size, then narrow by brewer, dose
and hot water or espresso yield. For example, **Iced**, **With a valve**
and **Cone paper** together find Switch on Ice. Water targets exclude
ice and bypass water. **Prepare** or opening a grid or list item shows
the recipe or espresso profile without sending anything to the scale.
Choose **Pour-over > Manual** for a free brew without a recipe.

For brews without a timed pour plan, the weight axis starts about 25%
above the final water or yield target, rounded up to a grid line. It only
expands if the recorded weight crosses that ceiling. This does not change
the target or the tolerance.

Only **Load on scale** and **Start brew** transfer a pour-over recipe.
For Flash Brew, Orea V3 Ice, Kyoto Flash and Bloom over Ice, add ice
before tare. For Switch on Ice, brew into an empty server and add the
ice after drawdown. Only hot water counts towards the scale target.
Orea V4 Bypass also keeps the optional dilution out of the pour plan.

On both main dashboards, edited copies keep the original guide's categories
and ice reminder while the brewer stays the same. Recipe JSON keeps that
link, but the scale receives only the brew plan. Manual water entered in
grams stays fixed across tabs and reloads until you edit the ratio instead.

**Recipes** keeps one unfinished draft per browser tab. Choose **Resume**
to continue after changing views or reloading. After a reload, reselect
any new local photo. Save the recipe before closing the tab.

During a disconnect, live readings dim until fresh data arrives.
If history cannot save a brew, use **Retry** or **Export JSON** before
closing or reloading the tab. The unsaved trace is held in memory only.
Guided pour-over JSON traces include the recorded plan when available,
without the recipe's notes or photo. CSV remains a measurement export.

The timer covers the guided steps, not necessarily the full drawdown.
Check the preparation notes for valve changes, when to wait for the
water level to fall, and when to remove the brewer. For example, the
last step in Switch Hybrid is the valve release, not a drain deadline.
Licata V60 changes pace twice during a single continuous second pour.
Ceado Hoop speeds up partway through its only pour.

**Espresso** offers Manual and six lever profiles. On both dashboards,
**Start brew** sends the selected dose and yield target with the start
command. For example, Robot Classic uses 16 g and a 32 g target even if
Manual is set to 18 g with the target off. The scale uses the recipe for
the live ratio, OLED target and shot history, without changing saved
settings. The next Manual shot uses those settings again. This requires
matching main firmware. Timing and pressure are guidance only. Stop the
pull by hand and follow the manufacturer's instructions for releasing pressure.

With a yield target enabled, **Pace from first drop** draws a dashed
straight line to that yield. It is an estimate, not a measured flow curve
or a timed stop. Clear the field to hide it. Starting times use the middle
of the general brewing ranges for Robot (25-35 s), Flair 58 (30-35 s) and
Flair PRO 2 (35-45 s). The dashboard counts from first drop; the guides
do not all define the same starting point. PRO 3 Short and Manual start
blank because there is no matching published time. Pace stays in the browser.

The [original collection](external/collection.js) and
[36 additional pour-over guides](external/pour-overs.js) include source
links, adaptation notes and image credits. In each recipe, open the
guide details to see which pouring speeds, timings or other settings
are suggested starting points rather than the author's instructions.
The [Spiral 350 photo](https://pxhere.com/en/photo/1488461)
by rawpixel.com was marked [CC0](https://pxhere.com/en/license) on 2026-12-12.
The other 53 covers in these two files are AI-generated illustrations,
not official product photos or endorsements.

Run `node plugins/hds-drs/test_external.cjs` with Chrome and Playwright
installed. Set `PLAYWRIGHT_MODULE_PATH` to a local Playwright module if
needed. Set `DRS_SCREENSHOTS` to capture layouts. See
[the wire format](BLE.md) for packet details.

## Enable DRS

DRS starts off on a fresh install. In Settings, open **SofronioDRS** and
select **Enable DRS**. To turn it off, choose **Settings > DRS** in the
quick menu. Tagged builds use the **DRS** row for both actions.

Settings save one active integration across restarts; choosing one turns the
others off.
If the grinder has not confirmed a safe stop, Settings block the change and
show **Confirm Stop**. Confirm the grinder has stopped before retrying.

## Controls

### Standalone brewing on `main` and `v3.2.0`

While weighing on battery or USB, hold both buttons for half a second to
open the quick menu. In USB standby after **Off**, the same gesture opens
**HDS Setup** instead. Hold either button, press the other within one
second and keep both down for half a second. You don't need to disable DRS.

Tap Circle to move forward or hold it to go back one item. Tap
Square to choose. Hold Square or both buttons to go back one level.
The bright strips at the edges of the OLED show which buttons are down.

- **Recipes:** Circle cycles through previews. Square selects a recipe and
  shows its name, dose goal and live weight. Selection does not tare or start.
  Holding Square while weighing opens the previews directly.
- **Pour over:** Select free brewing or adjust its dose and ratio. The
  water goal is for local Square starts, not dashboard targets.
- **Espresso:** Set dose, target warnings and ratio. Select Ristretto,
  Espresso, Lungo or Custom. Selecting a ratio turns on target warnings.
- **Settings:** Choose WiFi or BLE and the startup screen. **Last used**
  returns to the last completed recipe or manual mode. Without a completed
  brew it opens the quick menu. The other choices are Free pour, Espresso
  and Quick menu. Connecting a dashboard dismisses an untouched startup menu.

In an editor, change the step between x1 and x10. **Save** commits the
value; **Back** discards it. A Circle tap tares only outside a brew.
Hold Circle when idle to switch methods.

Before water arrives, Square cancels and returns to the originating menu
row. While brewing, hold Square for 0.9 seconds or hold both buttons to
choose **Keep brewing** or **Discard brew**. The timer continues until
you decide. A short Square press stops instead. Stopping a guide before
drawdown shows **BREW STOPPED** and leaves Last used unchanged.
After drawdown, stop or lift the brewer. Tap Square on **BREW COMPLETE**
to weigh the same recipe again without taring, or hold both for the menu.

### `main`, `v3.2.0` and `v3.1.18`

- **Square, short:** Tare and wait for the first pour or espresso drop. Press
  again to cancel the wait or stop a running brew.
- **Circle, short:** Manual tare. It is not required before starting a brew.

For pour-over, put the dosed dripper and server on the scale before pressing
**Square**. For espresso, put the empty cup on the scale first. Wait until
the scale is ready before pouring or starting the machine. The timer stays
at zero until the scale detects liquid. Espresso still shows the delay from
tare to the first drop. The former **Start** menu setting is no longer needed.

On main, manual brews use the recipe screen's weight and timer layout.
The header shows the method or tare prompt and the connection indicators.
During espresso the ratio and **Drop** time appear after the first drop.
An enabled yield target changes to **NEAR** and then **GOAL**.

### `v3.1.17`

- **Square, short:** Enter extraction from weighing. In extraction, press to
  start the timer, stop it, or reset the finished result, in that order.
- **Circle, short:** Tare. In extraction, this also stops or resets the timer.

For pour-over, place the dosed dripper and server on the scale, enter
extraction with **Square**, then tare with **Circle**. Once the scale is ready,
press **Square** to start manually, or let the timer start when it detects
water. For espresso, enter extraction with the platform empty, then place the
cup and let the scale tare it. The **Start** setting chooses between **Cup
tare** and **1st drop**.

### All supported versions

- **Square, long on tagged builds:** Leave extraction and cancel container capture.
- **Circle, long:** Switch between pour-over and espresso. On tagged bases, if an App Text
  prompt is visible, dismiss it instead. Guided extraction takes display
  priority over App Text.

Automatic stop still works when lifting the pour-over vessel and when
espresso flow has settled after the minimum shot time. The OLED shows
weight, timer, flow, dose and ratio. If drift compensation masks a slow
pour, adjust it in the Scale menu.

The OLED holds the last result after a completed brew, even after the cup
is lifted. It shows the final net weight, time, ratio, and average and peak
flow. Start another brew or leave extraction to clear the result.
It is not saved across restarts.

### Dashboard recording

On `main`, use **Start brew** and **Stop recording**. Open the **History**
tab to review saved brews. If saving fails, use **Retry** or **Export JSON**
before starting another brew.

On `v3.1.18`, the classic dashboard uses **Tare & start** and **Stop** on
the same button without a separate extraction or reset action. On `v3.1.17`,
use the separate extraction, tare, and timer controls.

Open `/apps/hds-drs/` before brewing to record net weight and flow in the
browser. On tagged builds the settings cog contains the theme toggle, shot history, and
import and export commands. Until a theme choice is saved, DRS follows your
device. DRS works without the default web apps and shares their theme
preference when they are served at the same address.

Both plots start at the same zero as the OLED timer. They stay empty while
waiting for liquid. In espresso, the first drop is marked at zero.
On phones, the live weight and timer stay visible while scrolling the plots.
Completed traces with samples are saved automatically in this browser.
Two tabs recording the same samples share one history entry; different partial
recordings stay separate. On tagged builds, a failed save retries once. If it still fails,
reopen Shot history while the completed brew is on screen to try again, or
export the trace before starting another brew.
On those builds, Shot history marks the saved trace on screen. Tap a shot to view it, or
use its three-dot menu to rename it. **Back to live** on the chart returns
to the current shot. History keeps the newest 100 entries and removes the
oldest when it saves or imports another one. It is specific to the browser
and scale address; clearing site data removes it.

CSV and JSON downloads use `timer_elapsed_ms` for samples and keep the event
offsets, dose, and final result. **Import** recognizes SofronioDRS JSON and
CSV exports by their contents. JSON also preserves saved names and target
details. The recorder holds 6,144 samples, enough for ten minutes at
10 Hz including both endpoints. Longer recordings that reach the limit are
marked partial. The trace import limit is 2 MiB.
Importing a trace that is already saved opens the local copy
without changing its name or position in the list. Late arrivals and
dropped connections during a shot can leave a partial recording with gaps.
Closing the page during a shot can lose unsaved samples. The scale does not
record shot history on its own.

Use **Espresso > Target** to enable or disable warnings. Set a ratio from
1:1.0 to 1:4.0 under **Ratio > Custom**. Tagged builds use the **Ratio + / -**
rows. The scale remembers the ratio. New setups start off at 1:2.0.
Changes apply to the next shot. For an 18 g dose and a 1:2.0 target, the OLED
warns at 34 g and marks the target reached at 36 g. This is only a visual
cue; it does not stop the timer or the machine.
By default the dashboard follows this scale target. The completed result
keeps its own color and target even after the cup is lifted. Espresso shots
with no scale target stay neutral and show `No target set`.

On `main`, tare an empty dosing cup with **Circle** before weighing coffee.
**Start brew** tares the complete setup. Old container settings are ignored
and left intact for rollback.

On tagged builds, use **Set Container** to capture the empty container. Tare the clear scale,
place the container, and wait for a stable reading of at least 1 g. Toggle
**Cont** to subtract the container during weighing when gross weight is
between container weight minus 5 g and plus 25 g. The mode label shows `*`
while subtraction applies. Extraction weight uses tare instead.

## Dashboard targets and flow practice

In **Pour over > Free**, set the water target directly below the readout.
Switch **Use target** on, enter the ratio, and set a single tolerance in
grams for either side of the goal. The switch saves immediately; numbers
save when you finish editing the field. Older asymmetric tolerances stay
in effect until you replace them.

The free pour-over target starts off at 1:15 with a -2/+2 g range. With
16 g of coffee, that gives 240 g of added water and an inclusive 238-242 g
range. Neither dashboard target replaces an active guide or stops the timer.

Espresso also has **Ratio** and **Tolerance** selectors, with **Other...**
for custom values. It follows the scale target until you switch **Use target**
on. The browser override starts at 1:2 with a tolerance of 2 g. **Use scale
target** removes the override without changing the OLED settings.

On `main` and `v3.1.18`, open the selector in **Dose** in idle **Espresso** or
**Pour over > Free**, then select the checkmark to save. Each mode saves its own
value on the scale, from 1 to 100 g in 0.5 g steps. The dashboard waits for
the scale to confirm the save. The OLED dose setting edits the same value.
This does not replace a recipe dose or change the dose in an active or
completed shot. On `v3.1.17`, change the default in the OLED menu instead.

In **Pour over > Practice**, use **Flow target** to enable the rate and
tolerance, or leave it off. Place your vessel, then select **Tare & start**.
On `v3.1.17`, use **Prepare practice**, tare the vessel, then select
**Start practice** before pouring.
The flow chart shows the enabled target as a dashed line. The line and score
keep the target for that run even when you edit the next one. Selecting
Practice on an idle scale turns off any active recipe or
Ghost without deleting it. The live meter uses the scale's existing flow
reading and shows when to pour faster or slower with a target enabled.
The result gives variation in g/s and, when
a target is set, the percentage of measured time in range. Measured pauses
count; gaps do not. At least three seconds of scored measurements and 3 g
of measured gain are required. Disconnecting ends the exercise as partial.

Target and practice preferences stay in this browser. Dashboard targets are
fixed at the start of a run and shown live and on the immediate result. They
do not change the OLED or the trace; espresso traces still preserve the
scale's original target. Practice is not available in shot history, exports,
or Ghosts.

## Guided pour-over

In Pour-over, choose **Recipe** and pick a recipe to read its dose, total
water, preparation, steps, and notes. Browsing does not select it on the
scale. Choose **Use recipe** to brew it as written, or **Edit** to change it.
**Preview** lets you read a valid draft without saving or activating it.
**New recipe** opens the editor directly.
Steps can be inserted, duplicated, reordered or removed. Choose 1-50 seconds
from the duration picker, tap plus or minus, or use **Other...** for longer times.
Pour targets are cumulative water weights, not the amount of each pour.
A timed **Pour** has one **Pour time** for both the countdown and pace.
For 50 g in 10 s followed by a pause, add a 10 s Pour and a separate **Wait**.
The Wait keeps the cumulative gram target visible for topping up. Stir,
Swirl, Press, and text cues also have just one duration. A weight-driven
pour still advances by weight; its optional pour time sets a pace, not a deadline.
Recipes saved with a separate pour pace or an unpaced interval keep their
original **Interval timer**. Choose **Pour timer** to use a single timed pour instead.

Timed steps can show a wait, a manual action such as stirring or swirling,
or your own text. The optional OLED cue uses up to 48 printable ASCII
characters. It appears on the bottom line of the DRS screen, centered if it
fits and scrolling if it does not. Weight, timer, and step target stay in
view. Brewer, grind, temperature, and longer brew notes are available under
**Preparation** in the browser and in recipe JSON, not on the scale. The
coffee amount shown there is the recipe dose, not a measurement.

**Use recipe** saves your edits in the browser and selects that version on
the idle scale. The picker lists **(original)** and **(edited)** separately
once you edit a preset. Using the original leaves the edited copy intact.
Changes to dose or brew steps go into the scale's one **Custom** slot; the
factory recipe stays unchanged. Preparation and notes stay in this browser.
**Use recipe** is disabled with a reason when the scale cannot activate it.
Only an unsaved draft also offers **Save in browser**. That keeps the edit on
this browser without activating it or replacing the scale's custom slot.

Using a recipe on the scale returns to the brew view without starting. Place the
dosed dripper and server on the scale, then select **Tare & start**. After
tare, the recipe waits for the first water before starting its countdown
and showing pace.
Older firmware still uses **Prepare recipe**, **Tare**, and **Start recipe**
when the scale shows `Square: Start`; follow its OLED for the recipe steps.

On `v3.1.18`, in **Settings > SofronioDRS > Brew**, choose free brewing, a built-in recipe,
or your saved custom recipe. While weighing with SofronioDRS active, hold
**Square** and **Circle** to open its menu directly. Select **Back** to return
to weighing. Tap **Circle** to navigate and **Square** to cycle the **Brew** row.
The **Custom** slot is the last recipe saved to the scale; select it again
after a reboot. To dose on the scale, place the empty dripper and server on
it, tap **Circle** to tare, and add coffee to the recipe's dose goal. Tap
**Square** once to tare the dosed setup and arm the recipe without WiFi.

The OLED counts **Add Coffee** as the first step and **Let Drain** as the
last. The bar is visible only while the dose or water is below its current
goal. On main, the bar tracks each pour from the previous water target
to the next. The weight and target labels stay cumulative.
**Let Drain** shows the step number without a bar; **Brew Complete**
shows the result without a bar or step number. Long OLED cues scroll in
the top line while the readings stay fixed.

When a pour has a pace target, it rises
from the previous cumulative goal to the current one over the intended
pouring time. At 4 s into a 50 g pour over 10 s, aim for 20 g, with 18-22 g
in range. The dashboard shows the band in color; the OLED shows `LOW`,
`OK`, or `HIGH`. During a pause, both displays keep the preceding pour's
cumulative target visible, including during a stir, swirl, press, or text cue.
If the timer advances at 47 of 50 g, add the remaining 3 g during the pause.
The countdown continues; only the next pour changes the target. Drawdown
keeps the final water target until you stop the brew.

**Tare & start** clears the previous live chart without deleting its saved
trace. The dashboard can show the scale's **Recipe plan** as a dashed line
from timer zero, separate from a recorded reference. The plan uses declared
times and pace targets; it does not invent a pour time for an untimed,
unpaced step or a duration for drawdown.
Finish after drawdown with **Stop** or **Square**. After stopping
or canceling, choose **Free**, **Practice**, or another **Recipe** directly.
Older firmware still requires **Exit extraction** before switching.

### Built-in recipes

On `main`, the three additional guides are **Kurasu Wave** (15 g / 250 g),
**Switch Hybrid** (20 g / 320 g) and **Chemex 3-Cup** (26 g / 390 g).
The dashboard lists the sources and preparation for each. The Switch
guide previews valve changes and allows two seconds to close the valve.
The following three guides are also available on the scale on `v3.1.18`.

Targets below are cumulative. The scale guides weight and timing; use the
original recipe for grind, water temperature, and pouring technique. It
does not detect swirling or the end of drawdown.

| On the scale | Coffee / water | Pour starts and targets | Manual steps and timing notes |
| --- | --- | --- | --- |
| **Hoffmann 1-Cup** ([James Hoffmann, Hario](https://www.hario-usa.com/blogs/recipes-and-more-from-friends/james-hoffmann-1-cup-v60-technique)) | 15 g / 250 g | `0:00` 50 g, `0:45` 100 g, `1:10` 150 g, `1:30` 200 g, `1:50` 250 g | Pour the bloom by `0:10` for the first swirl, and swirl again after the last pour at `2:00`. Expected drawdown around `3:00`. |
| **Kasuya 4:6** ([Tetsu Kasuya, Hario](https://www.hario-europe.com/blogs/hario-community/v60-ambassadors-tetsu-kasuya)) | 20 g / 300 mL | `0:00` 50 g, `0:45` 120 g, `1:30` 180 g, `2:10` 240 g, `2:40` 300 g | The scale uses 1 g per published mL as a brewing convention. Reach each target and hold until the next start; the source does not specify pour durations. Remove the dripper at `3:30`. |
| **Howell V60** ([George Howell Coffee, V60-02](https://georgehowellcoffee.com/pages/brew-guide-hario-v60)) | 26 g / 390 g | `0:00` 65 g, `0:30` 130 g, `1:00` 195 g, `1:30` 260 g, `2:00` 325 g, `2:30` 390 g | The preset uses 26 g within the published 25–28 g range. Pour for 15 s, then let it drain for 15 s between pours. Expected drawdown around `3:30`. |

## Recipe Ghosting

On tagged builds, in **Settings > Shot history**, choose **Use as dashboard reference** from the three-dot
**Shot actions** menu beside a pour-over shot.
In Pour-over this returns you to the dashboard. The dashboard shows the
reference as dashed lines and follows your next pour-over when its timer
starts, even if a saved shot was open. To compare two saved shots, tap a
different shot in history to open its trace. The weight
difference is shown only where the reference has samples around the current
time. It does not bridge gaps or extend past the recorded curve. The browser
selection lasts until you clear it or reload. Saved pour-overs can be
compared even when the scale is in Espresso mode, without changing its mode.
In Shot history, **Reference** marks the Ghost; **On chart** marks the
saved shot currently being viewed. **Back to live** on the chart returns
to the current brew without clearing the reference.

On guided firmware, **Shot actions > Use on OLED** loads a single reference on the
scale instead of a recipe. It is not needed for the live dashboard comparison.
It accepts a complete continuous trace with at least two usable
one-second checkpoints and no more than ten minutes of recorded time.
Start pour-over as usual (automatic or manual). The OLED shows the weight
difference where the reference covers the timer. The **Clear reference**
button on the history banner only clears the dashboard overlay; **Free
brewing** also stops the scale guidance. **Shot actions > Delete shot**
asks for confirmation before removing that shot from this browser.

**Shot actions > Edit as recipe** estimates pours and pauses from a complete Ghost and
opens a timed recipe draft. You can change the name, dose, targets, and
durations before saving. Opening the draft does not change the original
trace or the custom recipe on the scale.

## Reconnect after restart

Scale transfers require guided firmware. On `v3.1.17`, use the browser
editor and reference overlay without transferring a guide to the scale.

From the dashboard on a trusted local WiFi network, choose **Use recipe**,
**Use on OLED**, or **Free**. There is no confirmation step at the
scale. The dashboard reports when the scale has accepted the selection.
This changes guidance only; it does not tare, start a timer, or switch modes.

Reconnecting never changes the scale's selection. **Free** turns off the
active guide without deleting the saved recipe. An identical custom recipe
can be selected again without rewriting it.
**Restore OLED ghost from this browser** resends the last transferred Ghost only when you choose
it on the same idle scale in Free brewing. The Ghost stays in browser
storage; the scale keeps only a working copy in RAM. The built-in
recipes and the custom recipe remain selectable on the scale after a
restart. The recipe library and shot history stay in the browser.

## WebSocket additions

On updated firmware, the dashboard sends `drs brew start` to tare and arm a
brew, and `drs timer stop` to stop or cancel it. The device reports the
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
The firmware does not change the WebSocket rate to record a trace.

On guided builds, the existing `drs_guide` and `drs.guide` objects also
report the recipe `dose_g`, current `cue`, and optional `pace_g_s`.

## Compatibility

- Requires `webserver`, `websocket`, and `littlefs`.
- Supports `main`, `v3.2.0`, `v3.1.18`, and `v3.1.17`. On these refs, it can share a build with
  `pressensor`, `grind-by-weight`, `energy-menu`, and `default-web-apps`.
- Dashboard-controlled OLED guidance is built into standard 3.2.0 and
  works in custom builds with DRS on `main`, `v3.2.0` or `v3.1.18`. On `v3.1.17` the
  browser editor, history, and reference overlay still work; scale transfer
  is unavailable.
- Older guided builds still accept basic recipes. Mixed step timing, cues,
  and independent pouring times require updated guided firmware. Earlier
  recipes remain readable on both the updated scale and dashboard.
- Uses existing WiFi setup and standard Decent BLE and USB interfaces.
  `main` and `v3.2.0` support the optional [DRS BLE API](BLE.md).
- Stores dose defaults in the `hds-drs` NVS namespace. Guided firmware also
  stores one explicitly saved custom recipe. `main` and `v3.2.0` store the startup
  option and last completed selection. Missing settings use pour-over mode and doses
  of 16 g and 18 g. DRS adds no required keys
  to the base settings store.
- Earlier PR builds' shared `hds` entries are left untouched, not imported.
  Configure DRS once after updating from those builds.

## Validation status

Run the browser logic checks with:

```sh
node plugins/hds-drs/test_web.cjs
node plugins/hds-drs/test_recipes.cjs
node plugins/hds-drs/test_ghost.cjs
node plugins/hds-drs/test_flow_practice.cjs
node plugins/hds-drs/test_recorder_reconnect.cjs
```

The firmware includes host checks for extraction, recipe timing,
idle-only transfer, custom-recipe storage, integration handoff, and OLED
priority. The custom-build pipeline runs them with the plugin contract.
These checks do not replace testing the OLED and buttons on a scale.

## License

GPLv3. Extraction behavior is derived from SofronioDRS; see the repository
license and the DRS project for original provenance.
