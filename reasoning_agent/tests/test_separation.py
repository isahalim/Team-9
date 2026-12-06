"""The agent never reads persona data: only the demo and tests touch the simulator."""

import ast
import unittest
from pathlib import Path

PKG = Path(__file__).resolve().parent.parent
ALLOWED = {"demo.py"}  # the demo runner plays the user and builds the streams
FORBIDDEN = ("simulator", "Persona-data-to-ingest", "persona_", "latent_ground_truth", "cycle_ground_truth")


class TestSeparation(unittest.TestCase):
    def test_agent_modules_never_touch_persona_data(self):
        for f in sorted(PKG.glob("*.py")):
            if f.name in ALLOWED:
                continue
            tree = ast.parse(f.read_text(encoding="utf-8"))
            for node in ast.walk(tree):
                if isinstance(node, ast.ImportFrom):
                    self.assertNotIn("simulator", node.module or "", f"{f.name} imports the simulator")
                if isinstance(node, ast.Constant) and isinstance(node.value, str):
                    for word in FORBIDDEN[1:]:
                        self.assertNotIn(word, node.value, f"{f.name} mentions {word}")


if __name__ == "__main__":
    unittest.main()
