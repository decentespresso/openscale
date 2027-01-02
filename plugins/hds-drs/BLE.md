# DRS over GATT, version 1 (main and v3.2.0)

Use service `FFF0`, characteristic `8b8dc7c0-6bf7-4bdf-9a2c-0ba9cb9a4a02`.
This protocol does not use App Text or the Decent binary characteristics.
All integers are little endian. There is no client authentication. The
scale's local API selection is the access control.

Read 20 bytes: version, BLE API selected (0/1), then up to 18 ASCII bytes of
firmware version, zero padded. Subscribe to notifications before writing.
Use writes with response, one outstanding packet. A GATT write response
does not confirm execution. Wait for the matching application ACK.

## Commands

Each write has a five-byte header: version 1, opcode, nonzero transaction byte,
16-bit sequence and payload. Sequence is zero except for chunks and commit.

| Opcode | Action | Payload |
| --- | --- | --- |
| 1 | Hello, start a new session | none |
| 2 | Heartbeat | none |
| 3 | Brew start with automatic tare | 0 pour, 1 manual espresso, or 1 followed by uint16 dose in decigrams (10..1000 in fives) and ratio in tenths (10..40) for one espresso shot |
| 4 | Stop DRS recording | none |
| 5 | Tare | none |
| 6 | Save dose | method byte, uint16 decigrams (10..1000 in fives) |
| 7 | Save espresso target | enabled byte, tenths of ratio (10..40) |
| 8, 9 | Reserved (retired container controls) | Not accepted |
| 10 | Begin upload | uint16 length, uint32 CRC-32/ISO-HDLC |
| 11 | Chunk | 1..15 bytes, or up to 65 with fast transfer and whole frames |
| 12 | Commit | none |
| 13 | Cancel upload | none |
| 14 | Select preset | Wire choice, uint32 recipe fingerprint (fast transfer only) |

ACK: 1, 128, transaction, sequence (uint16), status, echoed opcode.
Status 0 succeeds, 1 disabled, 2 busy, 3 invalid, 4 expired, 5 storage
failure. Malformed envelopes or unsubscribed writes can time out without
reply. Never replay a command after a timeout or reconnect.

During a live DRS session, if NimBLE temporarily cannot allocate or accept
an ACK, the scale holds back new DRS frames and periodic WiFi weight updates.
It retries only the seven ACK bytes, at least 20 ms apart for up to 150 ms.
An accepted notification is never retried. Session expiry, a subscription
or connection change, or a new request discards any outstanding reply.
The scale never repeats the command itself.

While the DRS session is live, periodic WiFi weight broadcasts are limited
to 2 Hz. The requested WiFi rate is retained and resumes automatically.
This does not change Decent FFF4, USB, WiFi control replies or radio settings.

Send a heartbeat every 1.5 seconds when idle. If its GATT write succeeded
but the ACK is missing after 2.5 seconds, the dashboard sends one new
heartbeat with a fresh transaction ID only if still connected and a valid
frame arrived within the last second. Commands wait for that check. If it
fails, reconnect without replaying commands. After 5 seconds without a
request, a connection change, unsubscribe or API switch, negotiate again.
Only the negotiated session permits parallel local button input. Link loss
does not stop a brew.

Open the connection button during or after recovery to see the last
interruption and its local time. The dashboard keeps one reason per scale
until the page is reloaded: Bluetooth connection lost, heartbeat verification
failed, telemetry timeout, Bluetooth write failed, or session expired.
The browser console logs the age of the last valid frame and any subsequent
reconnect failures without replacing the original reason.

Expand **Diagnostics** in the connection dialog for per-scale totals on this
page. Connected time excludes downtime. Reconnections count successful
recoveries, not attempts. Received frames are complete and valid; missing
frames are inferred from gaps in the rolling frame byte, not from late
delivery. The sequence baseline resets on reconnect or reboot. The longest
gap includes ongoing silence while connected. Heartbeat latency measures
the last successful ping from write to matching ACK.

Diagnostics use existing frames and replies, without polling the radio.
The last report remains visible offline.
**Failed notifications** counts rejected NimBLE submissions; **Buffer failures**
counts failures allocating a notification buffer. These separate counters
cover DRS replies and telemetry only, persist across reconnects until reboot
and stop at 255 (displayed as 255+). Neither measures over-the-air delivery.

**Export JSON** downloads a local snapshot with timings in milliseconds,
frame counts, recovery count, connection state and the last interruption.
The optional `scale` object contains `notifyFailures` and `bufferFailures`.
The export contains no weights or device identifiers. Reloading clears
only the browser totals, not the scale counters.

## Guide transfers

