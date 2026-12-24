# AI OTA Notes

Read this for WiFi OTA, signed manifests, release-asset policy, rollback, and
release-picker behavior. For end-to-end release preparation and the
AI-documentation audit, read `docs/AI_RELEASE_NOTES.md`.

## Policy

- Production WiFi pull OTA starts at `v3.1.13`.
- A signed `v3.1.12` manifest may exist for bootstrapping tests, but production picker code must not offer it.
- Signed manifests are mandatory. The device has no unsigned fallback.
- Never use `setInsecure`.
- Keep HTTPS CA validation, GitHub release asset URL allowlisting, exact size checks, and SHA-256 verification.
- Do not add a production option to skip `littlefs.bin`.
- Keep signing with Key 1 until firmware containing all three public keys has rolled out.
- Firmware predating the three-key migration cannot recover with Key 2 or Key 3 if the Key 1 private key is lost.
- Keep a lost private key's public key in firmware unless the key was compromised.
- Custom OTA trusts two separate public-key slots. Key 1 signs through
  `HDS_CUSTOM_OTA_SIGNING_KEY_PEM`; Key 2 is the offline rotation reserve.
- Custom OTA assignments contain only a canonical combination hash, never an asset URL.

## Custom Fleet OTA

Opening the Custom Build menu performs one authenticated device check-in. Custom firmware reports
the normalized compile-time `HDS_CUSTOM_BUILD_COMBINATION_HASH`; official firmware reports null.
The response contains only linking state, one desired combination, and its canonical build state.
Once pending filesystem state is saved, paired scales report the target combination as installing
before streaming custom firmware, or failed if streaming fails. These reports never claim the
target is already installed. The browser shows Installing only for the currently assigned target
and shows Status unconfirmed after 15 minutes without completion. Old firmware remains compatible
but cannot report installation start. Deploy the Worker changes before firmware using these fields.
After verifying the installed filesystem and accepting the running firmware, the OTA completion
path clears its pending transaction, reports the current identity again, and reboots.
Only previously paired devices report; up to three attempts are made without initiating another
installation. A service outage does not roll back a verified installation. If all attempts fail,
opening Custom Build later refreshes the report.

Fresh devices start pairing from Custom Build. Once a pair code has been registered
(`ota_custom/pair_init`), Connections exposes a separate Relink entry. Relink requires
an explicit held-button confirmation and uses the same paused OTA task as Custom Build.
Custom Build status screens dismiss with Square and never start relinking. Circle
cancels the installation prompt instead of relinking. Menu visibility reads the existing
NVS marker on Connections entry or navigation, not on each display frame.

Validate the full desired hash before comparing it with the local compile-time hash. An exact match
must return before custom manifest or signature retrieval, asset download, pending LittleFS state,
or reboot scheduling. The Worker copy of `installed_combination` is telemetry and must never drive
this decision.

Official-to-custom and custom-to-custom assignments may share the running
firmware's numeric version. Only the full combination identity determines
whether the assigned custom build is already installed. Check the assigned
target's signed `min_from` and the minimum install version before confirmation
or installation, including unattended updates. Do not filter the installed
build's rollback manifest as if it were a new target.

Fleet build references, scale lists, bulk assignment, and deployment history stay in the
Worker/browser. Firmware must not fetch a fleet build list, add fleet-sized collections, persist a
short hash, add background check-ins, or increase `HDS_OTA_TASK_STACK_BYTES` without measurement.
OLED identity uses an uppercase 8-character prefix for display only.
About also shows the installed custom combination as `Build: XXXXXXXX`, without
network access. Official firmware keeps the version, date, and Git revision display.
The reserved remote OTA target `0.0.0` starts the assigned custom build unattended;
the menu retains its local install confirmation. Remote requests never initiate pairing.
When installing an official release from custom firmware, the rollback manifest must
come from the installed full combination hash and pass custom signature verification.
Both remote and interactive release installs retain that hash in the LittleFS rollback
transaction. Official firmware continues to resolve its rollback manifest by version.

## Release Assets

### Custom Build Retention

