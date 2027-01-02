from pathlib import Path


def stageStockAssets(projectDir):
    import configure_custom_build as builder

    projectDir = projectDir.resolve()
    if builder.ROOT != projectDir:
        raise ValueError("stock assets must come from the firmware checkout")
    stage = projectDir / ".pio.nosync" / "stock-data"
    if stage.resolve() != stage or stage.is_symlink():
        raise ValueError("unsafe stock asset staging directory")
    plugins = ["default-web-apps", "grind-by-weight", "hds-drs"]
    configuration = builder.resolveBuild(
        {"firmware_ref": "main", "features": sorted(builder.DEFAULT_FEATURES), "plugins": plugins},
        {plugin: builder.loadPlugin(plugin, "main") for plugin in plugins},
    )
    if configuration["patches"]:
        raise ValueError("stock assets cannot depend on firmware patches")
    builder.stageAssets(configuration, stage)
    return stage


try:
    Import("env")
except NameError:
    pass
else:
    from SCons.Script import COMMAND_LINE_TARGETS

    if (not env.IsCleanTarget() and not env.IsIntegrationDump() and
            not env.subst("$PIOENV").endswith("-custom") and
            {"buildfs", "uploadfs", "uploadfsota"}.intersection(COMMAND_LINE_TARGETS)):
        stage = stageStockAssets(Path(env.subst("$PROJECT_DIR")))
        env.Replace(PROJECT_DATA_DIR=str(stage))
