# AI Build Notes

Read this when building, flashing, using serial tools, or touching PlatformIO configuration.

## Common Commands

Run commands from the repo root.

```sh
pio run -e esp32s3
pio run -e esp32s3 -t upload --upload-port <port>
pio run -e esp32s3 -t uploadfs --upload-port <port>
```

Firmware-only flashing does not update the on-device web apps. Install the matching LittleFS image for the standard dashboard and SofronioDRS.

## Environment Selection

For local verification, build only the environments affected by the change:

- Use `esp32s3` for changes limited to core firmware, weighing, or ADS communication, including an ADS1232 dependency-pin update.
- Stock `esp32s3` includes BLE Grind by Weight and SofronioDRS. `esp32s3-no-grinder` compiles the grinder out; `esp32s3-hds-drs` inherits that profile for targeted DRS validation.
- Add `esp32s3-custom` only for custom-build composition, patches, generated inputs, or shared feature-selection changes.

Do not add an environment merely because it exists. Changes limited to ADS1232 behavior or its dependency pin do not require the no-grinder or custom environments; those environments do not alter the weighing or ADS communication path.

### CI Build Selection

`tools/ci_build_plan.py` compares the PR base to the checked-out merge commit.
Both sides of a rename count. Use the minimal custom firmware for shared code
unless a selected component or plugin already compiles that code on the PR
commit. A patch for a stable tag does not test the PR's shared firmware.

| Change | Firmware or filesystem check |
| --- | --- |
| Core firmware, BLE, USB or toolchain | `esp32s3-custom` with no features or plugins |
| FreeRTOS placement rules or build hook | Stock, Energy Menu and the minimal custom build |
| Wi-Fi, webserver, WebSocket, mDNS or OTA | Normal release configuration (`esp32s3`) |
| Energy Menu files or SDK defaults | `esp32s3-energy-menu` and energy regressions |
| Built-in DRS headers | Stock firmware and DRS dashboard tests |
| Grinder implementation or selector | Wi-Fi-free grinder custom build |
| Custom builder or selection logic | Minimal custom build |
| Plugin patch or manifest | Affected plugin environments; see `AI_PLUGIN_NOTES.md` |
| Plugin web assets | Changed LittleFS selections, no firmware compile |
| Shared asset compression or filesystem checker | All LittleFS selections, no firmware compile |
| Documentation or hosted UI only | Host checks, no firmware compile |

Mixed changes select the affected components together. The firmware workflow
runs the Python and Worker suites once. Native tests cover firmware and
native-test changes. Layout checks use the pinned U8g2 library without needing
a stock firmware build. Pushes to `main` retain the normal stock snapshot.
Only release preflight requests the full compatibility matrix.
Check the selection rules with `python tools/test_ci_build_plan.py`.

Webapp PRs stage and gzip the selected files using the production hooks, then
pack, remount and read them back with `littlefs-python` on the host. This
avoids setting up the ESP32 SDK for dashboard assets. The partition size comes
from the configured CSV. When changing the platform pin, check the image
settings against pioarduino's `build_fs_image`. To test every selection locally
use `python tools/verify_changed_webapps.py --host --all` with the library
version pinned in `nightly.yml`. Release preflight runs `--all` without
`--host` to build the actual images with PlatformIO.

## PlatformIO Details

