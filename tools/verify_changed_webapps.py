import argparse
import csv
import json
import os
from pathlib import Path
import runpy
import subprocess
import tempfile

import ci_build_plan as ci
import configure_custom_build as customBuild
import list_changed_patch_plugins as plugins


ROOT = Path(__file__).resolve().parents[1]
BLOCK_SIZE = 4096


def filesystemBlocks():
    table = ROOT / customBuild.partitionMetadata(ROOT)["path"]
    with table.open(encoding="utf-8", newline="") as stream:
        size, = (
            int(row[4], 0) for row in csv.reader(stream, skipinitialspace=True)
            if len(row) >= 5 and row[1] == "data" and row[2] in ("spiffs", "littlefs")
        )
    if not 2 * BLOCK_SIZE <= size <= 8 * 1024 * 1024 or size % BLOCK_SIZE:
        raise ValueError(f"invalid filesystem partition size: {size}")
    return size // BLOCK_SIZE


def checkHostImage(data):
    from littlefs import LittleFS

    image = LittleFS(
        block_size=BLOCK_SIZE, block_count=filesystemBlocks(), read_size=1, prog_size=1,
        cache_size=BLOCK_SIZE, lookahead_size=32, block_cycles=500, name_max=64,
        disk_version=0x00020001, mount=False,
    )
    image.format()
    image.mount()
    files = {}
    for path in data.rglob("*"):
        name = path.relative_to(data).as_posix()
        if path.is_dir():
            image.makedirs(name, exist_ok=True)
        else:
            with image.open(name, "wb") as target:
                target.write(path.read_bytes())
            files[name] = path
        image.setattr(name, "t", int(path.stat().st_mtime).to_bytes(4, "little"))
    image.unmount()
    image.mount()
    if not files:
        raise ValueError("empty webapp image")
    for name, path in files.items():
        with image.open(name, "rb") as source:
            if source.read() != path.read_bytes():
                raise ValueError(f"LittleFS readback mismatch: {name}")
    print(f"verified {len(files)} files in {image.used_block_count}/{image.block_count} LittleFS blocks")
    image.unmount()


def verify(paths, host=False):
    pluginIds = ci.changedWebapps(paths, customBuild.loadPluginCatalog())
    for pluginId in pluginIds:
        print(f"checking {pluginId} filesystem", flush=True)
        with tempfile.TemporaryDirectory(prefix="webapp-build-") as temporaryDirectory:
            configPath = Path(temporaryDirectory) / "selection.json"
            configPath.write_text(json.dumps({
                "firmware_ref": "main", "features": [], "plugins": [pluginId],
            }), encoding="utf-8")
            if host:
                workspace = Path(temporaryDirectory)
                customBuild.configure(configPath, workspace)
                data = workspace / "custom-data"
                runpy.run_path(str(ROOT / "gzip_web_assets.py"))["syncGzipAssets"](data)
                checkHostImage(data)
            else:
                customBuild.resolveConfiguration(configPath)
                environment = {**os.environ, "HDS_CUSTOM_BUILD_CONFIG": str(configPath)}
                subprocess.run(
                    ["pio", "run", "-e", "esp32s3-custom", "-t", "buildfs"],
                    cwd=ROOT, env=environment, check=True,
                )
    print(f"verified {len(pluginIds)} webapp filesystem selections")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--all", action="store_true")
    parser.add_argument("--host", action="store_true")
    args = parser.parse_args()
    paths = None if args.all else plugins.changedPaths(os.environ["BASE_SHA"], os.environ["HEAD_SHA"])
    verify(paths, args.host)
