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
    assert 'git tag v3.1.16 HEAD' in pythonContracts
    assert 'git tag v3.1.17 HEAD' in pythonContracts
    assert 'git tag v3.1.18 HEAD' in pythonContracts
    assert 'git tag v3.2.0 HEAD' in pythonContracts
    detector = customWorkflow.split("\n  detect_plugins:\n", 1)[1].split("\n  verify_plugins:\n", 1)[0]
    assert "if: github.event_name == 'pull_request' || inputs.commit != ''" in detector
    for selector in (pythonContracts, detector):
        assert 'ref: ${{ inputs.commit || github.sha }}' in selector
        assert 'fetch-depth: 0' in selector
        assert 'BASE_SHA: ${{ github.event.pull_request.base.sha }}' in selector
        assert 'RELEASE_COMMIT: ${{ inputs.commit }}' in selector
        assert "run: python tools/ci_build_plan.py" in selector
    for checks in (detector, configuratorWorkflow):
        assert "python tools/test_" not in checks
        assert "node --test" not in checks
    assert "if: steps.plan.outputs.drs == 'true'\n        run: node plugins/hds-drs/test_web.cjs" in pythonContracts
    assert "if: github.event_name == 'pull_request' && steps.plan.outputs.webapps == 'true'" in pythonContracts
    assert "HEAD_SHA: ${{ github.sha }}" in pythonContracts
    assert "littlefs-python==" in pythonContracts
    assert "python tools/verify_changed_webapps.py --host" in pythonContracts
    assert "tools/verify_changed_webapps.py" not in customWorkflow
    for job, target in (("build", "stock"), ("energy-build", "energy"), ("native-tests", "native")):
        assert f"{target}: ${{{{ steps.plan.outputs.{target} }}}}" in pythonContracts
        assert f"  {job}:\n    needs: ai-documentation\n    if: needs.ai-documentation.outputs.{target} == 'true'" in firmwareWorkflow
    stockBuild = firmwareWorkflow.split("\n  build:\n", 1)[1].split("\n  energy-build:\n", 1)[0]
    energyBuild = firmwareWorkflow.split("\n  energy-build:\n", 1)[1]
    nativeTests = firmwareWorkflow.split("\n  native-tests:\n", 1)[1].split("\n  build:\n", 1)[0]
    assert firmwareWorkflow.count("pio run -e esp32s3\n") == 1
    assert "pio run -e esp32s3\n" not in customWorkflow
    layouts = nativeTests.split("if: needs.ai-documentation.outputs.layouts == 'true'", 1)[1]
    assert 'config["env:esp32s3"]["lib_deps"]' in layouts
    assert '"pio", "pkg", "install", "-e", "native", "--no-save", "--library", u8g2' in layouts
    for check in ("python tools/check_about_layout.py", "python tools/check_app_text_layout.py"):
        assert firmwareWorkflow.count(check) == 1, check
        assert f"{check} .pio.nosync/libdeps/native/U8g2/src/clib" in layouts
        assert check not in customWorkflow
    fixture = stockBuild.index("python tools/test_webapp_contract.py --buildfs")
    assert stockBuild.index("name: HDS-dependencies-") < stockBuild.index("--requirement requirements-custom-build.txt") < fixture
    for check in ("pio run -e esp32s3-no-grinder", "python tools/test_webapp_contract.py --buildfs",
                  "python tools/verify_changed_webapps.py --all"):
        assert f"if: inputs.commit != ''\n        run: {check}" in stockBuild
    assert stockBuild.count("pio run -e esp32s3-no-grinder\n") == 1
    assert "pio run -e esp32s3-energy-menu" not in stockBuild
    assert energyBuild.count("pio run -e esp32s3-energy-menu") == 1
    assert "pio run -e esp32s3 -t buildfs" in firmwareWorkflow
    assert "name: firmware (esp32s3)" in stockBuild
    assert "name: firmware (esp32s3-energy-menu)" in energyBuild
    assert read("constraints-pioarduino.txt").splitlines() == ["pioarduino==6.1.19"]
    nestedCoreConstraint = "UV_CONSTRAINT: ${{ github.workspace }}/constraints-pioarduino.txt"
    assert nestedCoreConstraint in stockBuild
    assert nestedCoreConstraint in energyBuild.split("\n  release-ready:", 1)[0]
    assert nestedCoreConstraint in customWorkflow.split("\njobs:", 1)[0]
    assert "for test in tools/test_*.py" in firmwareWorkflow

    assert "detect_plugins:" in customWorkflow
    assert "verify_plugins:" in customWorkflow
    assert "if: inputs.commit != '' || (github.event_name == 'pull_request' && needs.detect_plugins.outputs.matrix != '[]')" in customWorkflow
    assert "fromJSON(needs.detect_plugins.outputs.matrix)" in customWorkflow
    assert '--verify-plugin-environment "esp32s3-$PLUGIN_ID"' in customWorkflow
    assert "recommendedPluginSelection" in customWorkflow
    verifyPlugins = customWorkflow.split("\n  verify_plugins:\n", 1)[1].split("\n  compile_custom:\n", 1)[0]
    assert 'ref: ${{ inputs.commit || github.sha }}' in verifyPlugins
    assert 'CANDIDATE_COMMIT: ${{ inputs.commit || github.sha }}' in verifyPlugins
    assert 'RELEASE_COMMIT: ${{ inputs.commit }}' in verifyPlugins
    assert 'if [ "$FIRMWARE_REF" = "main" ]; then\n            source_args+=(--source-commit "$CANDIDATE_COMMIT")\n          fi' in verifyPlugins
    assert '"${source_args[@]}"' in verifyPlugins
    assert 'python tools/build_custom_firmware.py \\\n' in verifyPlugins
    assert "if: inputs.commit != '' && (matrix.plugin == 'pressensor' || matrix.plugin == 'hds-drs')" in verifyPlugins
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
        ("pressensor", "v3.2.0", [], ["pressensor", "grind-by-weight", "hds-drs", "default-web-apps"]),
        ("hds-drs", "v3.2.0", ["energy-menu"],
         ["pressensor", "grind-by-weight", "hds-drs", "default-web-apps"]),
    )
    for pluginId, ref, features, plugins in combinations:
        with tempfile.TemporaryDirectory(prefix="hds-plugin-config-") as directory:
            subprocess.run([sys.executable, "-c", textwrap.dedent(selectionScript)], cwd=directory,
                           env={**os.environ, "PYTHONPATH": str(ROOT / "tools"),
                                "PLUGIN_ID": pluginId, "FIRMWARE_REF": ref, "RELEASE_COMMIT": "1" * 40}, check=True)
            config = Path(directory) / ".pio.nosync/plugin-combined-ci.json"
            assert json.loads(config.read_text(encoding="utf-8")) == {
                "firmware_ref": ref, "features": features, "plugins": plugins,
            }
            minimalConfig = config.with_name("plugin-combined-minimal-ci.json")
            if pluginId == "pressensor" and ref in ("main", "v3.1.18", "v3.2.0"):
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
            "git() { case \"$*\" in 'rev-parse refs/tags/v3.1.17^{commit}'|'rev-parse refs/tags/v3.1.18^{commit}'|'rev-parse refs/tags/v3.2.0^{commit}');; *) return 1;; esac; "
            "printf '%s\\n' '" + "2" * 40 + "'; }\n"
        )
        for pluginId in ("pressensor", "grind-by-weight", "hds-drs"):
            for ref in ("main", "v3.1.14", "v3.1.15", "v3.1.16", "v3.1.17", "v3.1.18", "v3.2.0"):
                expected = ["tools/build_custom_firmware.py", "--config", ".pio.nosync/plugin-ci.json",
                            "--verify-plugin-environment", f"esp32s3-{pluginId}",
                            *(["--source-commit", "1" * 40] if ref == "main" else [])]
                isolated = expected.copy()
                if pluginId in ("pressensor", "hds-drs") and ref in ("main", "v3.1.17", "v3.1.18", "v3.2.0"):
                    configs = [".pio.nosync/plugin-combined-ci.json"]
                    if pluginId == "pressensor" and ref in ("main", "v3.1.18", "v3.2.0"):
                        configs = [*configs, ".pio.nosync/plugin-combined-minimal-ci.json"]
                    for config in configs:
                        expected = [*expected, "tools/build_custom_firmware.py", "--config", config,
                                    "--builder-commit", "1" * 40,
                                    "--source-commit", ("1" if ref == "main" else "2") * 40]
                for release, commands in (("", isolated), ("1" * 40, expected)):
                    result = subprocess.run([bash, "-e", "-c", stubs + script],
                        env={**os.environ, "PLUGIN_ID": pluginId, "FIRMWARE_REF": ref,
                             "CANDIDATE_COMMIT": "1" * 40, "RELEASE_COMMIT": release},
                        capture_output=True, text=True, check=True)
                    assert result.stdout.splitlines() == commands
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
    assert 'git tag v3.2.0' not in dispatchBuild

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
        "v3.2.0": "patches/v3.2.0.patch",
    }
    assert workerConfig["vars"]["ALLOWED_FIRMWARE_REFS"] == "main,v3.1.14,v3.1.14-preview.3,v3.1.14-preview.4,v3.1.15,v3.1.16,v3.1.17,v3.1.18,v3.2.0"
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
    ]
    assert changedPlugins.changedPluginMatrix([
        "plugins/default-web-apps/assets/index.html"
    ]) == []
    assert changedPlugins.changedPluginMatrix([
        "plugins/hds-drs/assets/wifi/index.html"
    ]) == []
    assert changedPlugins.changedPluginMatrix([
        "plugins/hds-drs/plugin.json"
    ]) == [
        {"plugin": "hds-drs", "firmware_ref": "main"},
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
    ]
    compileCustom = customWorkflow.split("\n  compile_custom:\n", 1)[1].split("\n  build:\n", 1)[0]
    assert "if: inputs.commit != '' || (github.event_name == 'pull_request' && needs.detect_plugins.outputs.custom != '[]')" in compileCustom
    assert "target: ${{ fromJSON(needs.detect_plugins.outputs.custom) }}" in compileCustom
    assert "TARGET: ${{ matrix.target }}" in compileCustom
    candidateScript = compileCustom.split("python - <<'PY'\n", 1)[1].split("\n          PY", 1)[0]
    for target, plugins in (("minimal", []), ("grinder", ["grind-by-weight"])):
        with tempfile.TemporaryDirectory(prefix="hds-candidate-configs-") as directory:
            subprocess.run([sys.executable, "-c", textwrap.dedent(candidateScript)], cwd=directory,
                           env={**os.environ, "TARGET": target}, check=True)
            selection = json.loads((Path(directory) / ".pio.nosync/pr-ci.json").read_text(encoding="utf-8"))
            assert selection == {"firmware_ref": "main", "features": [], "plugins": plugins}
    assert compileCustom.count("python tools/build_custom_firmware.py") == 1
    buildArgs = compileCustom.split("--config .pio.nosync/pr-ci.json\n", 1)[1]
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
    assert 'git tag v3.2.0 HEAD' in verifyPlugins
    assert 'git tag v3.1.18 HEAD' in compileCustom
    assert 'git tag v3.2.0 HEAD' in compileCustom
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