The Worker uses one hourly Cron Trigger for bounded R2 inventory and retention work.
`FREE_TIER_GUARDS=true` enables a serialized R2 operation budget in the existing SQLite
Durable Object: 10,000 budgeted operations per UTC day, 100,000 writes/list operations
and 250,000 reads per calendar month. Reservations and protection updates also consume
this conservative operation allowance. Failures stop before the R2 operation.
The service reserves 12 MiB per new build before dispatch, caps total inventory plus
reservations at 4,000,000,000 bytes, and rejects cumulative partial uploads above 12 MiB.
Reservations are not refunded on build failure or smaller retries.

Inventory processes at most 100 objects per invocation and blocks new reservations
until complete. Existing objects are permanently protected. Retention examines at
most 10 records per invocation. Only reserved main builds at least 30 days old,
never served or referenced, and not queued/building are candidates. Reads of build
artifacts, Fleet references/assignments, and installed-hash check-ins permanently
protect their identities, including potential rollback assets and USB downloads.
This deliberately retains more than the currently installed build: firmware does
not report its complete rollback-slot history. Stable and unknown refs are never
automatically removed.

`RETENTION_DRY_RUN=true` is the deployment default: candidates are logged, not deleted.
Live mode requires an explicit change to false after reviewing the inventory/report.
Deletion first expires the identity transactionally, blocking racing reads/uploads,
then removes its seven objects and releases the reservation once. Failed deletions
are retried. Expired identities must not be rebuilt in place.

These are service-local safeguards, not an account-wide billing lock. Other Workers,
direct R2 clients, earlier usage and administrative operations are outside these counters.
Recheck Cloudflare account usage before enabling guards on another account or adding
other workloads. Workers and SQLite Durable Objects also retain their platform free
limits; no paid plan or R2 Infrequent Access transition is enabled by this feature.

Release builds publish WiFi OTA assets at the GitHub Release root:

- `firmware.bin`
- `littlefs.bin`
- `manifest.json`
- `manifest.sig`

The release workflow creates draft releases, uploads binary assets first, then uploads `manifest.sig` and `manifest.json`. Before publication it downloads the draft assets, verifies the manifest signature and exact prepared metadata, checks firmware and LittleFS sizes and SHA-256 hashes, and compares both images against build outputs. The USB ZIP must contain exactly the firmware, bootloader, partitions, and LittleFS images from that build. Download or verification failure leaves the release unpublished as a draft.

Preview and RC tags (`vX.Y.Z-preview.N` and `vX.Y.Z-rc.N`) use the same signed asset publication flow but are marked prerelease and never latest. Their top-level manifests preserve the full version for recovery; they are excluded from the stable catalog and update picker.

`HDS_OTA_RELEASE_RECOVERY_VERSION 1` in `include/pull_ota_version.h` declares full-version preview/RC recovery lookup and exact manifest identity matching. The release workflow requires this capability for prerelease tags; `tools/test_pull_ota_contract.py` checks the marker and its behavioral contract. A change to that contract requires reviewing the capability version and workflow gate together.

Official releases and custom builds embed both committed custom OTA public keys. Custom builds publish
`firmware.bin`, `littlefs.bin`, `ota-manifest.sig`, and `ota-manifest.json` under the immutable
R2 combination-hash prefix. The custom manifest is accepted only when its separate signature,
combination hash, fixed Worker asset prefix, hardware compatibility, sizes, and SHA-256 hashes all
validate.

Catalog manifests merge the previous latest stable signed manifest, dedupe by model, PCB, version, chip, and environment, sort newest to oldest, and keep the latest 10 production entries at `v3.1.13+`. Generated JSON is compact and limited to 16 KiB.

Release preparation requires the automatically selected previous stable catalog and its valid signature. Downloads get three attempts, five seconds apart, with partial files removed before each attempt. Retrieval or verification failure aborts the release. The explicit `bootstrap_catalog` workflow input permits an empty release history only; it never bypasses a failed download or signature check for an existing stable release.

The selected previous tag must also match the operator's `previous_tag` input.
Preparation verifies the previous catalog identity and preserved compatible history,
then stops at a signed draft. A separate `publish-release.yml` dispatch verifies
the approved evidence digest, successful preparation run, and unchanged assets
before publication. Neither publication nor approval rebuilds firmware.

