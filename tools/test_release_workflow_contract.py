import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import configparser
import re
import textwrap
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[1]
WORKFLOW = ROOT / ".github" / "workflows" / "release.yml"
CONFIG = ROOT / "include" / "config.h"
BUILD_METADATA = ROOT / "git_rev_macro.py"
NIGHTLY_WORKFLOW = ROOT / ".github" / "workflows" / "nightly.yml"
OTA_WORKFLOW = ROOT / ".github" / "workflows" / "ota-contracts.yml"
PLATFORMIO_CONFIG = ROOT / "platformio.ini"
PLATFORMIO_REQUIREMENTS = ROOT / "requirements-platformio.txt"


def assert_contains(text, needle):
    if needle not in text:
        raise AssertionError(f"release workflow missing {needle}")


def assert_not_contains(text, needle):
    if needle in text:
        raise AssertionError(f"release workflow still contains {needle}")


def assert_before(text, left, right):
    left_index = text.find(left)
    right_index = text.find(right)
    if left_index < 0 or right_index < 0 or left_index >= right_index:
        raise AssertionError(f"expected {left} before {right}")


def testPreflightArtifactSha(nightly):
    step = nightly.split("        id: slugify\n", 1)[1].split("\n      - name:", 1)[0]
    command = step.split("run:", 1)[1].strip()
    script = textwrap.dedent(command[1:]) if command.startswith("|") else command
    commit = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    callerSha = ("1" if commit[0] != "1" else "2") * 40
    bash = "C:/Program Files/Git/bin/bash.exe" if os.name == "nt" else "bash"
    with tempfile.TemporaryDirectory() as directory:
        output = Path(directory) / "github-output"
        subprocess.run(
            [bash, "-e", "-o", "pipefail", "-c", script],
            cwd=ROOT,
            env={**os.environ, "GITHUB_SHA": callerSha, "GITHUB_OUTPUT": output.as_posix()},
            check=True,
            capture_output=True,
            text=True,
        )
        assert output.read_text(encoding="utf-8") == f"sha={commit[:7]}\n", (
            "preflight artifact SHA must identify the checked-out candidate, not the caller"
        )
    assert_contains(nightly, "name: HDS-snapshot-esp32s3-${{ steps.slugify.outputs.sha }}")
    assert_contains(nightly, "name: HDS-dependencies-esp32s3-${{ steps.slugify.outputs.sha }}")


def testReleaseProgramPreservation(workflow):
    step = workflow.split("      - name: Build PlatformIO Project\n", 1)[1].split("\n      - name:", 1)[0]
    script = textwrap.dedent(step.split("        run: |\n", 1)[1])
    bash = "C:/Program Files/Git/bin/bash.exe" if os.name == "nt" else "bash"
    with tempfile.TemporaryDirectory() as directory:
        root = Path(directory)
        stub = root / "pio.py"
        stub.write_text(textwrap.dedent('''\
            from pathlib import Path
            import shutil
            import sys
            build = Path('.pio.nosync/build/esp32s3')
            if 'buildfs' in sys.argv:
                shutil.rmtree(build)
                build.mkdir(parents=True)
                (build / 'littlefs.bin').write_bytes(b'filesystem')
            else:
                build.mkdir(parents=True)
                for name, data in (('firmware.bin', b'FW: 3.1.16'), ('bootloader.bin', b'bootloader'), ('partitions.bin', b'partitions')):
                    (build / name).write_bytes(data)
            '''), encoding="utf-8")
        subprocess.run([bash, "-e", "-o", "pipefail", "-c",
                        'pio() { "$TEST_PYTHON" "$TEST_PIO" "$@"; }\n' + script],
                       cwd=root, check=True, capture_output=True, text=True,
                       env={**os.environ, "TEST_PYTHON": Path(sys.executable).as_posix(),
                            "TEST_PIO": stub.as_posix(), "HDS_FIRMWARE_VERSION": "3.1.16"})
        build = root / ".pio.nosync/build/esp32s3"
        for name, data in (("firmware.bin", b"FW: 3.1.16"), ("bootloader.bin", b"bootloader"),
                           ("partitions.bin", b"partitions"), ("littlefs.bin", b"filesystem")):
            assert (build / name).read_bytes() == data, name


