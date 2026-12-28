from pathlib import Path
import re
import shutil
import subprocess
import tempfile


ROOT = Path(__file__).resolve().parents[1]


def main():
    source = (ROOT / "include/littlefs_upload.h").read_text(encoding="utf-8")
    harness = (ROOT / "tools/test_ota_littlefs_upload.cpp").read_text(encoding="utf-8")
    compiler = shutil.which("g++") or shutil.which("clang++")
    assert compiler, "A C++17 compiler is required"
    with tempfile.TemporaryDirectory() as directory:
        binary = Path(directory) / "littlefs.exe"
        subprocess.run(
            [compiler, "-std=c++17", "-Wall", "-Wextra", "-Werror", "-x", "c++", "-", "-o", str(binary)],
            input=harness.replace('#include "littlefs_upload.h"', re.sub(r"^#include .*", "", source, flags=re.M)),
            text=True, check=True,
        )
        subprocess.run([str(binary)], check=True)
    print("LittleFS browser upload, local consent, interruption and repair checks passed")


if __name__ == "__main__":
    main()
