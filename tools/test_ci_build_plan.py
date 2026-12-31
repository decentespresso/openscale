import gzip
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from unittest.mock import patch

import ci_build_plan as ci
import configure_custom_build as customBuild
import list_changed_patch_plugins as plugins
import verify_changed_webapps as webapps


ROOT = Path(__file__).resolve().parents[1]


def testPullRequests():
    catalog = customBuild.loadPluginCatalog()
    cases = (
        ("src/hds.ino", ["minimal"]),
        ("include/calibration_validation.h", ["minimal"]),
        ("include/display.h", ["minimal"]),
        ("include/ble.h", ["minimal"]),
        ("include/usbcomm.h", ["minimal"]),
        ("platformio.ini", ["minimal"]),
        ("freertos_startup.lf", ["stock", "energy", "minimal"]),
        ("tools/freertos_sdk.py", ["stock", "energy", "minimal"]),
        ("tools/freertos_placement.py", ["stock", "energy", "minimal"]),
        ("include/websocket.h", ["stock"]),
        ("include/hds_drs.h", ["stock"]),
        ("include/littlefs_upload.h", ["stock"]),
        ("tools/stage_stock_assets.py", ["stock"]),
        ("include/pull_ota.h", ["stock"]),
        ("include/custom_build_ota.h", ["stock"]),
        ("include/mdns_name.h", ["stock"]),
        ("src/wifi_settings.cpp", ["stock"]),
        ("tools/write_ota_public_key_header.py", ["stock"]),
        ("tools/test_elegant_ota_portal.cjs", ["stock"]),
        ("include/energy_menu.h", ["energy"]),
        ("sdkconfig.energy-menu.defaults", ["energy"]),
        ("include/grinder_ble_transport.h", ["grinder"]),
        ("plugins/grind-by-weight/plugin.json", ["grinder"]),
        ("tools/build_custom_firmware.py", ["minimal"]),
        ("tools/configure_custom_build.py", ["minimal"]),
        ("tools/ci_build_plan.py", ["minimal"]),
        ("tools/check_about_layout.py", []),
        ("plugins/pressensor/patches/main.patch", ["pressensor:main"]),
        ("plugins/pressensor/patches/legacy-main.patch", ["pressensor:v3.1.14"]),
        ("plugins/hds-drs/patches/v3.1.17.patch", ["hds-drs:v3.1.17"]),
        ("plugins/hds-drs/plugin.json", ["hds-drs:main", "webapps"]),
        ("plugins/hds-drs/assets/index.html", ["webapps"]),
        ("plugins/default-web-apps/assets/index.html", ["webapps"]),
        ("gzip_web_assets.py", ["webapps"]),
        ("tools/verify_changed_webapps.py", ["webapps"]),
        ("plugins/pressensor/README.md", []),
        ("docs/custom-build/app.js", []),
        ("cloudflare/custom-build-worker/src/worker.mjs", []),
        ("tools/test_grinder_ble_contract.py", []),
        ("test/test_energy_policy/test_main.cpp", []),
        ("README.md", []),
    )
    for path, expected in cases:
        plan = ci.pullRequestPlan([path, "docs/custom-build/catalog.json"], catalog)
        targets = [name for name in ("stock", "energy") if plan[name]]
        targets.extend(plan["custom"])
        if plan["webapps"]:
            targets.append("webapps")
        targets.extend(f"{row['plugin']}:{row['firmware_ref']}" for row in plan["matrix"])
        assert sorted(targets) == sorted(expected), (path, plan)
    mixed = ci.pullRequestPlan([
        "include/display.h", "include/energy_policy.h", "include/webserver.h", "plugins/pressensor/plugin.json",
        "plugins/pressensor/patches/main.patch", "plugins/hds-drs/assets/index.html",
    ], catalog)
    assert mixed["stock"] and mixed["energy"] and mixed["layouts"] and mixed["native"]
    assert mixed["matrix"] == [{"plugin": "pressensor", "firmware_ref": "main"}]
    assert not mixed["custom"] and mixed["webapps"] and mixed["drs"]
    for path in ("src/wifi_setup.cpp", "include/energy_menu.h", "include/grinder_runtime.h",
                 "plugins/pressensor/patches/main.patch"):
        assert "minimal" not in ci.pullRequestPlan([path, "src/hds.ino"], catalog)["custom"]
    stable = ci.pullRequestPlan(["plugins/pressensor/patches/v3.1.16.patch", "src/hds.ino"], catalog)
    assert stable["custom"] == ["minimal"] and stable["matrix"][0]["firmware_ref"] == "v3.1.16"
    assert ci.pullRequestPlan(["src/hds.ino"], catalog)["layouts"]
    assert ci.pullRequestPlan(["tools/check_about_layout.py"], catalog)["native"]
    assert not ci.pullRequestPlan(["include/mdns_name.h"], catalog)["layouts"]
    assert not ci.pullRequestPlan(["docs/AI_PLUGIN_NOTES.md"], catalog)["native"]
    assert ci.pullRequestPlan(["test/test_wifi_setup/test_main.cpp"], catalog)["native"]
    assert ci.pullRequestPlan(["plugins/hds-drs/test_web.cjs"], catalog)["drs"]
    assert ci.pullRequestPlan(["include/hds_drs_guide.h"], catalog)["drs"]


