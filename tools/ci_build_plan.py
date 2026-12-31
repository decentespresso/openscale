import json
import os
from pathlib import Path
import subprocess

import configure_custom_build as customBuild
import list_changed_patch_plugins as plugins


CUSTOM_INPUTS = {
    "custom-build.json", "tools/build_custom_firmware.py", "tools/configure_custom_build.py",
    "tools/generate_custom_ota_manifest.py", "tools/plugin_presentation.py", "requirements-custom-build.txt",
}
LAYOUT_INPUTS = {
    "include/display.h", "include/menu.h", "src/hds.ino", "platformio.ini",
    "tools/check_about_layout.py", "tools/check_app_text_layout.py",
}
STOCK_INPUTS = {
    "include/mdns_name.h", "include/espnow.h", "include/filesystem_recovery.h",
    "include/littlefs_upload.h", "tools/stage_stock_assets.py",
    "include/custom_build_ota.h", "ota_public_key_header.py", "custom_ota_public_key_header.py",
    "tools/write_ota_public_key_header.py", "tools/write_custom_ota_public_key_header.py",
    "tools/patch_elegant_ota_portal.py", "tools/test_elegant_ota_portal.cjs",
}
CORE_INPUTS = {
    "constraints-pioarduino.txt", "requirements-platformio.txt", "tools/ci_build_plan.py",
    ".github/workflows/nightly.yml", ".github/workflows/custom-build.yml",
}
FILESYSTEM_INPUTS = {"gzip_web_assets.py", "tools/verify_changed_webapps.py"}


def changedWebapps(paths, catalog):
    if paths is None or FILESYSTEM_INPUTS.intersection(paths):
        return sorted(pluginId for pluginId, (_, assets, _) in catalog.items() if assets)
    assets = [path for path in paths if "/assets/" in path or path.endswith("/plugin.json")]
    return [
        pluginId for pluginId in plugins.changedPluginIds(assets)
        if pluginId in catalog and catalog[pluginId][1]
    ]


def pullRequestPlan(paths, catalog=None):
    if catalog is None:
        catalog = customBuild.loadPluginCatalog()
    paths = {path.replace("\\", "/") for path in paths}
    core = energy = grinder = native = False
    drsSource = any(path.startswith("include/hds_drs") for path in paths)
    stock = drsSource
    layouts = bool(paths & LAYOUT_INPUTS) or any(path.startswith("include/app_prompt") for path in paths)
    custom = set()
    for path in paths - FILESYSTEM_INPUTS:
        if path in {"freertos_startup.lf", "tools/freertos_sdk.py", "tools/freertos_placement.py"}:
            stock = energy = True
            custom.add("minimal")
        elif path.startswith(("include/energy_", "src/energy_", "tools/check_energy_")) or path in {
            "sdkconfig.energy-menu.defaults", "tools/check_usb_standby_regressions.py",
        }:
            energy = True
        elif path.startswith(("include/grinder", "src/grinder")) or path == "plugins/grind-by-weight/plugin.json":
            grinder = True
        elif path in STOCK_INPUTS or path.startswith((
            "include/wifi", "src/wifi", "include/webserver", "include/websocket",
            "include/pull_ota", "include/ota_", "keys/",
        )):
            stock = True
        elif path.startswith("test/"):
            native = True
        elif path in CORE_INPUTS or path.startswith(("include/", "src/", "lib/", "partitions/")) or (
            "/" not in path and path.endswith((".py", ".ini"))
        ):
            core = True
    matrix = plugins.changedPluginMatrix(paths, catalog)
    if grinder:
        custom.add("grinder")
    elif paths & CUSTOM_INPUTS or (
        core and not stock and not energy and not any(row["firmware_ref"] == "main" for row in matrix)
    ):
        custom.add("minimal")
    return {
        "stock": stock, "energy": energy, "layouts": layouts,
        "native": native or core or stock or energy or grinder or layouts,
        "custom": sorted(custom), "matrix": matrix,
        "webapps": bool(changedWebapps(paths, catalog)),
        "drs": drsSource or "hds-drs" in plugins.changedPluginIds(paths),
    }


def releasePlan():
    return {
        "stock": True, "energy": True, "native": True, "layouts": True, "drs": True,
        "custom": ["minimal", "grinder"], "webapps": True,
        "matrix": plugins.releasePluginMatrix(customBuild.loadPluginCatalog()),
    }


def workflowPlan():
    event = os.environ["GITHUB_EVENT_NAME"]
    release = os.environ.get("RELEASE_COMMIT")
    checkout = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
    if release:
        if event not in ("workflow_dispatch", "workflow_call") or checkout != release:
            raise ValueError("release plan requires the approved candidate checkout")
        return releasePlan()
    if checkout != os.environ["GITHUB_SHA"]:
        raise ValueError("CI checkout does not match the event")
    if event == "pull_request":
        paths = plugins.changedPaths(os.environ["BASE_SHA"], checkout, Path.cwd())
        return pullRequestPlan(paths)
    if event == "push":
        return {
            "stock": True, "energy": False, "native": True, "layouts": False,
            "custom": [], "matrix": [], "webapps": False, "drs": False,
        }
    raise ValueError("missing release candidate or unexpected CI event")


if __name__ == "__main__":
    plan = workflowPlan()
    print(json.dumps(plan, indent=2))
    with Path(os.environ["GITHUB_OUTPUT"]).open("a", encoding="utf-8") as output:
        for key, value in plan.items():
            output.write(f"{key}={json.dumps(value, separators=(',', ':'))}\n")
