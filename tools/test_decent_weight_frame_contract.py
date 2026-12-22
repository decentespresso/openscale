from firmware_host import ROOT, runCpp


HOST = ROOT / "tools/decent_host"


def main():
    runCpp((HOST / "test_protocol.cpp").read_text(encoding="utf-8"),
           includeDirs=(HOST,), standard="c++20")
    print("Decent framing, dispatch and response checks passed")


if __name__ == "__main__":
    main()