def testReleasePreflights(workflow, ota, releaseBuild):
    assert_contains(releaseBuild, 'needs: [resolve, preflight, custom-preflight, ota-preflight]')
    assert_not_contains(releaseBuild, '    if:')
    assert_not_contains(workflow, 'macos-preflight')
    for job, name in (('preflight', 'nightly'), ('custom-preflight', 'custom-build'),
                      ('ota-preflight', 'ota-contracts')):
        call = workflow.split(f'\n  {job}:\n', 1)[1].split('\n\n', 1)[0]
        assert_contains(call, 'needs: resolve')
        assert_contains(call, f'uses: ./.github/workflows/{name}.yml')
        assert_contains(call, 'commit: ${{ inputs.expected_commit }}')
        assert_not_contains(call, 'secrets:')
        assert_not_contains(call, '    if:')

    assert_contains(ota, '  workflow_dispatch:')
    assert_contains(ota, '  workflow_call:\n    inputs:\n      commit:\n        type: string\n        required: true')
    assert_not_contains(ota, "python tools/test_generate_release_manifest.py")
    headers = ota.split('\n  public-key-header-platforms:\n', 1)[1]
    matrix = ("${{ fromJSON(github.event_name == 'workflow_dispatch' && inputs.commit == '' "
              """&& '["macos-latest"]' || '["ubuntu-latest", "windows-latest"]') }}""")
    assert_contains(' '.join(headers.split()), matrix)
    assert_contains(headers, 'runs-on: ${{ matrix.os }}')
    assert_contains(headers, 'ref: ${{ inputs.commit || github.sha }}')
    assert_not_contains(headers, '    if:')
    assert_not_contains(headers, 'continue-on-error:')
    for script in ('tools/test_ota_public_key_header.py', 'tools/test_custom_ota_public_key_header.py',
                   'ota_public_key_header.py'):
        assert_contains(headers, f'python {script}')


def testFirmwareGate(nightly):
    assert_contains(nightly, 'needs: [ai-documentation, native-tests, build, energy-build]')
    assert_contains(nightly, 'if: always()')
    assert_contains(nightly, 'EVENT: ${{ github.event_name }}')
    gate = nightly.split('\n  release-ready:\n', 1)[1].split("python - <<'PY'\n", 1)[1]
    gate = compile(textwrap.dedent(gate.rsplit('\n          PY', 1)[0]), "nightly.yml:release-ready", "exec")

    def accepts(event, results):
        with patch.object(os, "environ", {"RESULTS": json.dumps(results), "EVENT": event}):
            try:
                exec(gate, {})
            except SystemExit as error:
                return error.code in (None, 0)
        return True

    targets = {"native-tests": "native", "build": "stock", "energy-build": "energy"}
    for event, selected in (
        ("workflow_dispatch", set(targets)),
        ("push", {"native-tests", "build"}),
        ("pull_request", {"native-tests"}),
        ("pull_request", {"native-tests", "build"}),
        ("pull_request", {"native-tests", "energy-build"}),
        ("pull_request", set(targets)),
        ("pull_request", set()),
    ):
        results = {job: {"result": "success" if job in selected else "skipped"} for job in targets}
        results["ai-documentation"] = {
            "result": "success",
            "outputs": {key: str(job in selected and event == "pull_request").lower() for job, key in targets.items()},
        }
        for job in results:
            for result in ("success", "failure", "cancelled", "skipped"):
                changed = {**results, job: {**results[job], "result": result}}
                assert accepts(event, changed) == (changed == results), (event, changed)


