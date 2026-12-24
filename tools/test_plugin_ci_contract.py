import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import textwrap
import tomllib

import list_changed_patch_plugins as changedPlugins


ROOT = Path(__file__).resolve().parents[1]


def read(path):
    return (ROOT / path).read_text(encoding="utf-8")


def checkConcurrency(workflow, prefix):
    settings = workflow.split("\njobs:", 1)[0].partition("\nconcurrency:\n")[2]
    assert "cancel-in-progress: ${{ github.event_name == 'pull_request' }}" in settings
    if prefix == "custom-build":
        assert "group: ${{ github.event_name == 'pull_request'" in settings
        assert "&& format('custom-pr-{0}', github.event.pull_request.number)" in settings
        assert ("|| format('custom-build-{0}', github.event_name == 'workflow_dispatch' "
                "&& inputs.combination_hash || github.run_id) }}") in settings
    else:
        suffix = "${{ github.event_name }}-${{ github.event.pull_request.number || github.run_id }}"
        assert f"group: {prefix}-{suffix}" in settings


def main():
    firmwareWorkflow = read(".github/workflows/nightly.yml")
    customWorkflow = read(".github/workflows/custom-build.yml")
    configuratorWorkflow = read(".github/workflows/custom-build-configurator.yml")
    otaWorkflow = read(".github/workflows/ota-contracts.yml")
    platformio = read("platformio.ini")
    patchPath = ROOT / "plugins" / "pressensor" / "patches" / "main.patch"
    patch = patchPath.read_text(encoding="utf-8")
    manifest = json.loads(read("plugins/pressensor/plugin.json"))
    workerConfig = tomllib.loads(read("cloudflare/custom-build-worker/wrangler.toml"))

    checkConcurrency(firmwareWorkflow, "firmware")
    checkConcurrency(customWorkflow, "custom-build")
    checkConcurrency(configuratorWorkflow, "configurator")
    checkConcurrency(otaWorkflow, "ota-contracts")

    pythonContracts = firmwareWorkflow.split("\n  ai-documentation:\n", 1)[1].split(
        "\n  native-tests:\n", 1
    )[0]
    assert 'git tag v3.1.14 "${{ github.sha }}"' in pythonContracts
    assert 'git tag v3.1.15 HEAD' in pythonContracts
    assert 'git tag v3.1.15 HEAD' in configuratorWorkflow
    assert 'git tag v3.1.16 HEAD' in pythonContracts
    assert 'git tag v3.1.16 HEAD' in configuratorWorkflow
    assert 'git tag v3.1.17 HEAD' in pythonContracts
    assert 'git tag v3.1.17 HEAD' in configuratorWorkflow
    assert 'git tag v3.1.18 HEAD' in pythonContracts
    assert 'git tag v3.1.18 HEAD' in configuratorWorkflow
    stockBuild = firmwareWorkflow.split("\n  build:\n", 1)[1].split("\n  energy-build:\n", 1)[0]
    energyBuild = firmwareWorkflow.split("\n  energy-build:\n", 1)[1]
    assert firmwareWorkflow.count("pio run -e esp32s3\n") == 1
    assert "pio run -e esp32s3\n" not in customWorkflow
    for check in ("python tools/check_about_layout.py", "python tools/check_app_text_layout.py",
                  "python tools/test_webapp_contract.py --buildfs"):
        assert stockBuild.count(check) == 1, check
        assert f"if: github.event_name != 'push'\n        run: {check}" in stockBuild
        assert stockBuild.index("pio run -e esp32s3\n") < stockBuild.index(check)
        assert check not in customWorkflow
    assert "fetch-depth: 0" in stockBuild
    assert "--requirement requirements-custom-build.txt" in stockBuild
    fixture = stockBuild.index("python tools/test_webapp_contract.py --buildfs")
    assert stockBuild.index("name: HDS-dependencies-") < fixture
    changedWebapps = stockBuild[fixture:].split("- name: Build changed webapp filesystems", 1)[1]
    assert "if: github.event_name == 'pull_request'" in changedWebapps
    assert "BASE_SHA: ${{ github.event.pull_request.base.sha }}" in changedWebapps
    assert "HEAD_SHA: ${{ github.sha }}" in changedWebapps
    assert "python tools/verify_changed_webapps.py" in changedWebapps
    assert "python tools/verify_changed_webapps.py" not in customWorkflow
    assert stockBuild.count("pio run -e esp32s3-no-grinder\n") == 1
    assert "pio run -e esp32s3-energy-menu" not in stockBuild
    assert energyBuild.count("pio run -e esp32s3-energy-menu") == 1
    assert "pio run -e esp32s3 -t buildfs" in firmwareWorkflow
    assert "name: firmware (esp32s3, esp32s3-no-grinder)" in stockBuild
    assert "name: firmware (esp32s3-energy-menu)" in energyBuild
    assert read("constraints-pioarduino.txt").splitlines() == ["pioarduino==6.1.19"]
    nestedCoreConstraint = "UV_CONSTRAINT: ${{ github.workspace }}/constraints-pioarduino.txt"
    assert nestedCoreConstraint in stockBuild
    assert nestedCoreConstraint in energyBuild.split("\n  release-ready:", 1)[0]
    assert nestedCoreConstraint in customWorkflow.split("\njobs:", 1)[0]
    assert '"constraints-pioarduino.txt"' in customWorkflow.split("  workflow_dispatch:", 1)[0]
    assert "for test in tools/test_*.py" in firmwareWorkflow

    assert "detect_plugins:" in customWorkflow
    assert "verify_plugins:" in customWorkflow
    assert "tools/list_changed_patch_plugins.py" in customWorkflow
    assert "fromJSON(needs.detect_plugins.outputs.matrix)" in customWorkflow
    assert '--verify-plugin-environment "esp32s3-$PLUGIN_ID"' in customWorkflow
    assert "recommendedPluginSelection" in customWorkflow
    verifyPlugins = customWorkflow.split("\n  verify_plugins:\n", 1)[1].split("\n  compile_custom:\n", 1)[0]
    assert 'CANDIDATE_COMMIT: ${{ github.sha }}' in verifyPlugins
    assert 'if [ "$FIRMWARE_REF" = "main" ]; then\n            source_args+=(--source-commit "$CANDIDATE_COMMIT")\n          fi' in verifyPlugins
    assert '"${source_args[@]}"' in verifyPlugins
    assert 'python tools/build_custom_firmware.py \\\n' in verifyPlugins
    assert 'if pluginId in ("pressensor", "hds-drs") and firmwareRef in ("main", "v3.1.17", "v3.1.18"):' in verifyPlugins
    assert "if: matrix.plugin == 'hds-drs'\n        run: node plugins/hds-drs/test_web.cjs" in verifyPlugins
    assert "if: (matrix.plugin == 'pressensor' || matrix.plugin == 'hds-drs') && (matrix.firmware_ref == 'main' || matrix.firmware_ref == 'v3.1.17' || matrix.firmware_ref == 'v3.1.18')" in verifyPlugins
    selectionScript = verifyPlugins.split("python - <<'PY'\n", 1)[1].split("\n          PY", 1)[0]
    combinations = (
        ("pressensor", "main", [], ["pressensor", "grind-by-weight", "hds-drs", "default-web-apps"]),
        ("hds-drs", "main", ["energy-menu"], ["pressensor", "grind-by-weight", "hds-drs", "default-web-apps"]),
        ("pressensor", "v3.1.17", [], ["pressensor", "grind-by-weight"]),
        ("hds-drs", "v3.1.17", ["energy-menu"],
         ["pressensor", "grind-by-weight", "hds-drs", "default-web-apps"]),
        ("pressensor", "v3.1.18", [], ["pressensor", "grind-by-weight", "hds-drs", "default-web-apps"]),
        ("hds-drs", "v3.1.18", ["energy-menu"],
         ["pressensor", "grind-by-weight", "hds-drs", "default-web-apps"]),
    )
    for pluginId, ref, features, plugins in combinations:
        with tempfile.TemporaryDirectory(prefix="hds-plugin-config-") as directory:
            subprocess.run([sys.executable, "-c", textwrap.dedent(selectionScript)], cwd=directory,
                           env={**os.environ, "PYTHONPATH": str(ROOT / "tools"),
                                "PLUGIN_ID": pluginId, "FIRMWARE_REF": ref}, check=True)
            config = Path(directory) / ".pio.nosync/plugin-combined-ci.json"
            assert json.loads(config.read_text(encoding="utf-8")) == {
                "firmware_ref": ref, "features": features, "plugins": plugins,
            }
            minimalConfig = config.with_name("plugin-combined-minimal-ci.json")
            if pluginId == "pressensor" and ref in ("main", "v3.1.18"):
                assert json.loads(minimalConfig.read_text(encoding="utf-8")) == {
                    "firmware_ref": ref, "features": [], "plugins": ["pressensor", "grind-by-weight"],
                }
            else:
                assert not minimalConfig.exists()
    bash = shutil.which("bash") if os.name != "nt" else None
    if bash:
        pluginStep = verifyPlugins.split("- name: Build plugin environment", 1)[1]
        script = textwrap.dedent(pluginStep.split("run: |\n", 1)[1])
        stubs = (
            "python() { printf '%s\\n' \"$@\"; }\n"
            "git() { case \"$*\" in 'rev-parse refs/tags/v3.1.17^{commit}'|'rev-parse refs/tags/v3.1.18^{commit}');; *) return 1;; esac; "
            "printf '%s\\n' '" + "2" * 40 + "'; }\n"
        )
        for pluginId in ("pressensor", "grind-by-weight", "hds-drs"):
            for ref in ("main", "v3.1.14", "v3.1.15", "v3.1.16", "v3.1.17", "v3.1.18"):
                result = subprocess.run([bash, "-e", "-c", stubs + script],
                    env={**os.environ, "PLUGIN_ID": pluginId, "FIRMWARE_REF": ref, "CANDIDATE_COMMIT": "1" * 40},
                    capture_output=True, text=True, check=True)
                expected = ["tools/build_custom_firmware.py", "--config", ".pio.nosync/plugin-ci.json",
                            "--verify-plugin-environment", f"esp32s3-{pluginId}",
                            *(["--source-commit", "1" * 40] if ref == "main" else [])]
                if pluginId in ("pressensor", "hds-drs") and ref in ("main", "v3.1.17", "v3.1.18"):
                    configs = [".pio.nosync/plugin-combined-ci.json"]
                    if pluginId == "pressensor" and ref in ("main", "v3.1.18"):
                        configs = [*configs, ".pio.nosync/plugin-combined-minimal-ci.json"]
                    for config in configs:
                        expected = [*expected, "tools/build_custom_firmware.py", "--config", config,
                                    "--builder-commit", "1" * 40,
                                    "--source-commit", ("1" if ref == "main" else "2") * 40]
                assert result.stdout.splitlines() == expected
    assert "verify-pressensor:" not in customWorkflow
    assert "compile-matrix:" not in customWorkflow
    dispatchBuild = customWorkflow.split("\n  build:\n", 1)[1]
    assert dispatchBuild.lstrip().startswith("if: github.event_name == 'workflow_dispatch'")
    assert "if: inputs.firmware_ref == 'main' || inputs.firmware_ref == 'v3.1.14-preview.3' || inputs.firmware_ref == 'v3.1.14-preview.4'" in dispatchBuild
    assert 'git tag v3.1.14 "${{ github.sha }}"' in dispatchBuild
    assert 'git tag v3.1.15' not in dispatchBuild
    assert 'git tag v3.1.16' not in dispatchBuild
    assert 'git tag v3.1.17' not in dispatchBuild
    assert 'git tag v3.1.18' not in dispatchBuild

    assert "dependency-build:" not in otaWorkflow
    assert "pio run -e" not in otaWorkflow

    assert "[env:esp32s3-no-grinder]" in platformio
    assert "[env:esp32s3-pressensor]" in patch
    assert "#if HDS_CUSTOM_BUILD" in patch
    assert "#ifdef HDS_CUSTOM_BUILD" not in patch
    assert manifest["patches"] == {
        "v3.1.14": "patches/legacy-main.patch",
        "v3.1.14-preview.3": "patches/v3.1.14-preview.3.patch",
        "v3.1.14-preview.4": "patches/legacy-main.patch",
        "main": "patches/main.patch",
        "v3.1.15": "patches/v3.1.15.patch",
        "v3.1.16": "patches/v3.1.16.patch",
        "v3.1.17": "patches/v3.1.17.patch",
        "v3.1.18": "patches/v3.1.18.patch",
    }
    assert workerConfig["vars"]["ALLOWED_FIRMWARE_REFS"] == "main,v3.1.14,v3.1.14-preview.3,v3.1.14-preview.4,v3.1.15,v3.1.16,v3.1.17,v3.1.18"
    assert workerConfig["vars"]["BUILDER_REF"] == "main"
    assert changedPlugins.changedPluginIds([
        "plugins/pressensor/plugin.json",
        "plugins/pressensor/patches/main.patch",
        "docs/plugin-development.md",
    ]) == ["pressensor"]
    assert changedPlugins.changedPluginMatrix([
        "plugins/pressensor/patches/main.patch"
    ]) == [
        {"plugin": "pressensor", "firmware_ref": "main"},
        {"plugin": "pressensor", "firmware_ref": "v3.1.14"},
        {"plugin": "pressensor", "firmware_ref": "v3.1.15"},
        {"plugin": "pressensor", "firmware_ref": "v3.1.16"},
        {"plugin": "pressensor", "firmware_ref": "v3.1.17"},
        {"plugin": "pressensor", "firmware_ref": "v3.1.18"},
    ]
    assert changedPlugins.changedPluginMatrix([
        "plugins/default-web-apps/assets/index.html"
    ]) == []
    assert changedPlugins.changedPluginMatrix([
        "plugins/hds-drs/patches/main.patch"
    ]) == [
        {"plugin": "hds-drs", "firmware_ref": "main"},
        {"plugin": "hds-drs", "firmware_ref": "v3.1.17"},
        {"plugin": "hds-drs", "firmware_ref": "v3.1.18"},
    ]
    dependencyCatalog = {
        "base": ({"depends_on": []}, [], {}),
        "dependent": ({"depends_on": ["base"]}, [], {"main": Path("dependent.patch")}),
        "transitive": ({"depends_on": ["dependent"]}, [], {
            "main": Path("transitive.patch"),
            "v1.2.3": Path("transitive-stable.patch"),
            "v1.2.3-preview.1": Path("transitive-preview.patch"),
        }),
        "unrelated": ({"depends_on": []}, [], {"main": Path("unrelated.patch")}),
    }
    assert changedPlugins.changedPluginMatrix(
        ["plugins/base/plugin.json"], dependencyCatalog
    ) == [
        {"plugin": "dependent", "firmware_ref": "main"},
        {"plugin": "transitive", "firmware_ref": "main"},
        {"plugin": "transitive", "firmware_ref": "v1.2.3"},
    ]
    compileCustom = customWorkflow.split("\n  compile_custom:\n", 1)[1].split("\n  build:\n", 1)[0]
    assert compileCustom.lstrip().startswith("if: github.event_name != 'workflow_dispatch' || inputs.commit != ''")
    candidateScript = compileCustom.split("python - <<'PY'\n", 1)[1].split("\n          PY", 1)[0]
    with tempfile.TemporaryDirectory(prefix="hds-candidate-configs-") as directory:
        subprocess.run([sys.executable, "-c", textwrap.dedent(candidateScript)], cwd=directory, check=True)
        for name, plugins in (("pr-ci.json", []), ("pr-ci-grinder.json", ["grind-by-weight"])):
            selection = json.loads((Path(directory) / ".pio.nosync" / name).read_text(encoding="utf-8"))
            assert selection == {"firmware_ref": "main", "features": [], "plugins": plugins}
            buildArgs = compileCustom.split(f"--config .pio.nosync/{name}\n", 1)[1].split("\n      - name:", 1)[0]
            assert '--source-commit "$CANDIDATE_COMMIT"' in buildArgs
            assert '--builder-commit "$CANDIDATE_COMMIT"' in buildArgs
    assert 'git tag v3.1.14 "${{ github.sha }}"' in verifyPlugins
    assert 'git tag v3.1.14 "${{ github.sha }}"' in compileCustom
    assert 'git tag v3.1.15 HEAD' in verifyPlugins
    assert 'git tag v3.1.15 HEAD' in compileCustom
    assert 'git tag v3.1.16 HEAD' in verifyPlugins
    assert 'git tag v3.1.16 HEAD' in compileCustom
    assert 'git tag v3.1.17 HEAD' in verifyPlugins
    assert 'git tag v3.1.17 HEAD' in compileCustom
    assert 'git tag v3.1.18 HEAD' in verifyPlugins
    assert 'git tag v3.1.18 HEAD' in compileCustom
    assert 'ref: ${{ inputs.commit || github.sha }}' in compileCustom
    assert 'CANDIDATE_COMMIT: ${{ inputs.commit || github.sha }}' in compileCustom
    assert 'refs/tags/v3.1.14^{commit}' not in compileCustom
    assert "if: github.event_name == 'workflow_dispatch' && inputs.commit == ''" in dispatchBuild
    subprocess.run(
        ["git", "apply", "--check", "--whitespace=error", str(patchPath)],
        cwd=ROOT,
        check=True,
    )
    with tempfile.TemporaryDirectory(prefix="hds-release-patches-") as directory:
        subprocess.run(["git", "clone", "--shared", "--quiet", "--no-checkout", str(ROOT), directory], check=True)
        for ref, path in manifest["patches"].items():
            if ref == "main":
                continue
            subprocess.run(["git", "checkout", "--quiet", "--detach", ref], cwd=directory, check=True)
            subprocess.run(["git", "apply", "--check", "--whitespace=error",
                            str(ROOT / "plugins" / "pressensor" / path)], cwd=directory, check=True)

    print("plugin CI contract tests passed")


if __name__ == "__main__":
    main()
