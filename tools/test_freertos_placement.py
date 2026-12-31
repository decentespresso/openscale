import configparser
import hashlib
from pathlib import Path
import runpy
import sys
import tempfile
import unittest
from unittest.mock import MagicMock, patch

import freertos_placement as placement


ROOT = Path(__file__).resolve().parents[1]


class PlacementTest(unittest.TestCase):
    def testChecksOnlyTheApplicationLink(self):
        project = configparser.ConfigParser(interpolation=None)
        project.read(ROOT / "platformio.ini", encoding="utf-8")
        options = project["env:esp32s3"]
        scripts = options["extra_scripts"].split()
        self.assertIn("pre:tools/freertos_sdk.py", scripts)
        self.assertIn("post:tools/freertos_placement.py", scripts)
        values = {"PIOENV": "esp32s3"}
        env = MagicMock()
        env.__getitem__.side_effect = values.__getitem__
        env.__setitem__.side_effect = values.__setitem__
        env.get.side_effect = values.get
        env.IsCleanTarget.return_value = False
        env.subst.return_value = str(ROOT)
        env.VerboseAction.side_effect = lambda action, message: action
        env.GetProjectOption.side_effect = options.__getitem__
        env.GetProjectConfig.return_value = project
        runpy.run_path(str(ROOT / "tools/freertos_sdk.py"), init_globals={"env": env, "Import": MagicMock()})
        fragment = (ROOT / "freertos_startup.lf").read_text(encoding="utf-8")
        self.assertIn(hashlib.sha256(fragment.encode()).hexdigest(), options["custom_sdkconfig"])
        values["ARDUINO_LIB_COMPILE_FLAG"] = "Build"
        placement.configurePlacement(env)
        env.AddPostAction.assert_not_called()
        values["ARDUINO_LIB_COMPILE_FLAG"] = "Inactive"
        placement.configurePlacement(env)
        env.AddPostAction.assert_called_once()
        target, check = env.AddPostAction.call_args.args
        self.assertEqual(target, "$PROGPATH")
        with tempfile.TemporaryDirectory() as output:
            path = Path(output) / "firmware.elf"
            path.touch()
            linked = MagicMock()
            linked.get_abspath.return_value = str(path)
            with patch.object(placement, "verifyPlacement") as verify:
                check(source=[], target=[linked], env=env)
                verify.assert_called_once_with(path, fragment)
                self.assertTrue(path.is_file())
                verify.side_effect = ValueError("wrong placement")
                with self.assertRaisesRegex(ValueError, "wrong placement"):
                    check(source=[], target=[linked], env=env)
                self.assertFalse(path.exists())

    def testRejectsMissingSymbolsAndMisplacedFunctions(self):
        module = MagicMock()
        elf = module.ELFFile.return_value
        fragment = "    tasks:vTaskStartScheduler (default)"
        with patch.dict(sys.modules, {"elftools.elf.elffile": module}):
            elf.get_section_by_name.return_value = None
            with self.assertRaisesRegex(ValueError, "symtab"):
                placement.verifyPlacement(Path(__file__), fragment)
            symbol = MagicMock()
            symbol.name = "vTaskStartScheduler"
            symbols = MagicMock()
            symbols.iter_symbols.return_value = [symbol]
            elf.get_section_by_name.return_value = symbols
            elf.get_section.return_value.name = ".iram0.text"
            with self.assertRaisesRegex(ValueError, "vTaskStartScheduler in .iram0.text"):
                placement.verifyPlacement(Path(__file__), fragment)
            elf.get_section.return_value.name = ".flash.text"
            placement.verifyPlacement(Path(__file__), fragment)


if __name__ == "__main__":
    unittest.main()