Start each connection with a 20-byte write limit and no preset shortcut.
Telemetry byte 67 equal to 0x81 enables fast transfer. Only a complete
70-byte notification with this marker allows 70-byte writes (ATT MTU
at least 73). Fragmented telemetry keeps the 20-byte write limit.

For an exact built-in recipe the dashboard can send opcode 14 instead of
an upload, even on a small MTU. The scale checks the choice and fingerprint
against its own preset before applying the normal idle and transfer rules.
The fingerprint starts at 2166136261. For each value, XOR it into the
accumulator and multiply by 16777619 modulo 2^32. Mix the zero-terminated
ASCII name, dose in decigrams, step count, then each step's target in
decigrams, seconds, pace seconds and zero-terminated ASCII cue. Mix each
number as one value, not separate bytes. Timing follows from the steps.
The fingerprint detects preset differences, not identity or authorization.

Guide choices are stable wire IDs, not menu positions. Free is 0, Hoffmann
1-Cup is 1, Kasuya 4:6 is 2 and Howell V60 is 3. Custom and Ghost remain
4 and 5. Kurasu Wave, Switch Hybrid and Chemex 3-Cup use 6, 7 and 8.
The dashboard still sends the last three as full recipes for compatibility
with older builds; matching presets do not overwrite the custom slot.
A rejection does not trigger an automatic upload or start.

For other guides use the same compact UTF-8 JSON as the version 2 brew-config route
(recipe, ghost, free or custom), with no trailing bytes. Maximum 4096
bytes. Send consecutive chunks starting at 1, commit with the next
sequence, all under the same transaction. The transfer expires after
3 seconds without progress. Only a complete, validated commit changes
the guide. Photos and browser preparation notes are not wire fields.

## Telemetry

Each 10 Hz update has one rolling frame byte and the same 68 data bytes.
At a negotiated ATT MTU of 73 or more, the scale sends one 70-byte
notification: 130, rolling frame byte, then all 68 data bytes. The ATT
header needs three more bytes. Smaller MTUs use four 20-byte notifications:
129, rolling frame byte, fragment index (0..3), then 17 data bytes each.
If the stack permanently rejects a whole notification, the scale uses
fragments for the rest of the session. No handshake change is required.

Accept both formats. Discard invalid lengths and incomplete or out-of-order
fragments. A whole frame replaces any partial assembly.

Data layout (offsets exclude notification headers):

| Offset | Fields |
| --- | --- |
| 0 | uint32 boot ID, device millis, shot ID, origin millis, sample millis |
| 20 | uint32 timer start and first drop relative to origin, then remaining step ms |
| 32 | int32 weight in hundredths of a gram, int16 flow in hundredths of g/s |
| 38 | uint16 shot dose, target and next target in decigrams, int16 pace in decigrams |
| 46 | uint16 timer seconds, pour dose and espresso dose (decigrams) |
| 52 | bytes: failed notifications and failed buffer allocations when flag bit 4 is set |
| 54 | bytes: shot phase, start phase, guide phase, 1-based step, guide choice, flags, saved ratio in tenths, pace state |
| 62 | int16 peak and average flow in hundredths of g/s |
| 66 | step count byte |
| 67 | 0x81 enables fast transfer; other values use ordinary uploads |

Sample, timer start and first drop use 0xffffffff when absent. Shot,
start, guide and pace ordinals follow the DRS enums in parameter.h.
Flags, low bit first: espresso, extraction, timer running, saved target enabled,
scale diagnostics present, missed step, reached, overshot. Ignore offsets
52 and 53 when bit 4 is clear. These previously reserved bytes do not
change the frame size, ACKs or Decent FFF4 packets. Use boot ID plus shot
ID to correlate samples. Plot only distinct valid device samples and
break the line at gaps. A finished frame reports the held result.

During pour-over the BLE trace includes valid falling weights, with
flow reset to zero while the scale settles. These readings do not advance
the guide or replace the held brew result. Button presses and invalid ADC
readings still suppress samples. The missed flag concerns timed pour
deadlines, not the final water mass. The external dashboard compares that
mass to the recipe total within 2 g. Timer seconds are the difference of
two whole-second clock readings, not a millisecond sample timestamp.
OLED, WiFi and BLE share the scale's 700 ms flow regression window.
Settings > Dashboard flow smoothing controls an additional browser filter:
Off (scale value) or 0.2 to 1.6 seconds in 0.2-second increments, default
0.4 seconds. The blue curve, flow number and pace alerts use the same
exponentially smoothed value. Alerts require 0.4 seconds outside tolerance.
The display holds dips of at most 0.3 g for less than 3 s. Larger or
sustained decreases reveal the original samples. Neither filter changes
recordings, exports, practice scores, scale commands or the final result.
