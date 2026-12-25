import os
from pathlib import Path
import shutil
import subprocess
import tempfile


ROOT = Path(__file__).resolve().parents[1]


def section(path, start, end):
    source = (ROOT / path).read_text(encoding="utf-8")
    first = source.index(start)
    return source[first:source.index(end, first + len(start))]


def runCpp(*parts, includeDirs=(), standard="c++17"):
    compiler = shutil.which("g++") or shutil.which("clang++")
    if not compiler:
        raise RuntimeError("g++ or clang++ is required for the firmware host checks")
    with tempfile.TemporaryDirectory(prefix="hds-host-") as directory:
        executable = Path(directory) / ("check.exe" if os.name == "nt" else "check")
        subprocess.run(
            [compiler, f"-std={standard}", "-I", str(ROOT / "include"),
             *(f"-I{path}" for path in includeDirs), "-x", "c++", "-",
             "-o", str(executable)],
            input="\n".join(parts), text=True, encoding="utf-8", check=True, timeout=60,
        )
        subprocess.run([str(executable)], check=True, timeout=15)
