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
        if symbols is None:
            raise ValueError("Missing .symtab: verify FreeRTOS placement before stripping the ELF")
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
    if env.get("ARDUINO_LIB_COMPILE_FLAG") == "Build":
        return
    fragment = env["HDS_FREERTOS_FRAGMENT"]

    def checkFirmware(source, target, env):
        elfPath = Path(target[0].get_abspath())
        try:
            verifyPlacement(elfPath, fragment)
        except Exception:
            elfPath.unlink(missing_ok=True)
            raise

    env.Depends("$PROGPATH", "$PROJECT_DIR/tools/freertos_placement.py")
    verify = env.VerboseAction(checkFirmware, "Verifying FreeRTOS placement in $TARGET")
    env.AddPostAction("$PROGPATH", verify)


try:
    Import("env")
except NameError:
    pass
else:
    if not env.IsCleanTarget():
        configurePlacement(env)