- `platformio.ini` uses `.pio.nosync` as the workspace directory.
- PlatformIO Core is pinned by `requirements-platformio.txt`; install it with `python -m pip install --requirement requirements-platformio.txt` before running PlatformIO.
- `platformio.ini` pins the pioarduino platform URL and every `lib_deps` entry to an explicit registry version or git commit. Treat `platformio.ini` and `requirements-platformio.txt` as pinned dependency inputs, not optional setup files.
- Use separate `PLATFORMIO_CORE_DIR` values for stock Arduino and pioarduino HybridCompile builds. HybridCompile can replace SDK archives in a shared core. If stock linking then fails on `__wrap_log_printf` or `__atomic_fetch_add_4`, rebuild with a stock SDK in a separate core rather than changing the linker flags.
- CI records the PlatformIO version and `pio pkg list -e <environment>` in `dependencies.txt` for release and nightly dependency inventories.
- Every PlatformIO build validates the repository OTA public keys and regenerates `.pio.nosync/generated/include/ota_public_key.h`.
- Firmware builds require OpenSSL through `OPENSSL`, `PATH`, or Git for Windows with `git.exe` on `PATH`; clean targets do not.
- `tools/stage_stock_assets.py` stages the default apps, SofronioDRS WiFi dashboard and launcher registry in `.pio.nosync/stock-data` for standard filesystem builds. Custom profiles use their own selection and `.pio.nosync/custom-data`. Neither profile should write gzip files into the source assets.
- `gzip_web_assets.py` generates deterministic `.gz` siblings before LittleFS image builds.
- `git_rev_macro.py` requires a Git checkout and injects `GIT_REV`. Explicit `HDS_FIRMWARE_VERSION` overrides retain the release/custom identity; ordinary builds retain the version in `include/config.h`.
- `CONFIG_ASYNC_TCP_RUNNING_CORE=1` pins AsyncTCP to core 1, and `CONFIG_ASYNC_TCP_STACK_SIZE=8192` gives the AsyncTCP task an 8 KiB stack.
- `ELEGANTOTA_USE_ASYNC_WEBSERVER=1` is set; `ElegantOTA.loop()` runs in `loop()`.
- PlatformIO applies the browser checksum and restart-message backport to the pinned [ElegantOTA 3.1.7 portal](https://github.com/ayushsharma82/ElegantOTA/tree/3.1.7) in each environment's project-local library directory. It verifies the upstream HTML before patching and does not modify the shared package cache.
- `include/hds_features.h` keeps the normal `esp32s3` feature defaults. `esp32s3-custom` reads `custom-build.json` through `tools/configure_custom_build.py` and stages generated headers and filesystem data under `.pio.nosync`.
- The generated `custom_ota_public_key.h` also carries the combination hash. Include it for Menu About in custom builds without Pull OTA, including the minimal build. This does not enable OTA or WiFi.
- `tools/build_custom_firmware.py` resolves an allowed firmware ref to an exact commit, verifies the exact trusted builder commit, builds in a temporary checkout, applies plugin dependencies before dependents, and publishes firmware, LittleFS, dependency, and provenance artifacts only after the full build succeeds. It injects the trusted builder's custom configurator and version generator into the source checkout and rejects source revisions without the compatible `esp32s3-custom` hooks.
- `tools/build_custom_firmware.py --verify-plugin-environment esp32s3-<plugin-id>` applies one selected target plugin and its dependencies in an isolated checkout, runs its matching contract scripts, and builds its dedicated validation environment without publishing artifacts.
- Custom builds inject a version ending in `-custom`. A stable tag such as `v3.1.14` reports `3.1.14-custom`; `main` appends `-main-custom` to the version declared in `include/config.h`, distinguishing development builds in saved builds and the About menu.
- The builder checks the exact version and source revision in the final `firmware.bin` after `buildfs` and before packaging or signing. A mismatch fails the build rather than publishing inconsistent metadata.
- Saved builds show the original `firmware_ref` and `base_source` commit beside the version. Menu About shows `GIT_REV` and the combination prefix on separate lines. The combination hash is not a source SHA; do not derive an old build's provenance from the current catalog. Follow the Version Identity Gate in `docs/AI_RELEASE_NOTES.md` for release validation.
- Custom feature lists are exact. An empty list builds BLE/USB-only firmware; Pull OTA is enabled only when `pull-ota` is selected.
- WiFi-only custom builds include `webserver` and use the shared embedded setup page and verified setup endpoints without LittleFS.
- `HDS_FEATURE_LITTLEFS` controls runtime filesystem mounting and web assets. Pull OTA retains its staged `littlefs.bin` transaction independently of that runtime feature.
- `check_platform_freshness.py` compares the explicit pioarduino pin with the latest stable release as an advisory pre-build check. It never fails offline builds; set `HDS_SKIP_PLATFORM_CHECK=1` only when the check should be skipped deliberately.
- `.gitattributes` enforces LF line endings repo-wide.

### FreeRTOS Code Placement

`freertos_startup.lf` places only scheduler startup, timer setup and task
creation code in flash. Creating a task can also happen after boot, for
example when starting OTA. Switching tasks, handling ticks and passing
messages stay in IRAM. Task stacks and queue data do not move.

HybridCompile caches the generated linker script with the SDK.
`tools/freertos_sdk.py` includes the fragment digest in the SDK cache key.
`tools/freertos_placement.py` registers the check after PlatformIO defines
the application target, so the check also runs on incremental relinks.
HybridCompile links a temporary SDK program under the same name as the
application. Both the placement check and stripping skip that SDK pass
(`ARDUINO_LIB_COMPILE_FLAG=Build`). On the application link, the placement
check reads the symbols first and removes a rejected ELF so SCons cannot
reuse it on a retry. The custom builder then strips the verified ELF
before image generation. Direct PlatformIO builds retain their symbols.

If placement is incorrect, rebuild in a fresh isolated core. On an SDK update,
review the mappings against ESP-IDF's FreeRTOS linker fragments and compare
`_heap_start` in matched link maps, not just PlatformIO's static RAM figure.

### Windows Energy-Menu Builds

Before a fresh PM-capable build, constrain the nested pioarduino Core:

```powershell
$env:UV_CONSTRAINT = Join-Path $PWD 'constraints-pioarduino.txt'
```

On Linux/macOS use `export UV_CONSTRAINT="$PWD/constraints-pioarduino.txt"`.
The SDK builder installs its own Core into the selected core directory's
`penv`. Version 6.2.0 switches SCons to 4.11.1 during the nested Arduino build,
conflicting with this platform's SCons 4.8.1. The constraint keeps that Core
at 6.1.19 without changing the firmware or disabling size checks. CI applies
it to stock, Energy Menu, and custom builds. The stock 80 MHz profile also
uses the custom-SDK builder. Constraints do not downgrade an already installed
Core; use a fresh ignored local core directory in that case.

The PM-capable energy-menu environments compile ESP-IDF libraries. Use a
short physical worktree path, such as `D:\w180`, with its ignored local
`.pio-core` directory. Set `PLATFORMIO_BUILD_DIR` to `D:\w180\build` for
that build. Long paths can exceed Windows command-line limits during
linker-script generation. A `subst` alias is not sufficient: CMake resolves
the physical path while other build steps keep the alias, which can break
generated certificate source paths. Do not change the firmware or dependency
pins to work around these path errors.

Keep normal and custom-SDK builds in separate core directories. The custom
builder rewrites the installed framework; switching variants in one core
can leave mismatched headers and libraries. For example, use `.pio-core` for
the energy-menu build and `build\normal-core` for the normal build, setting
`PLATFORMIO_CORE_DIR` per invocation. Both directories are ignored.

## Enabling a Stable Custom Base

The builder derives tagged versions from the tag rather than the source header. `v3.1.14` produces `3.1.14-custom`; `v3.1.14-preview.3` produces `3.1.14-preview.3-custom`. Custom preview builds have their own signed manifests and combination hashes. The non-custom preview.3 release has no signed rollback manifest; official preview.4 has signed firmware/LittleFS recovery assets.

A complete stable release advances the base version in `include/config.h` before
freezing its candidate. The `3.2.0` release uses `3.2.0-main-custom` for
main custom builds and `3.2.0-custom` for builds from the release tag.
Tagging does not update the header. Keep workflow version injection and regenerate
affected catalogs after the base-version edit. See the completion requirements in
`docs/AI_RELEASE_NOTES.md`; do not leave the old main version as the finished
release state.

The public catalog defaults to `v3.2.0`, retains `v3.1.18`, `v3.1.17`, `v3.1.16`, `v3.1.15` and `v3.1.14`, and offers `main` for testing. `BROWSER_FIRMWARE_REFS` in `tools/configure_custom_build.py` controls the public catalog independently of backend source support. `selectableFirmwareRefs()` in `docs/custom-build/selection.mjs` excludes previews from the selector and URL selections. Main build requests, including retries, require confirmation. Backend catalogs and the Worker allow-list retain preview compatibility; hiding a source in the browser does not delete saved builds or recovery assets. Main builds still consume the shared build quota.

Change the public default only after the real tag exists, backend support is
merged, the release is published, and hosted-service readiness is verified.

Stable source support requires matching `FIRMWARE_REFS`, plugin manifests, generated catalogs, and Worker `ALLOWED_FIRMWARE_REFS`. Deploy the stable-default configurator only after the real tag exists, the trusted builder can build it, and Worker support is deployed. Before tagging, CI may use a temporary local tag in its disposable checkout and must pass the resolved commit explicitly when compiling. See `docs/custom-build/operations.md` for service deployment and `docs/AI_RELEASE_NOTES.md` for release authorization.

## Focused Checks

Run the checks that cover the build inputs and generated filesystem assets:

```sh
python tools/test_ai_docs_contract.py
python tools/test_mdns_name_contract.py
python tools/test_gzip_web_assets.py
python tools/test_plugin_catalog.py
python tools/test_custom_build_execution.py
python tools/test_plugin_ci_contract.py
python tools/test_release_workflow_contract.py
pio run -e esp32s3
pio run -e esp32s3 -t buildfs
```

## Serial Capture

```sh
python tools/serial_tap.py <port> --baud 115200
```

`serial_tap.py` uses POSIX `termios` and is not available on Windows.

If PlatformIO monitoring is unavailable, pySerial provides a fallback:

```sh
python -m serial.tools.miniterm <port> 115200
```

Opening a serial terminal may toggle DTR or RTS and reset the device.

## Device Discovery

The scale advertises `<name>.local` and `_decentscale._tcp` with `path=/snapshot`, `proto=ws`, `model=hds`, `name=<name>`, and firmware metadata. `<name>` is the stored device name from the NVS `wifi` namespace, default `hds`, validated by `include/mdns_name.h` and settable through `POST /setup/name`. The DNS-SD instance name is `Half Decent Scale` at the default and `Half Decent Scale (<name>)` otherwise. A rename only takes effect after the restart the endpoint queues, because `WiFi.setHostname()` is read before association.

The mDNS responder can suffix a colliding hostname. The WiFi worker snapshots
that effective name with `mdns_hostname_get()`; setup origin checks accept the
configured name, current effective name, or current IP while retaining the
matching HTTP Origin and cross-site checks. A failed lookup clears the effective
alias. Run `python tools/test_wifi_origin_runtime.py` after changing this path.

`stopWifi()` withdraws the registration through `MDNS.end()` before the radio goes down. That call is what emits the DNS-SD goodbye, and every deliberate teardown -- remote or USB reset, rename and wifi-setup reboots, deep sleep -- routes through it. Skipping it leaves the instance in resolver caches for the PTR TTL (75 min by convention against 2 min for SRV/A), which browses as a service that never resolves. Withdrawal is best effort: the goodbye is one unacknowledged multicast, and crashes, flat batteries, and unplugs send nothing.

If no WiFi credentials are stored, `setupAP()` in `src/wifi_setup.cpp` starts provisioning mode. `README.md` contains the user-facing connection details.

`POST /setup/wifi` queues a direct connection test and returns HTTP 202 with `operation_id` and `restarting:false`; it no longer restarts the scale. `GET /setup/wifi/status` reports the matching result without a password. `POST /setup/wifi/scan` starts a bounded asynchronous scan; `GET /setup/wifi/scan` returns up to twenty deduplicated networks. Both web pages load the firmware-served `/setup/wifi.js` and `/setup/wifi.css`, including WiFi-only builds without LittleFS. Run `pio test -e native` and `python tools/test_wifi_setup_contract.py` when changing this flow.

The dashboard plugin also supports older firmware such as `v3.1.14`, which has no firmware-served WiFi script or scan/status endpoints. Its static `shared/wifi-legacy.js` and CSS fallback retain manual Connect, password visibility, and reset confirmation. The legacy endpoint returns an empty HTTP 200 and restarts after saving; the dashboard does not claim a verified connection. The firmware script marks the form to prevent the fallback from adding duplicate handlers on newer firmware. An OLED reset cancels a running connection test only after credential clearing succeeds; a failed reset leaves the test intact. Run `python tools/test_wifi_setup_runtime.py` and `node tools/test_wifi_setup_ui.cjs` for these paths.

WiFi-only custom builds retain `webserver` to use the same verified setup endpoints without LittleFS. The previous socket-based setup server is removed.

Both current setup pages hide the complete network-search controls and block their scan handler whenever status reports `access_point:true`, including AP+STA. Manual SSID/password entry remains available. Search is restored in STA-only mode. This avoids exposing a scan that can interrupt a phone's setup AP connection; it does not change the scan API or guarantee AP radio continuity during connection tests. Run `node tools/test_wifi_setup_ui.cjs` for AP, AP+STA, manual-entry/retry, and STA scan regressions.

Current setup pages pin the device identity from the first status response before enabling mutation controls. WiFi changes, resets, scans, and renames send `X-HDS-Device-ID`; firmware rejects mismatched identities before changing state. The header remains optional for existing direct API clients. Status, accepted replies, and scan results must retain the pinned identity. Candidate and recovery connections observed at or after the 20-second deadline cannot override the timeout. Disconnects or renewed DHCP generations invalidate stability checks, and failed credential resets retain recovery AP retry timing.

Different-network changes in both current setup pages request `test_only:true`. The scale verifies the candidate without writing credentials, records its tested IP, and returns to the saved network or the original provisioning/recovery AP. An AP-origin test keeps the existing setup AP active in AP+STA mode; returning to AP-only does not recreate it. Failure also stays on that AP rather than trying unavailable saved credentials. The browser stays on the original network and polls for the pinned device and operation. Only a matching `ready` result exposes the new-address link. After displaying the successful test result, the browser acknowledges it through the guarded `POST /setup/wifi/activate`; the scale then joins the candidate again in STA-only mode, verifies stability, and saves credentials only on final success. Final failure restores the original settings and network. An unacknowledged test expires after two minutes on the original network without saving; reset, stop, or another operation invalidates it. Direct API requests without `test_only` and same-network browser changes retain the original one-stage flow. OTA remains excluded while either connection stage is active.

Pressing Connect immediately opens a progress dialog with a spinner and live status. The verified destination link changes that same dialog to network-change instructions only when clicked; navigation never starts automatically. A failed result offers Retry and Close. Retry returns to the password field without resubmitting or retaining the cleared password. Continue closes the dialog and navigates the same browser page after the user joins the new network. The dialog offers IP address (selected by default and prefilled from the successful test) or the validated mDNS hostname, without claiming that the browser can resolve it. Hostname is disabled when the firmware does not advertise a valid name. DHCP may change the tested IP on the second association; the IP field remains editable to match the current address shown on the scale. Reset defaults to the known provisioning IP. Closing a progress dialog, Check later, or Escape does not cancel the operation. Reset keeps its separate Check connection link for the known provisioning network. Reconnect URLs carry the pinned device identity and operation ID, never credentials. `/setup/wifi/continue` rejects wrong devices and stale or invalid operation IDs before redirecting to `/` with that context intact. The destination checks the matching final result and scrolls it into view, retaining the dashboard when LittleFS is available and the embedded page otherwise. A successful connection test is not presented as a completed, saved switch. Returning to the original network can itself fail or receive a different IP; contact loss never proves success or triggers navigation. Legacy stable firmware keeps its separate save-and-restart flow. Run `python tools/test_wifi_setup_runtime.py`, `python tools/test_wifi_reconnect_runtime.py`, and `node tools/test_wifi_reconnect_ui.cjs` for worker, redirect, and browser regressions; `node tools/test_wifi_reconnect_ui.cjs --popup-only` runs the focused progress/result dialog check.