def main():
    config = CONFIG.read_text(encoding="utf-8")
    text = WORKFLOW.read_text(encoding="utf-8")
    testReleaseProgramPreservation(text)
    previousTagInput = text.split("      previous_tag:\n", 1)[1].split("      bootstrap_catalog:\n", 1)[0]
    assert re.search(r"^\s+default: v[0-9]+\.[0-9]+\.[0-9]+$", previousTagInput, re.MULTILINE)
    assert_contains(text, 'TAG: ${{ github.event.inputs.tag }}')
    nightly = NIGHTLY_WORKFLOW.read_text(encoding="utf-8")
    ota = OTA_WORKFLOW.read_text(encoding="utf-8")
    assert_contains(text, '[[ ! "$TAG" =~ ^v?[0-9]+\\.[0-9]+\\.[0-9]+(-(preview|rc)\\.[0-9]+)?$ ]]')
    assert_contains(text, 'RELEASE_FLAGS=(--prerelease --latest=false)')
    assert_contains(text, '"${RELEASE_FLAGS[@]}"')
    assert_contains(text, 'preview tag predates exact-version rollback lookup')
    assert_contains(text, "grep -Fxq '#define HDS_OTA_RELEASE_RECOVERY_VERSION 1' include/pull_ota_version.h")
    assert_not_contains(text, 'grep -Fq "pullOtaVersionIsRelease"')
    assert_contains(text, 'git rev-parse --verify --end-of-options "refs/tags/$TAG^{commit}"')
    assert_contains(text, 'git checkout --detach "$TAG_COMMIT"')
    assert_contains(text, "tag $TAG predates the three-key OTA migration")
    assert_contains(text, "tag $TAG predates the release version injection migration")
    assert_contains(text, 'grep -Fq "HDS_FIRMWARE_VERSION" git_rev_macro.py || ! grep -Fq "HDS_FIRMWARE_VERSION" include/config.h')
    assert_contains(text, "tag $TAG predates the dependency pin migration")
    assert_contains(text, '[ ! -f requirements-platformio.txt ]')
    assert_contains(text, "python tools/write_ota_public_key_header.py")
    assert_contains(text, "python tools/write_custom_ota_public_key_header.py")
    assert_contains(text, 'echo "HDS_FIRMWARE_VERSION=${TAG#v}" >> "$GITHUB_ENV"')
    assert_contains(text, "HDS_OTA_SIGNING_KEY_PEM secret is required")
    assert_contains(text, "keys/ota/hds_ota_manifest_public_key_{1..3}.pem")
    assert_contains(text, "gh release list")
    assert_contains(text, "gh release download")
    assert_contains(text, "previous-release/manifest.json")
    assert_contains(text, "previous-release/manifest.sig")
    assert_contains(text, "openssl dgst -sha256 -verify")
    assert_contains(text, "--previous-manifest previous-release/manifest.json")
    assert_contains(text, "--catalog-min-version v3.1.13")
    assert_contains(text, 'grep -aFq "FW: $HDS_FIRMWARE_VERSION" .pio.nosync/build/esp32s3/firmware.bin')
    assert_contains(text, "python tools/generate_release_manifest.py --tag \"$TAG\" --output-dir release-files --catalog --catalog-min-version v3.1.13")
    assert_contains(text, "gh release create")
    assert_contains(text.split('gh release create "$TAG"', 1)[1].split('gh release upload', 1)[0], '--verify-tag')
    assert_contains(text, "--draft")
    assert_contains(text, "gh release upload")
    assert_contains(text, "release-files/littlefs.bin")
    assert_contains(text, "release-files/manifest.sig")
    assert_contains(text, "release-files/manifest.json")
    assert_contains(text, "verifyManifestSignature previous-release/manifest.json previous-release/manifest.sig")
    assert_contains(text, "release-files/dependencies.txt")
    assert_contains(text, "verifyManifestSignature release-files/manifest.json release-files/manifest.sig")
    assert_not_contains(text, "gh release edit")
    assert_not_contains(text, "--draft=false")
    assert_contains(text, 'gh release download "$TAG" --repo "$GITHUB_REPOSITORY" --dir downloaded-release')
    assert_before(text, 'gh release upload "$TAG" release-files/manifest.json', 'python tools/verify_release_assets.py')
    assert_before(text, 'python tools/verify_release_assets.py', 'python tools/release_publication.py evidence')
    assert_before(text, 'python tools/release_publication.py evidence', 'python tools/release_publication.py verify-draft')
    assert_before(text, "openssl dgst -sha256 -verify", "python tools/generate_release_manifest.py")
    assert_before(text, "tag $TAG predates the three-key OTA migration", "python tools/write_ota_public_key_header.py")
    assert_before(text, "tag $TAG predates the release version injection migration", "python tools/write_ota_public_key_header.py")
    assert_before(text, "tag $TAG predates the dependency pin migration", "python -m pip install --requirement requirements-platformio.txt")
    assert_before(text, "python tools/write_ota_public_key_header.py", "verifyManifestSignature previous-release/manifest.json")
    assert_before(text, 'echo "HDS_FIRMWARE_VERSION=${TAG#v}"', "pio run -e esp32s3")
    assert_before(text, 'grep -aFq "FW: $HDS_FIRMWARE_VERSION"', "python tools/generate_release_manifest.py")
    assert_before(text, "python tools/generate_release_manifest.py", "verifyManifestSignature release-files/manifest.json")
    assert_before(text, "verifyManifestSignature release-files/manifest.json", "gh release create")
    assert_before(text, "release-files/manifest.sig", "release-files/manifest.json")
    publish = (ROOT / ".github/workflows/publish-release.yml").read_text(encoding="utf-8")
    releaseBuild = text.split('\n  build-and-release:\n', 1)[1].split('\n    steps:\n', 1)[0]
    testReleasePreflights(text, ota, releaseBuild)
    assert_contains(releaseBuild, 'UV_CONSTRAINT: ${{ github.workspace }}/constraints-pioarduino.txt')
    assert_contains(text, 'test "$TAG_COMMIT" = "$EXPECTED_COMMIT"')
    assert_contains(text, 'if [ "$PREVIOUS_TAG" != "$EXPECTED_PREVIOUS_TAG" ]')
    for workflow in (text, publish):
        for value in ('environment: firmware-release', 'group: firmware-release', 'cancel-in-progress: false',
                      'test "$GITHUB_REF" = refs/heads/main', 'persist-credentials: false'):
            assert_contains(workflow, value)
    assert_contains(publish, 'python tools/release_publication.py publish')
    assert_contains(publish, '--evidence-sha256 "$EVIDENCE_SHA256"')
    assert_not_contains(publish, 'pio run')
    assert_not_contains(publish, 'HDS_OTA_SIGNING_KEY_PEM')
    assert_contains(nightly, 'workflow_call:')
    assert nightly.count('ref: ${{ inputs.commit || github.sha }}') == 4
    testPreflightArtifactSha(nightly)
    testFirmwareGate(nightly)
    assert_contains(nightly, 'for test in tools/test_*.py; do')
    assert_contains(nightly, 'node --test cloudflare/custom-build-worker/test/*.test.mjs')
    assert_not_contains(text, "git rev-parse ${{ github.event.inputs.tag }}")
    assert_not_contains(text, "gh release create ${{ github.event.inputs.tag }}")
    assert_not_contains(text, '--tag "${{ github.event.inputs.tag }}"')
    assert_not_contains(text, "HDS_OTA_MANIFEST_PUBLIC_KEY_PEM")
    assert_not_contains(text, "HDS_CUSTOM_OTA_SIGNING_KEY_PEM")
    assert_not_contains(text, "ota_public.pem")
    assert_not_contains(text, "littlefs_required")
    assert_not_contains(text, "LITTLEFS_REQUIRED")
    assert_not_contains(text, "HDS_LITTLEFS_REQUIRED")
    assert_not_contains(text, "test_catalog_" + "min_version")
    assert_not_contains(text, "TEST_CATALOG_" + "MIN_VERSION")

    assert_contains(config, '#define LINE1 (char*)"FW: " HDS_FIRMWARE_VERSION')
    environment = {**os.environ, "HDS_FIRMWARE_VERSION": "9.8.7"}
    result = subprocess.run(
        [sys.executable, str(BUILD_METADATA)],
        cwd=ROOT,
        env=environment,
        capture_output=True,
        text=True,
    )
    if result.returncode != 0 or '-DHDS_FIRMWARE_VERSION="9.8.7"' not in result.stdout:
        raise AssertionError("build metadata did not emit the firmware version macro")
    environment["HDS_FIRMWARE_VERSION"] = "3.1.14-custom"
    result = subprocess.run(
        [sys.executable, str(BUILD_METADATA)],
        cwd=ROOT,
        env=environment,
        capture_output=True,
        text=True,
    )
    if result.returncode != 0 or '-DHDS_FIRMWARE_VERSION="3.1.14-custom"' not in result.stdout:
        raise AssertionError("build metadata did not accept the custom suffix")
    for invalidVersion in (
        "v9.8.7", "9.8.7-Preview.1", "9.8.7-preview..1", "9.8.7-preview/1",
        "9.8.7-.preview", "9.8.7-preview.",
    ):
        environment["HDS_FIRMWARE_VERSION"] = invalidVersion
        result = subprocess.run(
            [sys.executable, str(BUILD_METADATA)],
            cwd=ROOT,
            env=environment,
            capture_output=True,
            text=True,
        )
        if result.returncode == 0:
            raise AssertionError(f"build metadata accepted invalid firmware version {invalidVersion}")

    with tempfile.TemporaryDirectory() as tempDir:
        root = Path(tempDir)
        buildDir = root / "build"
        outputDir = root / "release-files"
        buildDir.mkdir()
        (buildDir / "firmware.bin").write_bytes(b"firmware")
        (buildDir / "littlefs.bin").write_bytes(b"littlefs")
        environment = {
            key: value
            for key, value in os.environ.items()
            if key not in {"HDS_OTA_SIGNING_KEY_FILE", "HDS_OTA_SIGNING_KEY_PEM", "HDS_RELEASE_NOTES_URL"}
        }
        result = subprocess.run(
            [
                sys.executable,
                str(ROOT / "tools" / "generate_release_manifest.py"),
                "--tag",
                "v9.8.7",
                "--build-dir",
                str(buildDir),
                "--output-dir",
                str(outputDir),
                "--repository",
                "decentespresso/openscale",
            ],
            cwd=ROOT,
            env=environment,
            capture_output=True,
            text=True,
        )
        if result.returncode != 0:
            raise AssertionError(result.stderr)
        manifest = json.loads((outputDir / "manifest.json").read_text(encoding="utf-8"))
        if manifest["version"] != "9.8.7":
            raise AssertionError("release workflow did not normalize manifest version")
        expectedReleaseUrl = "https://github.com/decentespresso/openscale/releases/tag/v9.8.7"
        if manifest["release_notes_url"] != expectedReleaseUrl:
            raise AssertionError("release workflow stripped v from release notes URL")
        expectedFirmwareUrl = "https://github.com/decentespresso/openscale/releases/download/v9.8.7/firmware.bin"
        if manifest["firmware"]["url"] != expectedFirmwareUrl:
            raise AssertionError("release workflow stripped v from firmware URL")

    for workflow in (text, nightly):
        assert_contains(workflow, "python -m pip install --requirement requirements-platformio.txt")
        assert_contains(workflow, "hashFiles('platformio.ini', 'requirements-platformio.txt')")
        assert_contains(workflow, "pio pkg list -e")
        assert_not_contains(workflow, "pip install --upgrade platformio")
    assert_contains(ota, '- "platformio.ini"')
    assert_contains(ota, '- "requirements-platformio.txt"')
    assert_not_contains(ota, "pio run -e")
    assert_not_contains(ota, "python -m pip install --requirement requirements-platformio.txt")
    snapshotArtifact = nightly.split("name: HDS-snapshot-", 1)[1].split("- name: Save dependency inventory", 1)[0]
    for filename in ("firmware.bin", "bootloader.bin", "partitions.bin", "littlefs.bin"):
        assert_contains(snapshotArtifact, f".pio.nosync/artifacts/esp32s3/{filename}")
    assert_contains(snapshotArtifact, "if-no-files-found: error")
    firmwareCopy = "cp .pio.nosync/build/esp32s3/{firmware.bin,bootloader.bin,partitions.bin} .pio.nosync/artifacts/esp32s3/"
    assert_before(nightly, "pio run -e esp32s3\n", firmwareCopy)
    assert_before(nightly, firmwareCopy, "pio run -e esp32s3-no-grinder")
    assert_before(nightly, "pio run -e esp32s3 -t buildfs", "cp .pio.nosync/build/esp32s3/littlefs.bin .pio.nosync/artifacts/esp32s3/")
    assert_not_contains(snapshotArtifact, "dependencies.txt")
    assert_contains(nightly, "name: HDS-dependencies-")
    assert_contains(nightly, ".pio.nosync/build/esp32s3/dependencies.txt")
    requirements = PLATFORMIO_REQUIREMENTS.read_text(encoding="utf-8").splitlines()
    if requirements != ["platformio==6.1.19"]:
        raise AssertionError("PlatformIO Core must be pinned exactly")
    config = configparser.ConfigParser(interpolation=None)
    config.read(PLATFORMIO_CONFIG, encoding="utf-8")
    tlsSettings = {
        "CONFIG_MBEDTLS_ASYMMETRIC_CONTENT_LEN=y",
        "CONFIG_MBEDTLS_SSL_IN_CONTENT_LEN=16384",
        "CONFIG_MBEDTLS_SSL_OUT_CONTENT_LEN=4096",
    }
    sdkSettings = config["env:esp32s3"]["custom_sdkconfig"].splitlines()
    if "CONFIG_ESP_WIFI_CSI_ENABLED=n" not in sdkSettings:
        raise AssertionError("WiFi must not allocate unused channel state information buffers")
    if not tlsSettings.issubset(sdkSettings):
        raise AssertionError("OTA TLS must retain 16 KiB receive and 4 KiB transmit records")
    if "${env:esp32s3.custom_sdkconfig}" not in config["env:esp32s3-pm-capable"]["custom_sdkconfig"].splitlines():
        raise AssertionError("PM-capable builds must inherit the stock SDK settings")
    dependencies = tuple(
        dependency.strip()
        for dependency in config["env:esp32s3"]["lib_deps"].splitlines()
        if dependency.strip()
    )
    registryPin = re.compile(r"[^/\s]+/.+ @ [0-9]+\.[0-9]+\.[0-9]+$")
    gitPin = re.compile(r"https://github\.com/.+\.git#[0-9a-f]{40}$")
    for dependency in dependencies:
        if registryPin.fullmatch(dependency) is None and gitPin.fullmatch(dependency) is None:
            raise AssertionError(f"dependency is not pinned exactly: {dependency}")

    print("release workflow contract tests passed")

if __name__ == "__main__":
    main()
