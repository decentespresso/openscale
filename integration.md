# Safe C++ integration for OpenScale

[Build firmware](.github/workflows/nightly.yml) runs a host-side Safe C++ check
on pull requests and pushes to main. It does not replace the ESP32 toolchain or
add runtime protection to firmware. The native tests and firmware builds are
still required. The sanitizer step is advisory.

## 1. Run the boundary tests

Start from the repository root with Python 3.11 or newer, a C++20-capable GCC,
Clang and its sanitizer runtimes. Use a separate PlatformIO core for
HybridCompile and stock Arduino builds. See [build notes](docs/AI_BUILD_NOTES.md).

```sh
python3 -m pip install -r requirements-platformio.txt
pio test -e native
python3 tools/test_decent_weight_frame_contract.py
python3 tools/test_decent_ota_target_contract.py
python3 tools/test_grinder_ble_contract.py
```

The [dispatcher test](tools/decent_host/test_protocol.cpp) checks the real
command handler with simulated BLE and USB sinks. A checksummed eight-byte
write must not trigger a tare. Short display and weight commands still work,
and the LED response ends with a version byte, not a checksum. The separate
OTA target suite covers partial and adjacent USB commands.

## 2. Run the sanitizer suites

```sh
python3 tools/check_native_sanitizers.py
```

The [runner](tools/check_native_sanitizers.py) uses Unity installed by the
native test step. It builds the Decent framing, WiFi, OTA version and mDNS
suites, the dispatcher fixture and the grinder parser under ASan and UBSan.
Investigate the first failed assertion or sanitizer stack trace. A pass only
covers the paths and inputs exercised on the host.

## 3. Run Safe C++

On x86-64 Ubuntu 24.04, run:

```sh
python3 tools/check_safe_cpp.py --download --ci
```

On Windows, run steps 2 and 3 from the same checkout in WSL. For example:

```powershell
wsl.exe -d Ubuntu-24.04 --exec python3 tools/check_native_sanitizers.py
wsl.exe -d Ubuntu-24.04 --exec python3 tools/check_safe_cpp.py --download --ci
```

The [checker](tools/check_safe_cpp.py) verifies the SHA-256 of the pinned
[v0.5.25 package](https://github.com/safe-c-project/safe-c/releases/tag/safe-c-v0.5.25)
before extraction. Its probes must accept a valid vector reference and reject
one invalidated by a push. Missing tools, failed probes and missing inputs fail
the step. The temporary download is removed on exit.

| Policy | Targets |
| --- | --- |
| Required | WiFi switching, timing, [instantiated OTA catalog](tools/safe_cpp/catalog.cpp), App Text scrolling, integration state, energy policy, runtime energy policy |
| Advisory | Decent framing including OTA target helpers, WiFi credentials, OTA versions, mDNS names, grinder responses |

Read the job summary for counts and the log for actual locations, including
included headers. Diagnostics are not a count of defects. Without `--ci`, all
selected targets are strict. To inspect one using an existing installation:

```sh
python3 tools/check_safe_cpp.py --compiler safec++ --header pull_ota_version.h
```

Exit 0 means the required checks passed, 1 means a required target failed,
and 2 indicates invalid arguments or an incomplete check.

## 4. Check the firmware and its callers

```sh
pio run -e esp32s3
python3 tools/check_device_name_request.py
python3 tools/check_websocket_commands.py
```

The [name request test](tools/check_device_name_request.py) and
[WebSocket test](tools/check_websocket_commands.py) use the build's ArduinoJson
headers. Embedded NULs must not truncate names or commands, and a negative
tare request must not queue a tare or record energy activity. For device
testing compare BLE and USB frames and timing on the same firmware, following
the [protocol notes](docs/AI_PROTOCOL_NOTES.md). Parser tests cannot verify a
physical relay or radio delivery.

## 5. Triage and promote

1. Trace each finding to its input and caller. Prioritize a reachable out-of-bounds
   access, stale output, lifetime dependency or incorrect device action.
2. Add a failing case and fix the boundary. Preserve explicit runtime checks,
   legacy wire formats and existing recovery policies.
3. Re-run the affected suites and build. Promote an advisory header to
   `REQUIRED` only after a clean strict check without blanket exemptions.
   Verify a deliberate regression in an isolated fixture fails `--ci`.
4. When updating the checker, review the upstream release, change `TAG` and
   `SHA256` together and compare diagnostics on unchanged source.
