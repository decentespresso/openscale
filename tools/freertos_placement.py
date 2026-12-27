import hashlib
from pathlib import Path
import re


IRAM_FUNCTIONS = (
    "xTaskIncrementTick", "vTaskSwitchContext", "vTaskDelay", "xTaskGenericNotify",
    "xQueueGenericSend", "xQueueReceive", "xQueueSemaphoreTake",
    "xRingbufferSend", "xRingbufferReceive",
)


def verifyPlacement(elfPath, fragment):
    from elftools.elf.elffile import ELFFile

    flash = set(re.findall(r"^\s+\w+:(\w+) \(default\)$", fragment, re.MULTILINE))
    if not flash:
        raise ValueError("Missing FreeRTOS startup mappings")
    with elfPath.open("rb") as binary:
        elf = ELFFile(binary)
        symbols = elf.get_section_by_name(".symtab")
        for symbol in symbols.iter_symbols():
            name = symbol.name
            if name in IRAM_FUNCTIONS or name.endswith("FromISR"):
                expected = ".iram0.text"
            elif name in flash:
                expected = ".flash.text"
                flash.remove(name)
            else:
                continue
            actual = elf.get_section(symbol["st_shndx"]).name
            if actual != expected:
                raise ValueError(f"{name} in {actual}, expected {expected}. Rebuild with a fresh PlatformIO core.")
    if flash:
        raise ValueError(f"Missing FreeRTOS functions: {sorted(flash)}")


def configurePlacement(env):
    path = Path(env.subst("$PROJECT_DIR")) / env.GetProjectOption("board_build.esp-idf.extra_lf_files")
    fragment = path.read_text(encoding="utf-8")
    fingerprint = hashlib.sha256(fragment.encode()).hexdigest()
    options = env.GetProjectOption("custom_sdkconfig")
    env.GetProjectConfig().set("env:" + env["PIOENV"], "custom_sdkconfig",
                               f"{options}\n# freertos_startup.lf {fingerprint}")

    def checkFirmware(source, target, env):
        verifyPlacement(Path(source[0].get_abspath()), fragment)

    env.Depends("$BUILD_DIR/firmware.elf", str(path))
    env.AddPreAction("$BUILD_DIR/firmware.bin", checkFirmware)


try:
    Import("env")
except NameError:
    pass
else:
    if not env.IsCleanTarget():
        configurePlacement(env)
