import gzip
import hashlib
import re
from io import BytesIO
from pathlib import Path


ORIGINAL_HTML_SHA256 = "ea436d037d692a9a73e96e60e84102f9de4fde489b0336dc1424fc40ca18299b"
PORTAL_CHANGES = (
    (b"R(c.target.result)", b"R(new Uint8Array(c.target.result))"),
    (b"Update Successful", b"Update successful. The scale is restarting automatically."),
)
PORTAL_ARRAY = re.compile(
    r"\bELEGANT_HTML\[(\d+)\]\s+PROGMEM\s*=\s*\{([\d,\s]+)\}"
)
PORTAL_DECLARATION = re.compile(r"(?<=extern const uint8_t ELEGANT_HTML\[)\d+(?=\];)")


def patchedHtml(html):
    script = Path("tools/elegant_littlefs.js").read_bytes().replace(b"\r\n", b"\n")
    changes = PORTAL_CHANGES + (
        (b"LittleFS / SPIFFS", b"App files (littlefs.bin)"),
        (b"N(l[0])", b'return document.getElementById("otaMode").value==="fs"?uploadAppFiles(l[0]):N(l[0])'),
        (b"window.resetView=G;", b"window.resetView=G;\n" + script),
    )
    original = html
    for before, after in changes:
        original = original.replace(after, before, 1)
    if hashlib.sha256(original).hexdigest() != ORIGINAL_HTML_SHA256:
        raise ValueError("Expected the pinned ElegantOTA 3.1.7 browser portal")
    patched = original
    for before, after in changes:
        if original.count(before) != 1:
            raise ValueError(f"Expected a unique portal marker: {before!r}")
        patched = patched.replace(before, after, 1)
    return patched


def replaceText(path, text):
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(text, encoding="ascii", newline="\n")
    temporary.replace(path)


def patchPortal(sourceDir):
    sourcePath = sourceDir / "elop.cpp"
    headerPath = sourceDir / "elop.h"
    source = sourcePath.read_text(encoding="ascii")
    header = headerPath.read_text(encoding="ascii")
    array = PORTAL_ARRAY.search(source)
    declaration = PORTAL_DECLARATION.search(header)
    if array is None or declaration is None:
        raise ValueError("Expected the ElegantOTA 3.1.7 embedded portal array and declaration")

    payload = bytes(map(int, re.findall(r"\d+", array[2])))
    if len(payload) != int(array[1]):
        raise ValueError("ElegantOTA portal array length does not match the compressed data")
    html = gzip.decompress(payload)
    patched = patchedHtml(html)
    if patched != html:
        output = BytesIO()
        with gzip.GzipFile(fileobj=output, mode="wb", mtime=0) as archive:
            archive.write(patched)
        payload = output.getvalue()
        rows = "\n".join(
            ",".join(map(str, payload[index:index + 32])) + ","
            for index in range(0, len(payload), 32)
        )
        replacement = f"ELEGANT_HTML[{len(payload)}] PROGMEM = {{\n{rows}\n}}"
        replaceText(sourcePath, source[:array.start()] + replacement + source[array.end():])

    size = str(len(payload))
    if declaration[0] != size:
        replaceText(headerPath, header[:declaration.start()] + size + header[declaration.end():])


try:
    Import("env")
except NameError:
    pass
else:
    if not env.IsCleanTarget() and not env.IsIntegrationDump():
        patchPortal(Path(env.subst("$PROJECT_LIBDEPS_DIR/$PIOENV/ElegantOTA/src")))
