import json
from pathlib import Path
import tempfile
from unittest.mock import patch

import configure_custom_build as customBuild


def writeConfig(root, features, plugins, firmwareRef=customBuild.FIRMWARE_REFS[0]):
    path = root / "custom-build.json"
    path.write_text(json.dumps({
        "firmware_ref": firmwareRef,
        "features": features,
        "plugins": plugins,
    }), encoding="utf-8")
    return path


def pluginManifest(pluginId="code-plugin", **overrides):
    manifest = {
        "schema": 2,
        "id": pluginId,
        "name": "Code Plugin",
        "description": "Test plugin with an approved patch.",
        "tooltip": "Used to verify the plugin package contract.",
        "version": "1.0.0",
        "firmware_refs": [customBuild.FIRMWARE_REFS[0]],
        "requires": [],
        "conflicts": [],
        "patches": {},
        "budget": {
            "firmware_flash_bytes": 0,
            "static_ram_bytes": 0,
            "littlefs_bytes": 0,
        },
    }
    return {**manifest, **overrides}


def writePlugin(root, manifest, files=None):
    pluginDir = root / "plugins" / manifest["id"]
    pluginDir.mkdir(parents=True, exist_ok=True)
    (pluginDir / "plugin.json").write_text(json.dumps(manifest), encoding="utf-8")
    for relativePath, contents in (files or {}).items():
        path = pluginDir / relativePath
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(contents, encoding="utf-8")


def assertRejected(action):
    try:
        action()
    except ValueError:
        return
    raise AssertionError("invalid plugin input accepted")


