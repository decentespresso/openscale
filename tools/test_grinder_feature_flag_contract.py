import os
import re
from pathlib import Path
import shutil
import subprocess
import tempfile

from configure_custom_build import writeHeader


ROOT = Path(__file__).resolve().parents[1]


def source(relative_path):
    return (ROOT / relative_path).read_text(encoding="utf-8")


def require(text, contents):
    assert text in contents, f"missing contract: {text}"


DIRECTIVE = re.compile(r"^\s*#\s*(if|ifdef|ifndef|elif|else|endif)\b(.*)$")


def is_grinder_condition(kind, expression, macro="HDS_ENABLE_GRINDER"):
    normalized = re.sub(r"\s+", "", expression)
    if kind == "ifdef":
        return normalized == macro
    if kind in ("if", "elif"):
        return normalized in (macro, f"defined({macro})")
    return False


def is_guarded_at(contents, offset, macro="HDS_ENABLE_GRINDER"):
    stack = []
    position = 0
    for line in contents.splitlines(keepends=True):
        if position >= offset:
            break
        directive = DIRECTIVE.match(line)
        if directive:
            kind, expression = directive.groups()
            if kind in ("if", "ifdef", "ifndef"):
                stack.append(is_grinder_condition(kind, expression, macro))
            elif kind == "elif":
                assert stack, "unbalanced preprocessor elif"
                stack[-1] = is_grinder_condition(kind, expression, macro)
            elif kind == "else":
                assert stack, "unbalanced preprocessor else"
                stack[-1] = False
            elif kind == "endif":
                assert stack, "unbalanced preprocessor endif"
                stack.pop()
        position += len(line)
    return any(stack)


def require_guarded(contents, text):
    matches = list(re.finditer(re.escape(text), contents))
    assert matches, f"missing guarded contract: {text}"
    for match in matches:
        assert is_guarded_at(contents, match.start()), f"unguarded grinder contract: {text}"


def require_guarded_rejects_sibling():
    contents = """#if HDS_ENABLE_GRINDER
value();
#endif
value();
#if OTHER_FEATURE
other();
#endif
"""
    try:
        require_guarded(contents, "value();")
    except AssertionError:
        return
    raise AssertionError("guard contract accepted a sibling occurrence")


def verify_feature_defaults():
    compiler = os.environ.get("CXX") or shutil.which("g++") or shutil.which("clang++")
    if not compiler:
        raise SystemExit("A C++ compiler is required (g++, clang++, or CXX).")
    with tempfile.TemporaryDirectory(prefix="hds-grinder-flags-") as directory:
        for flags, features, grinder, wifi in (
            ([], [], 1, 1),
            (["-DHDS_ENABLE_GRINDER=0"], [], 0, 1),
            (["-DHDS_CUSTOM_BUILD=1"], [], 0, 0),
            (["-DHDS_CUSTOM_BUILD=1"], ["grinder"], 1, 0),
        ):
            writeHeader({"firmware_ref": "main", "features": features, "plugins": []}, Path(directory))
            harness = '#include "hds_features.h"\n' + f"""
static_assert(HDS_FEATURE_GRINDER == {grinder});
static_assert(HDS_ENABLE_GRINDER == {grinder});
static_assert(HDS_FEATURE_WIFI == {wifi});
"""
            subprocess.run([compiler, "-std=c++17", "-fsyntax-only", "-x", "c++",
                            "-I", str(ROOT / "include"), "-I", directory, *flags, "-"],
                           input=harness, text=True, check=True)


def main():
    config = source("include/config.h")
    platformio = source("platformio.ini")
    hds = source("src/hds.ino")
    menu = source("include/menu.h")
    parameter = source("include/parameter.h")
    power = source("include/power.h")
    wifi = source("src/wifi_setup.cpp")
    wifi_header = source("include/wifi_setup.h")

    require_guarded_rejects_sibling()
    verify_feature_defaults()

    require('#include "hds_features.h"', config)
    normal = platformio.split("[env:esp32s3]", 1)[1].split("[env:esp32s3-no-grinder]", 1)[0]
    no_grinder_environment = platformio.split("[env:esp32s3-no-grinder]", 1)[1].split("[env:", 1)[0]
    custom_environment = platformio.split("[env:esp32s3-custom]", 1)[1].split("[env:native]", 1)[0]
    assert "HDS_ENABLE_GRINDER" not in normal
    assert "HDS_ENABLE_GRINDER" not in custom_environment
    require("extends = env:esp32s3", no_grinder_environment)
    require("${env:esp32s3.build_flags}", no_grinder_environment)
    require("-DHDS_ENABLE_GRINDER=0", no_grinder_environment)

    require_guarded(hds, '#include "grinder_runtime.h"')
    require_guarded(hds, "grinderPrepareForShutdown();")
    require_guarded(power, "grinderPrepareForShutdown();")
    for text in (
        "grinderLoadSettings();",
        "grinderRuntimeBegin();",
        "grinderRuntimeTick(f_displayedValue);",
        "drawGrinder();",
    ):
        require_guarded(hds, text)
    require_guarded(menu, '#include "grinder_runtime.h"')
    for text in ("menuGrinder", '"Grind by weight"', "grinderSetActionMessage"):
        require_guarded(menu, text)
    for text in (
        "GrinderSettings grinderSettings",
        "GrinderRuntime grinderRuntime",
        "GrinderBleTransport grinderBleTransport",
        "grinderBleMux",
        "f_grinder_fast_weight",
        "grinderFastWeightSequence",
    ):
        require_guarded(parameter, text)
    require_guarded(power, "beforeDeepSleepFlush")

    require("bool wifiEnsureMdnsReadyForSta()", wifi)
    require('MDNS.addService("decentscale", "tcp", 80)', wifi)
    require("g_mdnsAdvertisePending", wifi)
    require("bool wifiEnsureMdnsReadyForSta();", wifi_header)
    assert "HDS_ENABLE_GRINDER" not in wifi
    assert "#ifdef HDS_ENABLE_GRINDER" not in "".join((hds, menu, parameter, power))

    print("grinder feature flag contract tests passed")


if __name__ == "__main__":
    main()