When the installed release has aged out of the latest catalog, firmware fetches that release's own signed manifest using both supported tag forms. It accepts only the compatible top-level release entry with the exact installed version and required LittleFS metadata. Firmware rollback remains local in the other app slot; this fallback supplies the signed asset metadata needed to restore the single shared LittleFS partition.

Recovery lookup preserves preview/RC suffixes and must not substitute stable assets with the same numeric version. A hosted custom build, including one based on `main`, instead uses its embedded combination hash and published `ota-manifest.json`/`ota-manifest.sig`. Firmware containing the forward-recovery path can update without published source recovery assets when the signed target manifest declares `forward_recovery: 1`. Older source firmware, including preview 3, still needs its supported recovery assets or USB; these changes cannot alter already-flashed firmware.

## Picker Rules

The on-device WiFi Update menu accepts stable numeric `vX.Y.Z` or `X.Y.Z` entries only.

Do not offer:

- preview releases
- RC releases
- draft releases
- malformed versions
- versions before `v3.1.13`
- incompatible hardware
- the same installed official stable version, except when repairing LittleFS; preview/RC and custom builds may select the stable release with the same numeric version

The custom-to-official exception requires a valid embedded full combination
hash, not merely a `-custom` version suffix. It retains signed custom rollback
manifest lookup and the shared staged LittleFS installation path.

Compatible older stable releases at `v3.1.13+` may be offered as signed downgrades.
Official `3.1.13` is excluded when running identified custom firmware or a
preview/RC release: its recovery loader cannot consume custom rollback URLs or
prerelease rollback identities. The shared selection excludes it for both the
picker and unattended requests, including filesystem recovery. Stable-to-stable
`3.1.13` downgrades remain supported.

## Unattended Install

A start request may name a target release. Over BLE and USB that is the five-byte `0x1B` form; over the `/snapshot` WebSocket it is the `wifi_update` command's version argument. See `docs/AI_PROTOCOL_NOTES.md` for the wire forms. A request with no target keeps the interactive picker on every transport.

`pullOtaRunUpdate()` resolves a target against `selection`, the picker's own list, never against the raw catalog. That inheritance is the safeguard: `pullOtaAddParsedRelease()` has already dropped ineligible and incompatible entries, and `pullOtaBuildSelectableReleases()` applies the installed-version rule, including preview-to-stable and filesystem-repair exceptions. A release the picker would not have offered is simply not found. Do not resolve against `catalog` or reimplement the eligibility rules; a second copy is where the two paths would drift.

The unattended path skips only `pullOtaPickRelease()` and `pullOtaConfirmInstall()`. Everything else is shared and unchanged: WiFi, clock, signed catalog fetch and signature verification, rollback-manifest resolution before any write, `pullOtaInstall()`, HTTPS with CA validation, asset URL allowlisting, exact size checks, SHA-256 verification, and the staged LittleFS transaction with its bounded retries and rollback metadata.

A request is refused when the target is absent from the verified catalog, incompatible with this hardware, not a stable numeric release, below `HDS_OTA_MIN_INSTALL_VERSION`, or equal to the installed official stable version outside LittleFS recovery. A preview/RC or identified custom build may select its same-numeric stable release. Missing signed rollback metadata requires the target's signed forward-recovery capability; an older target without it is refused before writes. A refusal calls `pullOtaFail()` and returns. It must never fall back to the picker, and it must never install a release other than the one requested.

An eligible downgrade is accepted, matching picker behavior.

Before pending LittleFS state or firmware writes, `pullOtaInstall()` prepares
legacy WiFi credentials if the target or known rollback version predates
`3.1.15`. Verification failure cancels installation. See
`docs/AI_STORAGE_NOTES.md` for the storage ordering and unmanaged USB/upload
downgrade limitations.

A pending staged LittleFS transaction takes priority: `pullOtaRunUpdate()` resumes it and ignores the target.

The client contributes a version number and no other input. Asset URLs, sizes, and hashes all come from the scale's own signature-verified fetch.

Only one start request exists at a time. Every transport admits through `remoteQueueWifiUpdate()`, USB included; nothing else may call `wifiUpdate()`. `pendingOtaDispatching` covers the gap between clearing the pending bit and the update being marked running, so a request cannot be accepted mid-dispatch. A request that reaches dispatch while an update is already running is dropped, not requeued: requeuing is what let a stale request fire once an unrelated update ended.

