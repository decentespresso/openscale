import argparse
import json
import os
from pathlib import Path
import subprocess
import tempfile

import ci_build_plan as ci
import configure_custom_build as customBuild
import list_changed_patch_plugins as plugins


ROOT = Path(__file__).resolve().parents[1]


def verify(paths):
    pluginIds = ci.changedWebapps(paths, customBuild.loadPluginCatalog())
    for pluginId in pluginIds:
        with tempfile.TemporaryDirectory(prefix="webapp-build-") as temporaryDirectory:
            configPath = Path(temporaryDirectory) / "selection.json"
            configPath.write_text(json.dumps({
                "firmware_ref": "main", "features": [], "plugins": [pluginId],
            }), encoding="utf-8")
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
    args = parser.parse_args()
    verify(None if args.all else plugins.changedPaths(os.environ["BASE_SHA"], os.environ["HEAD_SHA"]))