def testRelease():
    plan = ci.releasePlan()
    assert all(plan[key] for key in ("native", "stock", "energy", "layouts", "drs", "webapps"))
    assert plan["custom"] == ["minimal", "grinder"]
    expected = {
        (pluginId, ref)
        for pluginId, (_, _, patches) in customBuild.loadPluginCatalog().items()
        for ref in patches if "-preview." not in ref
    }
    expected.update(("hds-drs", ref) for ref in customBuild.DRS_BUILTIN_REFS)
    assert [(row["plugin"], row["firmware_ref"]) for row in plan["matrix"]] == sorted(expected)
    assert {row["plugin"] for row in plan["matrix"]} >= {"pressensor", "hds-drs"}


def testWebapps():
    realRun = subprocess.run
    built = []

    def checkImage(data):
        assert (data / "index.html").is_file()
        compressed = list(data.rglob("*.gz"))
        assert compressed
        for path in compressed:
            assert gzip.decompress(path.read_bytes()) == path.with_suffix("").read_bytes()

    def run(command, **kwargs):
        if command[0] != "pio":
            return realRun(command, **kwargs)
        assert command == ["pio", "run", "-e", "esp32s3-custom", "-t", "buildfs"]
        assert kwargs["check"] and kwargs["cwd"] == ROOT
        path = Path(kwargs["env"]["HDS_CUSTOM_BUILD_CONFIG"])
        config = json.loads(path.read_text(encoding="utf-8"))
        assert config["firmware_ref"] == "main" and config["features"] == []
        pluginId, = config["plugins"]
        built.append(pluginId)
        return subprocess.CompletedProcess(command, 0)

    with patch.object(subprocess, "run", run):
        webapps.verify(["plugins/hds-drs/patches/main.patch"])
        assert not built
        webapps.verify(["plugins/hds-drs/assets/index.html", "plugins/hds-drs/assets/other.js"])
        assert built == ["hds-drs"]
        built.clear()
        webapps.verify(["plugins/default-web-apps/assets/index.html"])
        assert built == ["default-web-apps"]
        built.clear()
        webapps.verify(None)
        assert set(built) >= {"hds-drs", "default-web-apps"}
        allSelections = built.copy()
        built.clear()
        webapps.verify(["gzip_web_assets.py"])
        assert built == allSelections
        built.clear()
        with patch.object(webapps, "checkHostImage", side_effect=checkImage) as checked:
            webapps.verify(["plugins/hds-drs/assets/index.html"], host=True)
            assert checked.call_count == 1 and not built
    assert webapps.filesystemBlocks() * webapps.BLOCK_SIZE == 0x180000


def testWorkflowInputs():
    def run(directory, event, commit, base="", release=""):
        output = Path(directory) / "output"
        result = subprocess.run(
            [sys.executable, str(ROOT / "tools/ci_build_plan.py")], cwd=directory,
            env={**os.environ, "GITHUB_EVENT_NAME": event, "GITHUB_SHA": commit,
                 "BASE_SHA": base, "RELEASE_COMMIT": release, "GITHUB_OUTPUT": str(output)},
            capture_output=True, text=True,
        )
        if result.returncode:
            assert not output.exists(), result.stderr
            return None
        fields = dict(line.split("=", 1) for line in output.read_text(encoding="utf-8").splitlines())
        output.unlink()
        return {key: json.loads(value) for key, value in fields.items()}

    with tempfile.TemporaryDirectory() as directory:
        def git(*args):
            return subprocess.check_output(
                ["git", "-c", "user.name=CI", "-c", "user.email=ci@example.invalid", *args],
                cwd=directory, text=True,
            ).strip()

        git("init", "--quiet")
        path = Path(directory) / "include/energy_menu.h"
        path.parent.mkdir()
        path.write_text("test", encoding="utf-8")
        git("add", ".")
        git("commit", "-qm", "base")
        base = git("rev-parse", "HEAD")
        git("mv", "include/energy_menu.h", "include/grinder_runtime.h")
        git("commit", "-qm", "move across components")
        (Path(directory) / "README.md").write_text("test", encoding="utf-8")
        git("add", "README.md")
        git("commit", "-qm", "unrelated second commit")
        head = git("rev-parse", "HEAD")
        assert set(plugins.changedPaths(base, head, directory)) == {
            "include/energy_menu.h", "include/grinder_runtime.h", "README.md",
        }
        plan = run(directory, "pull_request", head, base)
        assert plan["energy"] and not plan["stock"] and plan["custom"] == ["grinder"]
        assert run(directory, "pull_request", head, "not-a-sha") is None
        assert run(directory, "pull_request", head, "0" * 40) is None
        assert run(directory, "pull_request", head, base, head) is None
        assert run(directory, "workflow_dispatch", base, release=head) == ci.releasePlan()
        assert run(directory, "workflow_dispatch", head, release=base) is None
        assert run(directory, "workflow_dispatch", head) is None
        push = run(directory, "push", head)
        assert push["stock"] and push["native"] and not push["energy"]
        assert not push["custom"] and not push["matrix"]


if __name__ == "__main__":
    testPullRequests()
    testRelease()
    testWebapps()
    testWorkflowInputs()
    print("CI build selection tests passed")