Acceptance is not installability. A transport acknowledges only that a well-formed request was queued. Accept-time refusals are limited to pull OTA being compiled out, a malformed version, and an update already running. Every catalog-level refusal happens later on the `Pull OTA` task, after `pullOtaPauseFilesystemServices()` has called `stopWebServer()` and closed every WebSocket client, so those refusals surface on the display and the serial log only. Do not add a client progress stream; progress stays on the OLED.

## Staged LittleFS OTA

For both official and custom downloads, declare `WiFiClientSecure` before
`HTTPClient`. The latter borrows the TLS client and can still use it during
destruction after `http.end()`. A disconnect can leave `getStreamPtr()` null.
Check the stream before starting flash, bound reads even without Content-Length,
and finalize only the full signed asset with `Update.end()`.

Staged LittleFS OTA stores target and rollback metadata in NVS namespace `ota_fs`, including custom combination hashes and `target_try`, `fs_dirty`, `restore`, and `restore_try` recovery state. Custom-to-custom rollback fetches the installed combination's signed custom manifest and identifies both app slots by combination hash rather than their shared version string.

`install_combo` retains the original attempted custom target across conversion to a rollback restore. Terminal failure telemetry uses that identity, not the running rollback firmware. Legacy restore transactions without an original target omit failure telemetry rather than attributing it to the wrong build.

Successful rollback restoration also reports the original target as failed alongside
the verified restored identity. The loader retains `install_combo` in the local
pending record before transaction cleanup; the completion report uses the existing
three-attempt limit and never blocks reboot on a telemetry outage.

Flow:

1. Current firmware stores both manifests, writes `firmware.bin` to the inactive app slot, and reboots.
2. The new firmware calls `hdsOtaRollbackBegin()`, detects pending LittleFS work, leaves BLE uninitialized, and runs `pullOtaResumePendingLittleFs()` before application validity marking.
3. Recovery first accepts an already-written filesystem that passes size/schema, raw SHA-256, and mount checks. Otherwise, the target filesystem gets at most two attempts. Each attempt uses the ordinary bounded WiFi startup timeout, allowing the worker's saved-network reconnect grace and backoff. Each attempt is recorded before network or write work; `fs_dirty` is recorded before `Update.begin()` can modify the partition.
4. A successful target write passes the same checks. The new application is then marked valid before pending state is cleared, and the device reboots.
5. If both attempts fail before filesystem writing begins, `setup()` calls `hdsOtaRollback("LittleFS update")`; the previous application remains paired with its unchanged filesystem.
6. If writing may have begun, recovery stages the previous application's signed filesystem asset in place, then rolls the application back. The previous application gets one recorded restore attempt.
7. A failed restore persists `ota_recovery/active` and pauses the failed `ota_fs` transaction. It disables filesystem serving, accepts the running firmware for filesystem-free operation, reports the failure, and returns to the application. The embedded HTTP setup page and on-device WiFi OTA and Custom Build menus remain available. A successful restore clears pending state and reboots.

Never clear `ota_fs` to activate rollback. Set `rb_stage` before copying the
intact `rb_*` fields into the legacy target fields and write `restore` last.
`pullOtaLoadPendingLittleFs()` uses the original rollback fields whenever `rb_stage` is
set, even if power failed during that copy. Older loaders need the completed
legacy fields. Keep `pending`, `fs_dirty`, and `install_combo` across the switch.

An absent `pending` or recovery `active` flag is normal; a read error keeps
filesystem service disabled. Treat unreadable attempt counters as exhausted
and a missing dirty flag or a restore as potentially modified. Dirty metadata
that cannot be matched to the running image goes to filesystem-free recovery.
Disable filesystem service before WiFi starts on each attempt. Do not remount
after a flash failure; verification must precede serving the filesystem.

The single LittleFS partition has no independent rollback slot. Keep signed asset validation, bounded attempts, and persisted write-state tracking. Terminal failures must not serve unverified filesystem content or report a complete installation. Recovery state survives reboot and is cleared only after successful filesystem verification. Same-version and same-combination reinstalls are allowed in recovery; device check-ins report no installed combination until repair succeeds.

