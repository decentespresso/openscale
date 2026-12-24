import json
from pathlib import Path
import shutil
import tempfile
from unittest import TestCase
from unittest.mock import patch

import configure_custom_build as builder
from firmware_host import ROOT, runCpp
from stage_stock_assets import stageStockAssets


def checkFeatures(root):
    runCpp("""
        #include "hds_features.h"
        static_assert(HDS_ENABLE_HDS_DRS && HDS_ENABLE_GRINDER);
        static_assert(!HDS_ENABLE_ENERGY_MENU && !HDS_CUSTOM_BUILD);
        int main() {}
    """)
    for plugins in ([], ["grind-by-weight"], ["hds-drs"], ["grind-by-weight", "hds-drs"]):
        config = builder.resolveBuild({"firmware_ref": "main", "features": [], "plugins": plugins})
        assert not config["patches"]
        builder.writeHeader(config, root)
        runCpp(f"""
            #define HDS_CUSTOM_BUILD 1
            #include "hds_features.h"
            static_assert(HDS_ENABLE_GRINDER == {int("grind-by-weight" in plugins)});
            static_assert(HDS_ENABLE_HDS_DRS == {int("hds-drs" in plugins)});
            static_assert(HDS_FEATURE_WIFI == HDS_ENABLE_HDS_DRS);
            static_assert(HDS_FEATURE_WEBSERVER == HDS_ENABLE_HDS_DRS);
            static_assert(HDS_FEATURE_WEBSOCKET == HDS_ENABLE_HDS_DRS);
            static_assert(HDS_FEATURE_LITTLEFS == HDS_ENABLE_HDS_DRS);
            int main() {{}}
        """, includeDirs=[root])


def checkStockAssets(root):
    for plugin in ("default-web-apps", "grind-by-weight", "hds-drs"):
        shutil.copytree(ROOT / "plugins" / plugin, root / "plugins" / plugin,
                        ignore=shutil.ignore_patterns("*.gz"))
    workspace = root / ".pio.nosync"
    customData = workspace / "custom-data"
    customData.mkdir(parents=True)
    sentinel = customData / "index.html"
    sentinel.write_bytes(b"custom")
    (root / "custom-build.json").write_bytes(b"not a stock input")
    with patch.object(builder, "ROOT", customData.resolve()):
        with TestCase().assertRaisesRegex(ValueError, "firmware checkout"):
            stageStockAssets(root)
    assert not (workspace / "stock-data").exists()
    with patch.object(builder, "ROOT", root.resolve()):
        stock = stageStockAssets(root)
        assert stock == workspace / "stock-data"
        (stock / "obsolete.js").write_bytes(b"stale")
        stageStockAssets(root)
        assert not (stock / "obsolete.js").exists()
    assert sentinel.read_bytes() == b"custom" and not (workspace / "generated").exists()
    original = root / "plugins/default-web-apps/assets"
    for path in original.rglob("*"):
        if path.is_file():
            assert (stock / path.relative_to(original)).read_bytes() == path.read_bytes()
    app = stock / "apps/hds-drs"
    assert json.loads((stock / "webapps.json").read_bytes()) == {
        "schema": 1,
        "apps": [{"id": "hds-drs", "name": "SofronioDRS", "href": "/apps/hds-drs/index.html"}],
    }
    assert (app / "index.html").read_bytes() == (root / "plugins/hds-drs/assets/wifi/index.html").read_bytes()
    assert {path.name for path in app.glob("*.js")} == {"dashboard.js"}
    assert b"function wifiTransport" in (app / "dashboard.js").read_bytes()
    assert not (app / "wifi").exists()


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="stock-drs-") as directory:
        root = Path(directory).resolve()
        checkFeatures(root)
        checkStockAssets(root)
    print("Stock and custom DRS gates and isolated LittleFS staging passed")
