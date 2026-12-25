from pathlib import Path
import subprocess
import sys
import tempfile


ROOT = Path(__file__).resolve().parents[1]
UNITY = ROOT / ".pio.nosync/libdeps/native/Unity/src"
UNITY_SUITES = ("test_decent_protocol", "test_wifi_setup", "test_pull_ota_version", "test_mdns_name")
FLAGS = ("-O1", "-g", "-fno-omit-frame-pointer", "-fsanitize=address,undefined",
         "-fno-sanitize-recover=all")


def runSuite(build, name, *sources):
    print(f"ASan + UBSan: {name}", flush=True)
    executable = build / name
    subprocess.run(
        ["clang++", "-std=c++20", *FLAGS, "-I", ROOT / "include", "-I", UNITY,
         *sources, "-o", executable], check=True,
    )
    subprocess.run([executable], check=True)


def main():
    if not (UNITY / "unity.c").is_file():
        sys.exit("Unity sources missing; run pio test -e native first")
    with tempfile.TemporaryDirectory() as directory:
        build = Path(directory)
        unityObject = build / "unity.o"
        subprocess.run(["clang", *FLAGS, "-c", UNITY / "unity.c", "-o", unityObject], check=True)
        for suite in UNITY_SUITES:
            runSuite(build, suite, ROOT / "test" / suite / "test_main.cpp", unityObject)
        decent = ROOT / "tools/decent_host"
        runSuite(build, "test_decent_dispatch", "-I", decent, decent / "test_protocol.cpp")
        runSuite(build, "test_grinder_contract", ROOT / "tools/test_grinder_contract.cpp")
        print("All sanitizer suites passed")


if __name__ == "__main__":
    main()
