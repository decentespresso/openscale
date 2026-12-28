from pathlib import Path


CLIENT_CALLS = (
    "mbedtls_ssl_write_client_hello",
    "mbedtls_ssl_handshake_client_step",
    "mbedtls_ssl_read",
    "mbedtls_ssl_write",
    "mbedtls_ssl_free",
    "mbedtls_ssl_setup",
    "mbedtls_ssl_send_alert_message",
)
OTHER_CALLS = (
    "mbedtls_ssl_tls13_handshake_client_step",
    "mbedtls_ssl_handshake_server_step",
    "mbedtls_ssl_tls13_handshake_server_step",
    "mbedtls_ssl_session_reset",
    "mbedtls_ssl_close_notify",
)


def linkedSymbols(lines):
    symbols = set()
    started = False
    for line in lines:
        if not started:
            started = line.strip() == "Linker script and memory map"
        elif line.startswith("OUTPUT("):
            if "app_main" in symbols:
                return symbols
            break
        else:
            fields = line.split()
            if len(fields) == 2 and fields[0].startswith("0x") and int(fields[0], 16):
                symbols.add(fields[1])
    raise ValueError("Missing or incomplete ESP32-S3 linker map")


def verifyTlsMap(lines):
    symbols = linkedSymbols(lines)
    required = set(CLIENT_CALLS) if "mbedtls_ssl_handshake" in symbols else set()
    required.update(symbols.intersection(CLIENT_CALLS + OTHER_CALLS))
    missing = {f"__wrap_{name}" for name in required} - symbols
    if missing:
        raise ValueError(f"Missing dynamic TLS wrappers: {sorted(missing)}. Check the SDK and Arduino link flags.")


def checkFirmware(source, target, env):
    path = Path(target[0].get_abspath()).with_suffix(".map")
    with path.open(encoding="utf-8", errors="replace") as linkMap:
        verifyTlsMap(linkMap)


try:
    Import("env")
except NameError:
    pass
else:
    if not env.IsCleanTarget() and not env.IsIntegrationDump():
        env.AppendUnique(LINKFLAGS=[f"-Wl,--wrap={name}" for name in CLIENT_CALLS + OTHER_CALLS])
        env.Depends("$BUILD_DIR/${PROGNAME}.elf", "$PROJECT_DIR/tools/ota_tls.py")
        env.AddPostAction("$BUILD_DIR/${PROGNAME}.elf", checkFirmware)
