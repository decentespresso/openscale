# HDS WiFi OTA Updates

Use the scale's WiFi connection to install a signed HDS firmware release without a USB cable.

## Requirements

- The installed firmware must include the `WiFi Update` menu.
- The scale must have saved credentials for a WiFi network with internet access.
- Keep the scale on reliable USB power until the update finishes.
- Production WiFi OTA releases start at `v3.1.13`.

Older firmware without the `WiFi Update` menu needs one USB update before it can use WiFi OTA.

To open the HDS setup menu, turn on the scale while holding both the circle and square buttons.

In 3.1.14 and later, WiFi entries are under `Connections`. On 3.1.13, use `WiFi Settings` instead. See the [latest published stable release](https://github.com/decentespresso/openscale/releases/latest). Draft and preview assets are not production updates.

Release acceptance verified the production update from official 3.1.15 to 3.1.16
on a compatible legacy-board scale, including both image hashes, saved network,
and protected settings. See the [delivery checkpoint](release-3.1.16-preparation.md#current-delivery).

## First-Time WiFi Setup

Skip this section if the scale already connects to your WiFi network.

1. Open `Connections` on the scale and enable `WiFi` (or `WiFi Settings > WiFi On` on older firmware).
2. Exit setup and let the scale restart.
3. Connect a phone or computer to the `DecentScale` access point with password `12345678`.
4. Open [http://hds.local](http://hds.local) or `http://192.168.1.1`.
5. Enter the home WiFi credentials. On 3.1.14, saving restarts the scale. On 3.1.15 and later, follow the connection-test result and Open scale link, join the chosen network, then select Continue to confirm the same scale and saved settings.

On 3.1.16, leading or trailing spaces in a manually entered network name or
password prompt for Keep spaces, Remove spaces, or Cancel before testing.
Keep spaces preserves the entered values. Network search stays hidden while
the setup access point is active, so enter the network name manually there.

## Install An Update

1. Keep the scale connected to USB power.
2. Open the HDS setup menu.
3. Open `Connections` (`WiFi Settings` on 3.1.13).
4. Select `WiFi Update`.
5. Wait while the scale connects to WiFi and checks the signed release catalog.
6. On `Install version`, press the circle button to move through the available versions.
7. Press the square button to select a version.
8. Check the displayed current and selected versions.
9. Hold the square button until the download starts.
10. Leave the scale powered until it reports completion and returns to the normal weight display.

Hold the circle button to cancel from the version list. The selection and confirmation screens also cancel if left idle.

The catalog may include a compatible older release. Check the version before confirming if you do not want to downgrade.

The 3.1.16 updater excludes legacy targets whose firmware cannot recover this
installation safely. Do not force a hidden target through a firmware-only
upload. Use a complete compatible USB release when changing to an older
firmware/filesystem layout, and preserve calibration and saved settings.

## What To Expect

The scale downloads only releases that match its hardware and firmware rules. It verifies the signed manifest, HTTPS connection, download URL, file size, and SHA-256 hash before installing anything.

Production releases update both firmware and the built-in web apps:

1. The scale installs the firmware and restarts.
2. The new firmware shows `Updating web UI` and installs the filesystem.
3. The scale verifies the filesystem and restarts again.
4. The normal weight display returns when the update is complete.

Two restarts are normal. Do not disconnect power while the display shows `Firmware`, `Updating web UI`, or `LittleFS` progress.

If no compatible update or downgrade is available, the scale shows `Newest stable` with the installed version.

`No newer stable` can appear before the version list when only a same-version conversion or an older release is available. Check the list before deciding whether to install.

## Retry A Failed Update

If the firmware download fails, the scale keeps running the installed firmware. Check the message on the display, restore WiFi or internet access, and start `WiFi Update` again.

Filesystem attempts are bounded, not retried indefinitely. With recovery assets available, the scale attempts the target filesystem at most twice and rolls back on failure. If a write began, the previous firmware gets one attempt to restore its matching filesystem.

Firmware with 3.1.14 recovery support can pause a failed transaction and continue without the web apps. The embedded WiFi setup page and `WiFi Update`/`Custom Build` menus remain available. Restore network access and reinstall through the appropriate menu; same-version repair is allowed. Do not treat the missing web apps or a failed install status as success. Older rollback firmware may stop at `UPDATE ERROR` and need USB recovery.

### Preview And Custom Sources

Official 3.1.13 supports the production update path to 3.1.14. A non-custom preview.3 installation has no matching signed recovery assets and needs USB to reach the new recovery implementation. Preview.4 has signed recovery assets and can select stable 3.1.14. Hosted custom builds use their own immutable signed recovery manifests; keep those assets available. Newer firmware may use signed forward recovery when no source assets exist, but older installed firmware cannot gain that capability before updating.

`WiFi Update` installs official firmware, not a selected custom feature set. Use `Connections > Custom Build` for an assigned custom build. A build without `pull-ota` has no signed WiFi update menu; use USB for a complete firmware-and-filesystem release update.

Custom-to-official conversion at the same numeric version requires firmware containing the same-version selection fix and a valid embedded custom combination hash. Earlier custom firmware needs USB or a newly assigned custom build containing that fix first. Official-to-custom and custom-to-custom updates compare the full combination identity, not only the numeric version.

## Upload App Files From a Browser

Firmware and app files are separate uploads. Versions 3.1.14 through 3.1.18 reject browser uploads of app files. The new flow requires firmware with both ElegantOTA and LittleFS enabled.

1. Open `http://hds.local/update` (or use the scale's IP address). Choose **App files (littlefs.bin)** and select the image for your build. A local `pio run -e esp32s3 -t buildfs` image is also accepted. Use only files and networks you trust: this manual upload is unsigned.
2. Confirm replacement in the browser. Check that the six characters match the code on the scale. Hold Square for one second to approve, or press Circle to cancel before writing.
3. Keep the scale powered until it restarts. Reopen the dashboard to check the apps.

**There is no undo.** The scale has one copy of the app files. If the connection drops during writing, wait for the scale to restart (up to 30 seconds after the last block). Incomplete files stay disabled. Return to `/update` and upload a known-good image, reinstall through a signed update menu if available, or use USB. A successful upload checks the transfer and that the filesystem opens, not whether the apps are compatible with the firmware.

## Display Messages

| Display | Meaning | What to do |
| --- | --- | --- |
| `No saved WiFi` | The scale has no saved network credentials | Complete first-time WiFi setup |
| `WiFi failed` | The saved network did not connect in time | Check the access point and try again |
| `Clock failed` | The scale could not establish the time required for TLS | Check internet access and try again |
| `Signature failed` | The release catalog or signature could not be downloaded or verified | Try again later; do not bypass this check |
| `Manifest invalid` | No valid release catalog could be parsed | Try again later |
| `Download failed` | A release file could not be downloaded | Check internet access and try again |
| `Size mismatch` or `Hash mismatch` | The downloaded file did not match the signed manifest | Try again later; do not install files manually from that download |
| `Update cancelled` | A button hold or screen timeout cancelled selection | Start `WiFi Update` again |
| `FS verify failed` | The web UI filesystem did not verify after writing | Keep power and WiFi available, then retry |
| `Newest stable` | No other compatible stable version is available | No action is needed |
| `No newer stable` | Only a same-version conversion or downgrade is available | Check the version list before installing |

## Troubleshooting

### WiFi Update Is Missing

Install a firmware version that includes WiFi OTA over USB first. WiFi OTA cannot be added to older firmware without flashing that firmware once.

### The Scale Cannot Connect

Open `WiFi Status` and confirm the saved network. On 3.1.15 and later, use the embedded WiFi setup page to test changed credentials before saving them. Use `Reset WiFi` only when you intend to clear the saved network; it opens `DecentScale` setup and leaves other settings intact.

The scale must reach GitHub over HTTPS. A local-only network, captive portal, DNS block, or firewall can prevent the update.

### The Web Interface Looks Outdated

Wait for the second restart. The firmware restart happens before the built-in web apps are updated. After completion, reload `hds.local`; the server asks browsers not to reuse stale app files.

### The Scale Restarts Into The Previous Firmware

The new firmware did not pass its startup validation and the device rolled back. Keep the scale powered and update over USB before retrying WiFi OTA.

## Security

HDS accepts only manifests signed by the release key embedded in the firmware. It also validates GitHub HTTPS certificates and release asset hashes. Treat `Signature failed`, `Manifest invalid`, and hash errors as failed updates. Do not work around them with an unsigned file or an insecure connection.
