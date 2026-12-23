from firmware_host import ROOT, runCpp, section
from test_usb_text_actions_contract import block_after


def main():
    manifest = (ROOT / "include/pull_ota_manifest.h").read_text(encoding="utf-8")
    runCpp(
        r"""
        #include <cassert>
        #include <string>
        #include "pull_ota_version.h"

        class String : public std::string {
        public:
          using std::string::string;
          void trim() {
            const auto first = find_first_not_of(" \t\r\n");
            if (first == npos) { clear(); return; }
            erase(find_last_not_of(" \t\r\n") + 1);
            erase(0, first);
          }
        };
        struct PullOtaManifest { String version, minFrom; };
        constexpr const char *HDS_OTA_MIN_INSTALL_VERSION = "3.1.13";
        String currentVersion;
        String pullOtaCurrentVersion() { return currentVersion; }
        """,
        section("include/pull_ota_manifest.h", "bool pullOtaVersionLooksStable(", "bool pullOtaUrlAllowed("),
        "bool pullOtaReleaseCanRunFromCurrent(const PullOtaManifest &manifest) {" +
        block_after(manifest, "bool pullOtaReleaseCanRunFromCurrent(") + "}",
        r"""
        int main() {
          PullOtaManifest offered{" 3.1.18 ", " 3.1.15 "};
          for (const char *version : {"", "3.1", "3.1.15junk", "3.1.14"}) {
            currentVersion = version;
            assert(!pullOtaReleaseCanRunFromCurrent(offered));
          }
          for (const char *version : {"3.1.15", "v3.1.15-preview.1", "3.1.15-main-custom", "3.1.16"}) {
            currentVersion = version;
            assert(pullOtaReleaseCanRunFromCurrent(offered));
          }
          offered.minFrom = "";
          currentVersion = "";
          assert(pullOtaReleaseCanRunFromCurrent(offered));
          offered.version = "3.1.12";
          assert(!pullOtaReleaseCanRunFromCurrent(offered));
          offered.version = "";
          assert(!pullOtaReleaseCanRunFromCurrent(offered));
          offered.version = "3.1.13";
          assert(pullOtaReleaseCanRunFromCurrent(offered));
        }
        """,
    )
    print("OTA minimum version rejects unknown and too-old versions, while preserving valid suffixes")


if __name__ == "__main__":
    main()
