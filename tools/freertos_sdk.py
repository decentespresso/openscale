import hashlib
from pathlib import Path


Import("env")

if not env.IsCleanTarget():
    path = Path(env.subst("$PROJECT_DIR")) / env.GetProjectOption("board_build.esp-idf.extra_lf_files")
    fragment = path.read_text(encoding="utf-8")
    fingerprint = hashlib.sha256(fragment.encode()).hexdigest()
    options = env.GetProjectOption("custom_sdkconfig")
    env.GetProjectConfig().set("env:" + env["PIOENV"], "custom_sdkconfig",
                               f"{options}\n# freertos_startup.lf {fingerprint}")
    env["HDS_FREERTOS_FRAGMENT"] = fragment
    env.Depends("$BUILD_DIR/firmware.elf", str(path))
