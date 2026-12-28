import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import diagrams  # noqa: E402

STATE = """@startuml
[*] --> Idle
Idle --> Counting : EvAngle
Counting --> Idle : stop timeout
@enduml"""

COMPONENT = """@startuml
package "main" {
  [sm_task]
  [sensor_task]
}
[sensor_task] --> [sm_task] : EvAngle
@enduml"""

SEQUENCE = """@startuml
Alice -> Bob : hello
@enduml"""


@unittest.skipUnless(os.path.exists(diagrams.JAR), "plantuml.jar not available")
class DiagramTests(unittest.TestCase):
    def test_valid_diagrams_report_their_type(self):
        self.assertEqual(diagrams.check(STATE, "state")["type"], "STATE")
        self.assertEqual(diagrams.check(COMPONENT, "component")["type"], "DESCRIPTION")
        self.assertEqual(diagrams.check(SEQUENCE, "sequence")["type"], "SEQUENCE")

    def test_syntax_error_gives_line_and_message(self):
        r = diagrams.check("@startuml\n[*] --> Idle\nIdle -> -> Counting\n@enduml", "state")
        self.assertFalse(r["ok"])
        self.assertEqual(r["error"]["line"], 3)
        self.assertTrue(r["error"]["message"])

    def test_wrong_kind_is_rejected(self):
        # PlantUML is lenient: this is a valid sequence diagram, so a declared "state" diagram must be refused
        r = diagrams.check(SEQUENCE, "state")
        self.assertFalse(r["ok"])
        self.assertIn("SEQUENCE", r["error"]["message"])

    def test_missing_markers_and_size_limit(self):
        self.assertFalse(diagrams.check("Idle --> Counting")["ok"])
        self.assertFalse(diagrams.check("@startuml\n" + "A -> B\n" * 20000 + "@enduml")["ok"])

    def test_render_returns_svg_with_clickable_ids(self):
        r = diagrams.render_svg(STATE)
        self.assertTrue(r["ok"])
        self.assertTrue('id="Idle"' in r["svg"] or 'data-qualified-name="Idle"' in r["svg"])
        self.assertTrue('id="link_Idle_Counting"' in r["svg"] or 'id="Idle-to-Counting"' in r["svg"])
        c = diagrams.render_svg(COMPONENT)["svg"]
        self.assertTrue('id="elem_sm_task"' in c or 'data-qualified-name="main.sm_task"' in c)
        self.assertTrue('id="cluster_main"' in c or 'data-qualified-name="main"' in c)

    def test_render_of_broken_diagram_explains_why(self):
        r = diagrams.render_svg("@startuml\n[*] --> Idle\nIdle -> -> Counting\n@enduml")
        self.assertFalse(r["ok"])
        self.assertEqual(r["error"]["line"], 3)

    def test_sandbox_blocks_include_of_local_files(self):
        with tempfile.NamedTemporaryFile("w", suffix=".puml", delete=False) as f:
            f.write("Bob -> Carol : LEAKED-MARKER-123\n")
        try:
            r = diagrams.render_svg(f"@startuml\n!include {f.name}\nAlice -> Bob\n@enduml")
            self.assertNotIn("LEAKED-MARKER-123", r.get("svg", ""))
        finally:
            os.unlink(f.name)

    def test_missing_jar_is_explained(self):
        old = diagrams.JAR
        diagrams.JAR = "/nonexistent/plantuml.jar"
        try:
            r = diagrams.check(STATE)
            self.assertFalse(r["ok"])
            self.assertIn("not installed", r["error"]["message"])
        finally:
            diagrams.JAR = old


if __name__ == "__main__":
    unittest.main()
