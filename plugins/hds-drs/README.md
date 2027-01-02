# SofronioDRS

SofronioDRS guides you through a [pour-over](#brew-a-pour-over) or times
an [espresso shot](#make-espresso). Six recipes work right on the scale,
without a phone. The [WiFi and Bluetooth dashboards](#connect-a-dashboard)
each offer 60 pour-overs, six espresso profiles, live charts, sound cues
and history.

**Already using DRS?** From the idle weight display, hold **Circle + Square**
for half a second to open the [quick menu](#open-the-quick-menu). To return to
[HDS Setup](#open-hds-setup), start with the scale off.

**OpenScale 3.2.0** includes DRS in the standard firmware, off by default.
On older firmware, [update to the latest release](https://github.com/decentespresso/openscale/releases/latest)
and matching web apps via [Connections > WiFi Update](../../docs/wifi-ota.md#install-an-update).
For a custom build, select **SofronioDRS** in the builder.

## Open HDS Setup

Use HDS Setup to enable DRS or change scale settings. You don't need to
disable DRS to get back here. If the scale is on, disconnect any Bluetooth
app and double-tap **Circle** from the idle weight display to turn it off.

- **On battery:** Hold **Circle + Square** together to turn on the scale.
  Release when you see **HDS Setup**.
- **USB connected:** Wait for **Off** to disappear and release both buttons.
  Hold either button, press the other within one second, then hold both for
  half a second. This works even if the display is blank.

**Circle** moves to the next item. **Square** selects it.
Hold **Circle** for the previous item or **Square** to go back one level.

Choose **SofronioDRS > Enable DRS**. This opens the quick menu.
If you see **Recipes** instead of **Enable DRS**, DRS is already on.

![HDS Setup with SofronioDRS selected](guide/setup.png)
![SofronioDRS menu with Enable DRS selected](guide/enable.png)

Only one of SofronioDRS, Grind by Weight and Pressensor can run at a time.
If you see **Confirm Stop**, make sure the grinder has stopped before
switching.

## Open the quick menu

While weighing on battery or USB, hold **Circle + Square** for half a
second. Hold **Square** alone to go straight to recipe previews. During a
brew, these shortcuts open the [discard prompt](#stop-or-cancel) instead.

![DRS quick menu with Recipes, Pour over, Espresso, Settings and Exit](guide/quick.png)
![Settings with API set to WiFi, Startup set to Last used and DRS on](guide/settings.png)

**Exit** returns to weighing. If you entered from HDS Setup, the last
item is **Back** and returns to HDS Setup instead.

- **Settings > Startup** chooses what opens when you turn the scale on.
  **Last used** returns to the last completed recipe or brewing mode.
  Choose **Quick menu** to pick a method every time.
- **Settings > API** switches between WiFi (the default) and Bluetooth (BLE).
- **Settings > DRS** turns DRS off and returns to normal weighing.

## Brew a pour-over

Try **Hoffmann 1-Cup** with a V60, **15 g of coffee** and **250 g of water**.

1. Open **Recipes**. Tap **Circle** to browse, then **Square** to select
   **Hoffmann 1-Cup**. Selecting a recipe does not tare or start the timer.
2. Place the server, dripper and rinsed filter on the scale. Tap **Circle**
   to zero the weight. Add coffee until the display says **DOSE READY**.

![Hoffmann 1-Cup preview: 15 g coffee, 250 g water, five pours](guide/preview.png)
![DOSE READY at 15.0 g with the Square Start prompt](guide/dose.png)

3. Tap **Square** to zero the whole setup. Wait for **Bloom**, then pour.
   The timer starts when the scale detects water.
4. Pour to **50 g** in the first 10 seconds, swirl gently and wait. At
   **0:45**, pour to **100 g total**, not another 100 g. Follow the prompts
   to reach 150 g, 200 g and finally 250 g. Swirl again at **2:00**.

![Bloom: 30 g of 50 g poured, four seconds left, then swirl gently](guide/bloom.png)
![Second pour: 80 g at 0:54, six seconds left to reach 100 g](guide/pour.png)

5. At **LET DRAIN**, wait for the coffee to drain, then tap **Square**.
   The pours end at **2:00**. The **3:00** in the preview includes draining.
   On **BREW COMPLETE**, tap **Square** to weigh coffee for the same
   recipe again, or hold both buttons for the menu.

**Without a recipe:** Open **Pour over**, set **Dose** and **Ratio**, then
choose **Free brewing**. Tap **Square** with the coffee and brewer in place
and wait for **Pour to start**.

## Make espresso

1. Open **Espresso**. Set **Dose** and **Ratio**, check that **Target**
   is **On**, then choose **Use espresso**.
2. Put the empty cup on the scale and tap **Square**. When the display
   says **Wait for drop**, start the machine. The timer starts at the first drop.
3. With an **18 g** dose and a **1:2** ratio, **NEAR** appears at 34 g
   and **GOAL** at 36 g. **Stop the machine yourself.** DRS only records
   the shot.

![Espresso menu with an 18 g dose, 1:2 ratio and Target on](guide/espresso.png)
![Espresso goal reached at 36 g in 30 seconds](guide/goal.png)

## Stop or cancel

- **Before the first pour or drop:** Tap **Square** to cancel.
- **While brewing:** Tap **Square** or choose **Stop recording** on the
  dashboard to see the result. Disconnecting the dashboard does not stop
  the brew.
- **To discard:** Hold **Square** or both buttons. Choose **Keep brewing**
  or **Discard brew**. The timer keeps running until you decide.

## Connect a dashboard

While the scale is idle, choose **Settings > API** in the DRS quick menu.
Tap **Square** to switch, then exit the menu. Use one connection at a time.

- **WiFi:** [Connect the scale to WiFi](../../docs/wifi-ota.md#first-time-wifi-setup).
  On the same network, open [http://hds.local/apps/hds-drs/](http://hds.local/apps/hds-drs/).
  If `hds.local` doesn't work, replace it with the IP address shown under
  **HDS Setup > Connections > WiFi Status**.
- **BLE:** Open the [Bluetooth dashboard](https://decentespresso.github.io/openscale/sofroniodrs/)
  in Chrome or Edge on desktop, or Chrome on Android. Choose
  **Connect > Choose scale**. On a phone, tap the Bluetooth icon to connect.
  Choosing BLE hides the WiFi dashboard until you switch back.

On iPhone, use the WiFi dashboard in Safari. Bluetooth in Safari needs
a bridge such as [Beacio](https://apps.apple.com/gb/app/beacio/id6761301368),
which hasn't been verified on an iPhone with this release.

### Choose a recipe and follow the chart

In **Recipes**, search by brewer, coffee or amount. Try `Origami 18/280`
for Onyx Framily, `Z1 18/300` for [Dara](REFERENCE.md#orea-z1) or
`iced` for [iced brews](REFERENCE.md#iced-coffee). The two numbers are
coffee and hot water in grams. Tap a highlighted **Dose** to see other
sizes, or choose **Prepare** to review the pours.

**Load on scale** sends the plan without starting it.
**Start brew** sends the plan, tares the setup and waits for water.
Sending a recipe other than the six presets replaces the scale's single
**Custom** recipe.

<p>
  <img src="guide/recipes.png" width="320" alt="Hoffmann 1-Cup in the Bluetooth carousel with an adjustable 15 g dose and the Prepare button">
  <img src="guide/pour-dashboard.png" width="320" alt="Hoffmann 1-Cup at 0:54: 80 g poured, 20 g to go and flow on pace at 3.3 g/s">
</p>

*Try this example without a scale: open the Bluetooth dashboard and choose
**Connect > Simulator**. WiFi uses illustrated covers instead of photos.*

The green line shows weight and the blue line shows flow. Dashed lines
show the plan. At **0:54** in this example, you have **20 g** left to
pour in **6 seconds**. The scale counts dosing and draining as extra steps,
so the same pour is step **4/11** on the scale and **3/9** on the dashboard.

- **Sound:** Open **Settings > Sound & brew cues** or tap the bell.
  Enable **Step sounds** for pours and targets, and **Pour pace** for
  speed cues. Rising notes mean pour faster. Falling notes mean slow down.
  Recipes like **Kasuya 4:6** give start times but no pace.
- **Practice:** Choose **Pour-over > Practice**, set a flow and tolerance,
  then select **Start brew**. At 10 g/s, aim for 100 g after 10 seconds.
- **History:** Keep the dashboard open while brewing. Choose **Use Ghost**
  to compare against a saved brew. History stays in this browser at this
  address. Export brews you want to keep before clearing site data.

See the [reference](REFERENCE.md) for recipe editing, flow settings,
recordings, sources and developer notes.

Extraction behavior is derived from SofronioDRS. [GPLv3](../../LICENSE).
