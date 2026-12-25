import argparse
import io
from pathlib import Path, PurePosixPath
import re
import subprocess
import tarfile


ROOT = Path(__file__).resolve().parents[1]
DESTINATION = ROOT / "docs" / "sofroniodrs"
PLUGIN = "plugins/hds-drs/"
SHARED = ("recording", "history", "trace-file", "recipes", "ghost", "drs-targets", "flow-practice")
POLICY = "default-src 'self'; img-src 'self' blob:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"


def pageFiles(ref):
    revision = subprocess.check_output(
        ["git", "rev-parse", "--verify", "--end-of-options", ref + "^{commit}"], cwd=ROOT, text=True
    ).strip()
    paths = {PLUGIN + "assets/" + name + ".js": "shared/" + name + ".js" for name in SHARED}
    archive = subprocess.check_output(
        ["git", "archive", "--format=tar", revision, PLUGIN + "external", *paths], cwd=ROOT
    )
    files = {}
    with tarfile.open(fileobj=io.BytesIO(archive), mode="r:") as source:
        for item in source:
            if not item.isfile():
                continue
            if item.name in paths:
                target = paths[item.name]
            else:
                path = PurePosixPath(item.name)
                if path.parent.as_posix() != PLUGIN + "external" or not re.fullmatch(r"[\w-]+(?:\.[\w-]+)*", path.name):
                    continue
                if path.name != "index.html" and not path.name.startswith("LICENSE-") and path.suffix not in {
                    ".js", ".css", ".webp", ".svg", ".woff2"
                }:
                    continue
                target = path.name
            files[target] = source.extractfile(item).read()
    html = files["index.html"].decode("utf-8")
    for original, target in paths.items():
        src = "../" + original.removeprefix(PLUGIN)
        if target not in files or html.count(f'src="{src}"') != 1:
            raise ValueError(f"Missing shared script: {src}")
        html = html.replace(f'src="{src}"', f'src="{target}"')
    charset = '<meta charset="utf-8">'
    if charset not in html or "../" in html or 'src="bluetooth.js"' not in html:
        raise ValueError("Unexpected DRS entry point")
    meta = f'<meta http-equiv="Content-Security-Policy" content="{POLICY}">'
    files["index.html"] = html.replace(charset, charset + "\n  " + meta).encode("utf-8")
    print(f"SofronioDRS: {len(files)} files from {revision}")
    return files


def main():
    parser = argparse.ArgumentParser(description="Stage the external Bluetooth dashboard for GitHub Pages.")
    parser.add_argument("ref", help="Reviewed Git revision containing plugins/hds-drs/external")
    parser.add_argument("--check", action="store_true", help="Verify without writing files")
    args = parser.parse_args()
    files = pageFiles(args.ref)
    existing = {p.relative_to(DESTINATION).as_posix() for p in DESTINATION.rglob("*") if p.is_file()}
    if extra := existing - files.keys():
        raise SystemExit(f"Review obsolete Pages files: {sorted(extra)}")
    for name, data in files.items():
        path = DESTINATION / name
        if path.resolve() != path:
            raise SystemExit(f"Unexpected link in Pages path: {name}")
        if path.is_file() and path.read_bytes() == data:
            continue
        if args.check:
            raise SystemExit(f"Missing or outdated: {name}")
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)


if __name__ == "__main__":
    main()
