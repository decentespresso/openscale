import argparse
import json
from pathlib import Path
import re
import subprocess

import configure_custom_build as customBuild


ROOT = Path(__file__).resolve().parents[1]
SHA_PATTERN = re.compile(r"^[0-9a-f]{40}$")


def changedPaths(base, head, repositoryRoot=ROOT):
    if not SHA_PATTERN.fullmatch(base) or not SHA_PATTERN.fullmatch(head):
        raise ValueError("base and head must be full lowercase SHA-1 values")
    result = subprocess.run(
        [
            "git",
            "diff",
            "--name-only",
            "--no-renames",
            "-z",
            f"{base}...{head}",
            "--",
        ],
        cwd=repositoryRoot,
        check=True,
        capture_output=True,
        encoding="utf-8",
        errors="surrogateescape",
    )
    return result.stdout.rstrip("\0").split("\0") if result.stdout else []


def changedPluginIds(paths):
    pluginIds = set()
    for path in paths:
        parts = path.replace("\\", "/").split("/")
        if len(parts) >= 3 and parts[0] == "plugins" and customBuild.ID_PATTERN.fullmatch(parts[1]):
            pluginIds.add(parts[1])
    return sorted(pluginIds)


def affectedPluginIds(pluginCatalog, changedIds):
    affected = set(changedIds) & set(pluginCatalog)
    while True:
        expanded = affected | {
            pluginId
            for pluginId, (manifest, _, _) in pluginCatalog.items()
            if set(manifest["depends_on"]) & affected
        }
        if expanded == affected:
            return sorted(affected)
        affected = expanded


def pluginBuildRefs(pluginId, pluginCatalog):
    manifest, _, patches = pluginCatalog[pluginId]
    refs = set(patches)
    if pluginId == "hds-drs":
        refs.update(set(manifest["firmware_refs"]).intersection(customBuild.DRS_BUILTIN_REFS))
    return refs


def releasePluginMatrix(pluginCatalog):
    return [
        {"plugin": pluginId, "firmware_ref": ref}
        for pluginId in sorted(pluginCatalog)
        for ref in sorted(pluginBuildRefs(pluginId, pluginCatalog))
        if "-preview." not in ref
    ]


def changedPluginMatrix(paths, pluginCatalog=None):
    if pluginCatalog is None:
        pluginCatalog = customBuild.loadPluginCatalog()
    paths = {path.replace("\\", "/") for path in paths}
    targets = set()
    for changed in changedPluginIds(paths):
        if changed not in pluginCatalog:
            continue
        prefix = f"plugins/{changed}/"
        manifest = pluginCatalog[changed][0]
        editedRefs = {
            ref for ref, patch in manifest.get("patches", {}).items()
            if prefix + patch in paths and "-preview." not in ref
        }
        for pluginId in affectedPluginIds(pluginCatalog, [changed]):
            available = pluginBuildRefs(pluginId, pluginCatalog)
            refs = editedRefs.intersection(available)
            if prefix + "plugin.json" in paths:
                if "main" in available:
                    refs.add("main")
                else:
                    refs.update(ref for ref in available if "-preview." not in ref)
            targets.update((pluginId, ref) for ref in refs)
    return [{"plugin": pluginId, "firmware_ref": ref} for pluginId, ref in sorted(targets)]


def writeGithubOutput(path, matrix):
    serialized = json.dumps(matrix, separators=(",", ":"))
    with path.open("a", encoding="utf-8") as output:
        output.write(f"count={len(matrix)}\n")
        output.write(f"matrix={serialized}\n")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", required=True)
    parser.add_argument("--head", required=True)
    parser.add_argument("--github-output", type=Path)
    args = parser.parse_args()
    try:
        matrix = changedPluginMatrix(changedPaths(args.base, args.head))
    except (ValueError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"changed plugin detection failed: {error}\n")
    if args.github_output:
        writeGithubOutput(args.github_output, matrix)
    print(json.dumps(matrix, sort_keys=True))


if __name__ == "__main__":
    main()