def testTemporaryPluginValidation():
    with tempfile.TemporaryDirectory() as temporaryDirectory:
        root = Path(temporaryDirectory)
        valid = pluginManifest(
            firmware_refs=["v3.1.13"],
            patches={"v3.1.13": "patches/v3.1.13.patch"},
        )
        writePlugin(root, valid, {"patches/v3.1.13.patch": "diff --git a/a b/a\n"})
        with patch.object(customBuild, "ROOT", root), patch.object(
            customBuild, "FIRMWARE_REFS", (*customBuild.FIRMWARE_REFS, "v3.1.13")
        ):
            manifest, assets, patches = customBuild.loadPlugin("code-plugin", "v3.1.13")
            assert manifest["version"] == "1.0.0"
            assert assets == []
            assert patches["v3.1.13"].is_file()
            assertRejected(customBuild.buildBrowserCatalog)
            assert customBuild.resolveConfiguration(
                writeConfig(root, [], ["code-plugin"], "v3.1.13")
            )["plugins"][0]["id"] == "code-plugin"
            assertRejected(lambda: customBuild.resolveConfiguration(
                writeConfig(root, [], ["missing-plugin"])
            ))
            assertRejected(lambda: customBuild.resolveConfiguration(
                writeConfig(root, [], [], "v9.0.0")
            ))

            writePlugin(root, pluginManifest(pluginId="dependency"))
            writePlugin(root, pluginManifest(depends_on=["dependency"]))
            resolved = customBuild.resolveConfiguration(writeConfig(root, [], ["code-plugin"]))
            assert [plugin["id"] for plugin in resolved["plugins"]] == [
                "dependency", "code-plugin",
            ]
            writePlugin(root, pluginManifest(pluginId="alpha"))
            writePlugin(root, pluginManifest(pluginId="bravo", depends_on=["delta"]))
            writePlugin(root, pluginManifest(pluginId="charlie", depends_on=["alpha"]))
            writePlugin(root, pluginManifest(pluginId="delta"))
            roots = customBuild.resolveConfiguration(
                writeConfig(root, [], ["bravo", "charlie"])
            )
            closure = customBuild.resolveConfiguration(
                writeConfig(root, [], ["alpha", "bravo", "charlie", "delta"])
            )
            assert [plugin["id"] for plugin in roots["plugins"]] == [
                "alpha", "delta", "bravo", "charlie",
            ]
            assert [plugin["id"] for plugin in roots["plugins"]] == [
                plugin["id"] for plugin in closure["plugins"]
            ]
            writePlugin(root, pluginManifest(depends_on=["dependency"]))
            writePlugin(root, pluginManifest(pluginId="dependency", depends_on=["code-plugin"]))
            assertRejected(customBuild.loadPluginCatalog)
            writePlugin(root, pluginManifest(pluginId="dependency"))
            writePlugin(root, pluginManifest(recommends={
                "features": [], "plugins": ["missing-plugin"],
            }))
            assertRejected(customBuild.loadPluginCatalog)
            writePlugin(root, pluginManifest(
                firmware_refs=["v3.1.13"], depends_on=["dependency"],
            ))
            assertRejected(customBuild.loadPluginCatalog)

            firmwareRef = customBuild.FIRMWARE_REFS[0]
            writePlugin(root, pluginManifest(patches={firmwareRef: "../escape.patch"}))
            assertRejected(lambda: customBuild.loadPlugin("code-plugin", firmwareRef))

            writePlugin(root, pluginManifest(assets=[]))
            assertRejected(lambda: customBuild.loadPlugin("code-plugin", firmwareRef))

            writePlugin(root, pluginManifest(firmware_refs=["unknown-ref"]))
            assertRejected(lambda: customBuild.loadPlugin("code-plugin"))

            writePlugin(root, pluginManifest(conflicts=["missing-plugin"]))
            assertRejected(customBuild.loadPluginCatalog)
            for overrides in (None, [], {"unknown": []}, {firmwareRef: "bad"},
                              {firmwareRef: ["code-plugin"]}, {firmwareRef: ["bad/id"]},
                              {firmwareRef: ["other", "other"]}, {firmwareRef: ["missing-plugin"]}):
                writePlugin(root, pluginManifest(conflicts_by_ref=overrides))
                assertRejected(customBuild.loadPluginCatalog)

            invalidBudget = {
                "firmware_flash_bytes": True,
                "static_ram_bytes": 0,
                "littlefs_bytes": 0,
            }
            writePlugin(root, pluginManifest(budget=invalidBudget))
            assertRejected(lambda: customBuild.loadPlugin("code-plugin"))

            writePlugin(root, pluginManifest(conflicts=["other-plugin"]))
            writePlugin(root, pluginManifest(pluginId="other-plugin"))
            assertRejected(lambda: customBuild.resolveConfiguration(
                writeConfig(root, [], ["code-plugin", "other-plugin"])
            ))
            writePlugin(root, pluginManifest(
                pluginId="compatibility-middle", depends_on=["code-plugin"],
            ))
            writePlugin(root, pluginManifest(
                pluginId="compatibility-root",
                depends_on=["compatibility-middle", "other-plugin"],
            ))
            resolved = customBuild.resolveConfiguration(
                writeConfig(root, [], ["compatibility-root"])
            )
            assert {plugin["id"] for plugin in resolved["plugins"]} >= {
                "code-plugin", "other-plugin", "compatibility-root",
            }
            writePlugin(root, pluginManifest(
                pluginId="compatibility-root",
                recommends={"features": [], "plugins": ["code-plugin", "other-plugin"]},
            ))
            catalog = customBuild.loadPluginCatalog()
            recommendation = customBuild.recommendedPluginSelection(
                catalog, "compatibility-root", firmwareRef
            )
            assert recommendation == {
                "firmware_ref": firmwareRef,
                "features": [],
                "plugins": ["compatibility-root", "code-plugin", "other-plugin"],
            }
            customBuild.resolveConfiguration(writeConfig(
                root, recommendation["features"], recommendation["plugins"]
            ))

            writePlugin(root, pluginManifest(conflicts_features=["wifi"]))
            assertRejected(lambda: customBuild.resolveConfiguration(
                writeConfig(root, ["webserver"], ["code-plugin"])
            ))

            writePlugin(root, pluginManifest(requires=["webserver"], conflicts_features=["wifi"]))
            assertRejected(customBuild.loadPluginCatalog)

            writePlugin(root, pluginManifest(conflicts_features=["wifi"], recommends={
                "features": ["webserver"], "plugins": [],
            }))
            assertRejected(customBuild.loadPluginCatalog)

            writePlugin(root, pluginManifest(depends_on=["dependency"]))
            writePlugin(root, pluginManifest(pluginId="dependency", conflicts=["code-plugin"]))
            customBuild.loadPluginCatalog()

            writePlugin(root, pluginManifest())
            writePlugin(root, pluginManifest(pluginId="dependency"))
            stableFeatures = {
                **customBuild.FEATURES,
                "stable-only": ("HDS_FEATURE_STABLE_ONLY", (), ("v3.1.13",)),
            }
            with patch.object(customBuild, "FEATURES", stableFeatures):
                assertRejected(lambda: customBuild.resolveConfiguration(
                    writeConfig(root, ["stable-only"], [], firmwareRef)
                ))


