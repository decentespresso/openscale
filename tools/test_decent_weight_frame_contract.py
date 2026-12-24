from configure_custom_build import DEFAULT_FIRMWARE_VERSION_PATTERN
from firmware_host import ROOT, runCpp


HOST = ROOT / "tools/decent_host"


def main():
    header = (ROOT / "include/config.h").read_text(encoding="utf-8")
    version = DEFAULT_FIRMWARE_VERSION_PATTERN.search(header).group(1)
    runCpp(f'#define HDS_FIRMWARE_VERSION "{version}"',
           (HOST / "test_protocol.cpp").read_text(encoding="utf-8"),
           includeDirs=(HOST,), standard="c++20")
    print(f"Decent framing, dispatch and response checks passed for {version}")


if __name__ == "__main__":
    main()