`HDS_OTA_FORWARD_RECOVERY_VERSION 1` declares the bounded, filesystem-free fallback contract. Release manifests derive this capability from the built source header. Custom manifests derive it from the source checkout and require Pull OTA to be selected; historical builds never inherit the current builder's capability. Without a rollback manifest, installation saves the signed target firmware hash/size alongside filesystem metadata before flashing. On boot, exact running-firmware hash and identity verification precede accepting that app and any filesystem writes. This prevents bootloader rollback to an incompatible old app after a partial filesystem write. Two recorded target attempts then either complete the installation or return to the minimal fallback and menu. Available rollback manifests retain the normal rollback flow.

`HDS_FEATURE_LITTLEFS` controls runtime filesystem use by the webserver and plugins. It does not disable or alter Pull OTA's mandatory staged `littlefs.bin` transaction.

## Rollback

`include/ota_rollback.h` overrides Arduino's weak `verifyRollbackLater()` so `ESP_OTA_IMG_PENDING_VERIFY` images are not auto-marked valid during `initArduino()`.

`setup()` calls `hdsOtaRollbackBegin()` after reset-reason capture. Without pending filesystem work it calls `hdsOtaRollbackMarkValid()` after setup validation. With pending work, validity is deferred until target recovery succeeds; recovery metadata is cleared only after application validity marking succeeds.

## Gauge Cleanup

The main loop must finish fuel-gauge quiesce before acknowledging an OTA pause.
Cleanup is bounded to eight seconds; the OTA handshake allows ten seconds and
rejects a failed pause without starting flash writes. Synchronous startup
LittleFS recovery uses the same owner cleanup before consuming recovery attempts.
Gauge configuration remains deferred until the firmware-acceptance decision;
boots awaiting an OTA reboot do not start configuration.
Boot rollback still records and evaluates attempts immediately, but executes
the selected rollback only after the existing button-abort gate, settings load,
and gauge discovery make persistent cleanup possible. Early button-abort sleep
does not start I2C and retains any stored obligation.
A selected rollback bypasses fatal settings/energy initialization halts to
attempt safe cleanup. Unreadable reseal state stays unresolved, never authorizes
unsealing, and never selects Legacy hardware.

Rollback requires successful gauge cleanup, because an older image may not
understand `bat_reseal`. Failed cleanup retains the obligation and charging hold,
stores filesystem-free recovery, then cancels automatic bootloader rollback.
Only after both persistent operations succeed may battery-powered shutdown enter
deep sleep; USB-powered operation remains stopped in the current image. The next
boot remains gauge-aware and filesystem-free until recovery completes.
If either persistent operation fails, do not invalidate the image, reboot, sleep,
or continue ordinary startup. Remain stopped for external USB recovery. Software
cannot guarantee the bootloader's choice after an external reset or power loss
when the required flash/NVS writes themselves fail.

## Reboot Routing

ElegantOTA auto-reboot stays disabled with `ElegantOTA.setAutoReboot(false)`. Successful ElegantOTA and pull OTA paths call `remoteQueueOtaResetAt()` so their reset remains distinguishable from ordinary remote resets during an active update. Other scheduled main-loop resets use `remoteQueueResetAt()`; neither path should call `ESP.restart()` directly.

The project-owned `/ota/start` handler and main-loop remote action dispatch share `otaDispatchMutex`. The handler claims `b_ota`, waits for the main loop to stop BLE traffic, close WebSockets, wake the scale, and lock out energy-saving transitions, then calls `Update.begin()` under the mutex. It installs the requested MD5 only after `Update.begin()` because the ESP32 core clears the expected digest when an update begins. Pull OTA waits for the same main-loop pause before downloading or writing. Hold the mutex across the complete extracted action batch. Restore extracted actions through `remoteRestoreDeferredPendingLocked()` so older display, low-power, soft-sleep, or timer commands cannot replace newer pending commands. A deferred timer START/ZERO reset effect must survive a newer STOP, without replacing that final stopped intent.

Both OTA paths stop BLE advertising and wait for an active peer's disconnect callback before flash work. BLE writes are ignored after OTA claims the runtime. Disconnect callbacks defer the saved buzzer setting until a failed or cancelled update resumes advertising from the main loop; display state is not restored over newer deferred commands. WebSocket connect and data callbacks close without doing application work once OTA is active. Do not shut BLE down from an AsyncTCP callback.

