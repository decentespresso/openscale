import argparse
import hashlib
import os
from pathlib import Path
import platform
import shutil
import subprocess
import sys
import tarfile
import tempfile
from urllib.request import urlopen


ROOT = Path(__file__).resolve().parents[1]
REQUIRED = ("wifi_switch.h", "timing.h", "pull_ota_catalog.h", "app_prompt_scroll.h",
            "integration_state.h", "energy_policy.h", "energy_runtime_policy.h")
ADVISORY = ("decent_protocol_frame.h", "wifi_credentials.h",
            "pull_ota_version.h", "mdns_name.h", "grinder_protocol.h")
HEADERS = REQUIRED + ADVISORY
TAG = "safe-c-v0.5.25"
PACKAGE = "safe-c-linux-x86_64"
SHA256 = "902d6ab879e05eb13f149ac84e5c226a95b63653e124588a20df1375ba88bf1f"


def downloadCompiler(directory):
    if sys.platform != "linux" or platform.machine() != "x86_64":
        raise RuntimeError("--download requires x86-64 Linux; otherwise supply --compiler")
    archive = directory / f"{PACKAGE}.tar.gz"
    url = f"https://github.com/safe-c-project/safe-c/releases/download/{TAG}/{archive.name}"
    print(f"Downloading {url}", flush=True)
    with urlopen(url, timeout=60) as response, archive.open("wb") as output:
        shutil.copyfileobj(response, output)
    with archive.open("rb") as source:
        if hashlib.file_digest(source, "sha256").hexdigest() != SHA256:
            raise RuntimeError("Safe C++ archive checksum mismatch; refusing to extract")
    with tarfile.open(archive, "r:gz") as package:
        package.extractall(directory, filter="data")
    return directory / PACKAGE / "bin" / "safec++"


def verifyChecker(command):
    prefix = "#include <vector>\nint f() { std::vector<int> v{1}; int &x = v[0]; "
    for edit in ("", "v.push_back(2);"):
        result = subprocess.run(
            [*command, "-"], cwd=ROOT, text=True, capture_output=True,
            input=prefix + edit + "return x; }\n",
        )
        if not edit and result.returncode:
            raise RuntimeError(f"valid C++ probe failed:\n{result.stderr}")
        if edit and (result.returncode != 1 or "points into 'v'" not in result.stderr):
            raise RuntimeError(f"expected Safe C++ invalidated-reference diagnostic:\n{result.stderr}")


def checkHeaders(compiler, headers, ci=False):
    command = [compiler, "-std=c++20", "-fsyntax-only", "-x", "c++"]
    verifyChecker(command)
    summary = ["### Safe C++", "", "| Header | Policy | Result |", "| --- | --- | --- |"]
    failed = False
    for header in headers:
        source = "tools/safe_cpp/catalog.cpp" if header == "pull_ota_catalog.h" else f"include/{header}"
        if not (ROOT / source).is_file() or not (ROOT / "include" / header).is_file():
            raise RuntimeError(f"missing input for {header}: {source}")
        required = not ci or header in REQUIRED
        policy = "Required" if required else "Advisory"
        print(f"Checking {source} ({policy})", flush=True)
        result = subprocess.run(
            [*command, "-Iinclude", "-ferror-limit=0", "-fno-color-diagnostics", source],
            cwd=ROOT, text=True, stderr=subprocess.PIPE,
        )
        sys.stderr.write(result.stderr)
        status = "Clean"
        if result.returncode:
            errors = result.stderr.count(": error:")
            if result.returncode != 1 or not errors:
                raise RuntimeError(f"compiler failed for {header} (exit {result.returncode})")
            status = f"Diagnostics: {errors}"
            if required:
                failed = True
            elif os.environ.get("GITHUB_ACTIONS"):
                print(f"::warning file=include/{header}::Safe C++ reported {errors} advisory diagnostics")
        summary.append(f"| `{header}` | {policy} | {status} |")
    report = "\n".join(summary)
    print(report)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with Path(os.environ["GITHUB_STEP_SUMMARY"]).open("a", encoding="utf-8") as output:
            print(report, file=output)
    return int(failed)


def main():
    parser = argparse.ArgumentParser(description="Check isolated OpenScale headers with Safe C++.")
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--download", action="store_true", help="use a temporary verified Linux package")
    source.add_argument("--compiler", help="use an existing safec++ executable")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--header", choices=HEADERS, help="strictly check one header")
    mode.add_argument("--ci", action="store_true", help="enforce required headers and report advisory findings")
    args = parser.parse_args()
    try:
        with tempfile.TemporaryDirectory() as directory:
            compiler = downloadCompiler(Path(directory)) if args.download else args.compiler
            return checkHeaders(compiler, (args.header,) if args.header else HEADERS, ci=args.ci)
    except (OSError, RuntimeError, tarfile.TarError) as error:
        print(f"Safe C++ check incomplete: {error}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