def main():
    pluginIds = [
        path.parent.name
        for path in sorted((customBuild.ROOT / "plugins").glob("*/plugin.json"))
    ]
    assert len(pluginIds) == len(set(pluginIds))
    assert all(customBuild.ID_PATTERN.fullmatch(pluginId) for pluginId in pluginIds)
    for pluginId in pluginIds:
        manifest, _, _ = customBuild.loadPlugin(pluginId)
        for firmwareRef in customBuild.FIRMWARE_REFS:
            if firmwareRef in manifest["firmware_refs"]:
                customBuild.loadPlugin(pluginId, firmwareRef)
            else:
                assertRejected(lambda ref=firmwareRef: customBuild.loadPlugin(pluginId, ref))
    generatedCatalog = customBuild.buildBrowserCatalog()
    pageCatalog = json.loads(
        (customBuild.ROOT / "docs" / "custom-build" / "catalog.json").read_text(encoding="utf-8")
    )
    serviceCatalog = json.loads(
        (customBuild.ROOT / "docs" / "custom-build" / "service-catalog.json").read_text(
            encoding="utf-8"
        )
    )
    assert pageCatalog == generatedCatalog, (
        "browser catalog is stale; run python tools/configure_custom_build.py "
        "--catalog-output docs/custom-build/catalog.json "
        "--service-catalog-output docs/custom-build/service-catalog.json"
    )
    assert serviceCatalog == customBuild.buildServiceCatalog()
    assert pageCatalog["catalog_revision"] == serviceCatalog["catalog_revision"]
    assert len(pageCatalog["catalog_revision"]) == 64
    assert generatedCatalog["firmware_refs"] == list(customBuild.BROWSER_FIRMWARE_REFS)
    assert customBuild.BROWSER_FIRMWARE_REFS == (
        "v3.2.0", "v3.1.18", "v3.1.17", "v3.1.16", "v3.1.15", "v3.1.14", "main",
    )
    assert customBuild.FIRMWARE_REFS == (
        "v3.1.14", "v3.1.14-preview.3", "v3.1.14-preview.4", "main",
        "v3.1.15", "v3.1.16", "v3.1.17", "v3.1.18", "v3.2.0",
    )
    assert serviceCatalog["firmware_refs"] == list(customBuild.FIRMWARE_REFS)
    assert pageCatalog["firmware_refs"][0] == "v3.2.0"
    assert serviceCatalog["firmware"]["v3.1.15"]["custom_version"] == "3.1.15-custom"
    assert customBuild.customFirmwareVersion("v3.1.15", "") == "3.1.15-custom"
    assert serviceCatalog["firmware"]["v3.1.16"]["custom_version"] == "3.1.16-custom"
    assert customBuild.customFirmwareVersion("v3.1.16", "") == "3.1.16-custom"
    assert serviceCatalog["firmware"]["v3.1.17"]["custom_version"] == "3.1.17-custom"
    assert customBuild.customFirmwareVersion("v3.1.17", "") == "3.1.17-custom"
    assert serviceCatalog["firmware"]["v3.1.18"]["custom_version"] == "3.1.18-custom"
    assert serviceCatalog["firmware"]["v3.2.0"]["custom_version"] == "3.2.0-custom"
    assert pageCatalog["custom_ota_signing_key_generation"] == 1
    assert serviceCatalog["custom_ota_signing_key_generation"] == 1
    assert all(
        feature["firmware_refs"] == list(customBuild.FIRMWARE_REFS)
        for feature in generatedCatalog["features"]
    )
    assert {
        feature["id"] for feature in generatedCatalog["features"] if feature.get("default")
    } == customBuild.DEFAULT_FEATURES
    assert [
        plugin["id"] for plugin in generatedCatalog["plugins"] if plugin.get("default")
    ] == ["default-web-apps"]
    pageRoot = customBuild.ROOT / "docs" / "custom-build"
    indexPage = (pageRoot / "index.html").read_text(encoding="utf-8")
    appScript = (pageRoot / "app.js").read_text(encoding="utf-8")
    fleetScript = (pageRoot / "fleet.js").read_text(encoding="utf-8")
    assert 'type="module" src="app.js?v=43"' in indexPage
    assert 'href="styles.css?v=19"' in indexPage
    assert 'href="fleet.css?v=9"' in indexPage
    assert 'href="preview.css?v=2"' in indexPage
    assert 'href="guide.css?v=1"' in indexPage
    assert 'guide.mjs?v=1' in appScript
    assert 'id="plugin-preview"' in indexPage
    assert 'id="plugin-preview-handbook"' in indexPage
    assert 'data-preview-plugin' in appScript
    assert 'data-handbook-plugin' in appScript
    assert 'data-recommend-plugin' in appScript
    assert 'id="request-build"' in indexPage
    assert "catalog-data" not in indexPage
    assert 'fetch("catalog.json"' in appScript
    assert "openscale-custom-builds.odevstudio.workers.dev" in appScript
    assert "catalog.features.filter(item => !item.hidden)" in appScript
    assert "buildEstimate(result, currentSelection)" in appScript
    assert 'build-estimate.mjs?v=2' in appScript
    assert "error.status === 429" in appScript
    assert "weekly build limit" in appScript.lower()
    assert "daily build limit" not in appScript.lower()
    assert "plugins: [plugin.id, ...plugin.recommends.plugins]" in appScript
    assert "firmwareRefLabel(ref)" in appScript
    assert "firmwareRefLabel(selected.firmware_ref)" in appScript
    assert 'selection.mjs?v=7' in appScript
    assert 'fleet.js?v=18' in appScript
    assert 'fleetPanel.hidden = installMethod !== "wifi"' in appScript
    assert "sessionStorage.setItem(storageKey" not in fleetScript
    assert "localStorage.setItem(storageKey" in fleetScript
    assert 'readStoredKey("sessionStorage", storageKey, 2)' in fleetScript
    assert 'removeStoredKey("localStorage", storageKey)' in fleetScript
    assert 'removeStoredKey("localStorage", legacyStorageKey)' in fleetScript
    assert "manifest_url" not in appScript
    energyMenu = next(feature for feature in generatedCatalog["features"] if feature["id"] == "energy-menu")
    assert energyMenu["name"] == "Energy Saving Beta"
    grinderFeature = next(feature for feature in generatedCatalog["features"] if feature["id"] == "grinder")
    grindByWeight = next(plugin for plugin in generatedCatalog["plugins"] if plugin["id"] == "grind-by-weight")
    pressensor = next(plugin for plugin in generatedCatalog["plugins"] if plugin["id"] == "pressensor")
    assert grinderFeature["name"] == "Grind by weight core"
    assert grinderFeature["hidden"] is True
    bleGrinderRefs = ("main", "v3.1.18", "v3.2.0")
    assert grinderFeature["requires_by_ref"] == {ref: [] for ref in bleGrinderRefs}
    assert serviceCatalog["features"]["grinder"] == {
        "firmware_refs": list(customBuild.FIRMWARE_REFS),
        "requires_by_ref": {
            ref: [] if ref in bleGrinderRefs else grinderFeature["requires"]
            for ref in customBuild.FIRMWARE_REFS
        },
    }
    assert grindByWeight["name"] == "Grind by weight"
    assert grindByWeight["requires"] == ["grinder"]
    assert grindByWeight["conflicts"] == ["pressensor"]
    assert grindByWeight["presentation"]["handbook"].startswith("plugin-media/grind-by-weight/")
    assert pressensor["conflicts"] == ["grind-by-weight"]
    assert grindByWeight["firmware_refs"] == list(customBuild.FIRMWARE_REFS)
    assert pressensor["firmware_refs"] == list(customBuild.FIRMWARE_REFS)
    assert set(serviceCatalog["plugins"]["pressensor"]["patches"]) == set(customBuild.FIRMWARE_REFS)
    assert serviceCatalog["firmware"]["v3.1.14"]["custom_version"] == (
        "3.1.14-custom"
    )
    assert grindByWeight["recommends"] == {
        "features": ["pull-ota"],
        "plugins": ["default-web-apps"],
    }
    assert customBuild.customFirmwareVersion("v3.1.14", "") == "3.1.14-custom"
    assert customBuild.customFirmwareVersion(
        "v3.1.14-preview.3", '#define HDS_FIRMWARE_VERSION "3.1.14"'
    ) == "3.1.14-preview.3-custom"
    assert serviceCatalog["firmware"]["v3.1.14-preview.3"]["custom_version"] == "3.1.14-preview.3-custom"
    assert customBuild.customFirmwareVersion("v3.1.14-preview.4", "") == "3.1.14-preview.4-custom"
    assert serviceCatalog["firmware"]["v3.1.14-preview.4"]["custom_version"] == "3.1.14-preview.4-custom"
    for base, tag in (("3.1.16", "3.1.15"), ("9.8.7", "4.5.6")):
        header = f'#define HDS_FIRMWARE_VERSION "{base}"'
        assert customBuild.customFirmwareVersion("main", header) == f"{base}-main-custom"
        assert customBuild.customFirmwareVersion(f"v{tag}", header) == f"{tag}-custom"
    config = (customBuild.ROOT / "include/config.h").read_text(encoding="utf-8")
    base = customBuild.DEFAULT_FIRMWARE_VERSION_PATTERN.search(config).group(1)
    assert serviceCatalog["firmware"]["main"]["custom_version"] == f"{base}-main-custom"
    assert customBuild.customFirmwareVersion(
        "v3.1.14-preview.1", '#define HDS_FIRMWARE_VERSION "3.1.14-preview.1"'
    ) == "3.1.14-preview.1-custom"
    for invalidVersion in (
        "3.1.14-Preview.1", "3.1.14-preview..1", "3.1.14-preview/1",
        "3.1.14-.preview", "3.1.14-preview.",
    ):
        assertRejected(lambda version=invalidVersion: customBuild.customFirmwareVersion(
            "main", f'#define HDS_FIRMWARE_VERSION "{version}"'
        ))
    with tempfile.TemporaryDirectory() as temporaryDirectory:
        configuration = customBuild.resolveConfiguration(
            writeConfig(Path(temporaryDirectory), ["pull-ota"], ["default-web-apps"])
        )
        assert set(customBuild.FEATURES) >= {"wifi", "webserver", "littlefs", "pull-ota"}
        webApps = next(
            plugin for plugin in configuration["plugins"] if plugin["id"] == "default-web-apps"
        )
        assert set(webApps["requires"]) == {"littlefs", "websocket"}
        assert webApps["patches"] == {}
        assert {"wifi", "webserver", "websocket", "littlefs", "pull-ota"}.issubset(
            configuration["features"]
        )
        assert all(source.is_file() for source, _ in configuration["assets"])
        assert all(not target.is_absolute() and ".." not in target.parts for _, target in configuration["assets"])
    with tempfile.TemporaryDirectory() as temporaryDirectory:
        root = Path(temporaryDirectory)
        for ref in ("v3.1.15", "v3.1.16", "v3.1.17", "v3.1.18", "v3.2.0"):
            for features, plugins in (
                ([], []), (["wifi"], []), (["pull-ota"], []),
                (["elegant-ota", "pull-ota"], ["default-web-apps"]),
                ([], ["pressensor"]), (["pull-ota"], ["grind-by-weight"]),
            ):
                candidate = customBuild.resolveConfiguration(
                    writeConfig(root, features, plugins, ref)
                )
                assert candidate["firmware_ref"] == ref
        for feature, (_, dependencies, _) in customBuild.FEATURES.items():
            resolvedFeature = customBuild.resolveConfiguration(writeConfig(root, [feature], []))
            assert set(dependencies).issubset(resolvedFeature["features"])
        wifi = customBuild.resolveConfiguration(writeConfig(root, ["wifi"], []))
        assert wifi["features"] == ["webserver", "wifi"]
        noFeatures = customBuild.resolveConfiguration(writeConfig(root, [], []))
        assert noFeatures["features"] == []
        assert customBuild.platformioEnvironment(noFeatures) == "esp32s3-custom"
        energyMenu = customBuild.resolveConfiguration(writeConfig(root, ["energy-menu"], []))
        assert customBuild.platformioEnvironment(energyMenu) == "esp32s3-energy-menu-custom"
        pullOnly = customBuild.resolveConfiguration(writeConfig(root, ["pull-ota"], []))
        assert {"pull-ota", "wifi"}.issubset(pullOnly["features"])
        assert "littlefs" not in pullOnly["features"]
        assert "webserver" in pullOnly["features"]
        assertRejected(lambda: customBuild.resolveConfiguration(writeConfig(root, [], ["../bad"])))
        resolved = customBuild.resolveConfiguration(writeConfig(root, [], ["default-web-apps"]))
        assert {"littlefs", "wifi", "webserver", "websocket"}.issubset(resolved["features"])
        for ref in customBuild.FIRMWARE_REFS:
            grindByWeight = customBuild.resolveConfiguration(writeConfig(root, [], ["grind-by-weight"], ref))
            expected = ["grinder"] if ref in bleGrinderRefs else ["grinder", "mdns", "webserver", "wifi"]
            assert grindByWeight["features"] == expected
        bleGrinder = customBuild.resolveConfiguration(writeConfig(root, [], ["grind-by-weight"], "main"))
        customBuild.writeHeader(bleGrinder, root)
        generatedHeader = (root / "generated_features.h").read_text(encoding="ascii")
        assert "#define HDS_ENABLE_HDS_DRS 0" in generatedHeader
        for macro, enabled in (("GRINDER", 1), ("WIFI", 0), ("MDNS", 0)):
            assert f"#define HDS_FEATURE_{macro} {enabled}" in generatedHeader
        integrations = ["grind-by-weight", "pressensor"]
        for ref in ("main", "v3.1.16", "v3.1.17", "v3.1.18", "v3.2.0"):
            combined = customBuild.resolveConfiguration(writeConfig(root, [], integrations, ref))
            assert [plugin["id"] for plugin in combined["plugins"]] == integrations
            expected = ["grinder"] if ref in bleGrinderRefs else ["grinder", "mdns", "webserver", "wifi"]
            assert combined["features"] == expected
        for ref in ("main", "v3.1.17", "v3.1.18", "v3.2.0"):
            plugins = [*integrations, "hds-drs", "default-web-apps"]
            combined = customBuild.resolveConfiguration(writeConfig(root, ["energy-menu"], plugins, ref))
            assert {plugin["id"] for plugin in combined["plugins"]} == set(plugins)
            assert {"energy-menu", "grinder", "littlefs", "webserver", "websocket"}.issubset(combined["features"])
            legacyDrs = ref in ("v3.1.17", "v3.1.18")
            expectedPatches = {"pressensor", "hds-drs"} if legacyDrs else {"pressensor"}
            assert {pluginId for pluginId, _ in combined["patches"]} == expectedPatches
            customBuild.writeHeader(combined, root)
            generatedHeader = (root / "generated_features.h").read_text(encoding="ascii")
            if legacyDrs:
                assert "HDS_ENABLE_HDS_DRS" not in generatedHeader
            else:
                assert "#define HDS_ENABLE_HDS_DRS 1" in generatedHeader
            assert customBuild.platformioEnvironment(combined) == "esp32s3-energy-menu-custom"
            dashboard = {target.name: source for source, target in combined["assets"]
                         if target.parts[:2] == ("apps", "hds-drs")}
            assert {"index.html", "history.js", "recording.js", "recipes.js"} <= dashboard.keys()
            assert not {"bluetooth.js", "simulator.js"} & dashboard.keys()
            assert not any(name.endswith((".webp", ".woff2")) for name in dashboard)
            modernDashboard = ref in ("main", "v3.2.0")
            assert (dashboard["index.html"].parent.name == "wifi") == modernDashboard
            assert ("wifi.js" in dashboard) == modernDashboard
            assert ("app.js" in dashboard) != modernDashboard
            stage = root / "stage" / ref
            customBuild.stageAssets(combined, stage)
            scripts = {path.name for path in (stage / "apps" / "hds-drs").glob("*.js")}
            if modernDashboard:
                assert scripts == {"dashboard.js"}
                bundle = (stage / "apps" / "hds-drs" / "dashboard.js").read_text(encoding="utf-8")
                assert bundle.index("function wifiTransport") < bundle.index("transport = wifiTransport(")
                assert "function drsWeightTarget(" in bundle and "function makeDrsDoseControl(" not in bundle
            else:
                assert "app.js" in scripts and "dashboard.js" not in scripts
                targets = (stage / "apps" / "hds-drs" / "drs-targets.js").read_text(encoding="utf-8")
                assert "function makeDrsDoseControl(" in targets and "function makeDrsTargets(" in targets
            assert not any(target.parts[:3] == ("apps", "hds-drs", "wifi") for _, target in combined["assets"])
        for ref in ("v3.1.15", "v3.1.14", "v3.1.14-preview.3", "v3.1.14-preview.4"):
            assertRejected(lambda ref=ref: customBuild.resolveConfiguration(
                writeConfig(root, [], ["grind-by-weight", "pressensor"], ref)
            ))
    testTemporaryPluginValidation()
    print("plugin catalog tests passed")


if __name__ == "__main__":
    main()