While OTA is active, the main loop closes WebSocket clients and the HTTP middleware rejects new non-OTA work. The project-owned `/ota/upload` handler is registered before ElegantOTA's handler and checks Pull OTA ownership under `otaDispatchMutex` before every `Update.write()` and `Update.end()`. Uploads cannot claim the session until the main-loop pause is complete and `Update.begin()` is live. The first multipart file request then claims the ElegantOTA session, competing requests are rejected without touching that session, and only the owner can report success after its multipart callback completes `Update.end(true)`. The middleware alone is not an upload guard because ESPAsyncWebServer parses multipart bodies before running server middleware.

Official and custom OTA entry points reserve the same WiFi operation guard as setup switching. Custom task creation failure, cancellation, pairing/relink completion, and other non-rebooting exits release that guard. While OTA owns it, the WiFi worker may reconnect only the saved STA network; setup mutations and scans remain paused. Do not suppress that reconnect loop while `pullOtaEnsureWifi()` waits for connectivity.

ElegantOTA firmware uploads remain separate. The legacy GET with `mode=fs` must not start a write. Builds with ElegantOTA and LittleFS accept unsigned, full-partition local images via the embedded portal's `/ota/littlefs/` routes. POST start requires explicit replacement intent, size and MD5, WiFi reservation and OTA dispatch ownership. After the runtime pause the user must release and hold Square on the device. Only the session token and next offset can queue a block. AsyncTCP buffers data; the main loop checks for open readers and active signed work, persists `ota_recovery/active`, unmounts and writes. It checks readback against the browser MD5 and mounts without formatting before clearing paused metadata and the recovery flag. MD5 detects transfer errors, not authenticity.

No previous filesystem image is kept. Failure after writing or an interrupted transfer leaves the embedded setup page and `/update` available after reboot, even without Pull OTA. Retry manually or reinstall via signed OTA or USB. Do not release OTA ownership after a partial write. Never route a signed update through this manual flow.

ElegantOTA firmware sessions with no progress for 30 seconds restart through the main-loop reset queue. This recovers both `Update.begin()` failures and uploads abandoned by a disconnected client without resuming normal work around an incomplete flash session.

ElegantOTA progress logging and full-screen OLED updates are limited to 2 Hz while the upload is active.

The rollback path withdraws WiFi and mDNS with `stopWifi()` before `esp_ota_mark_app_invalid_rollback_and_reboot()`. Do not bypass this routing: a direct reboot can leave the service advertised until resolver caches expire.

## OTA Files And Tests

Core files:

- `include/wifi_ota.h`
- `include/littlefs_upload.h`
- `include/pull_ota.h` (installation, transaction state, and recovery)
- `include/pull_ota_download.h` (TLS, bounded HTTP reads, and flash writes)
- `include/pull_ota_manifest.h` (manifest validation and release selection)
- `include/pull_ota_integrity.h` (signature, digest, and partition checks)
- `include/pull_ota_picker.h` (display and release picker)
- `include/filesystem_recovery.h` (persistent recovery flags)
- `include/ota_rollback.h`
- `include/custom_build_ota.h`
- `tools/generate_release_manifest.py`
- `tools/write_ota_public_key_header.py`
- `tools/write_custom_ota_public_key_header.py`
- `tools/generate_custom_ota_manifest.py`
- `.github/workflows/release.yml`

Relevant checks:

```sh
python tools/test_generate_release_manifest.py
python tools/test_decent_ota_target_contract.py
python tools/test_pull_ota_contract.py
python tools/test_ota_download_runtime.py
python tools/test_filesystem_recovery_runtime.py
python tools/test_release_workflow_contract.py
python tools/test_ota_rollback_contract.py
python tools/test_rollback_reseal_safety.py
python tools/test_ota_public_key_header.py
python tools/test_ota_reboot_routing_contract.py
python tools/test_custom_build_ota_contract.py
python tools/test_ota_selection_runtime.py
python tools/test_ota_wifi_runtime.py
python tools/test_ota_littlefs_upload.py
node --test cloudflare/custom-build-worker/test/fleet.test.mjs
node --test cloudflare/custom-build-worker/test/configurator.test.mjs
pio run -e esp32s3
```
