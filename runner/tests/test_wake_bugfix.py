"""Bug fix mode is attached to the appropriate user-message wake."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import runner  # noqa: E402


class BugfixWakeTests(unittest.TestCase):
    def test_flagged_message_is_identified_in_a_mixed_wake(self):
        signals = [
            {"kind": "user_message", "round": 1},
            {"kind": "user_message", "round": 2, "bugfix": True},
            {"kind": "user_message", "round": 3, "bugfix": False},
            {"kind": "execute", "bugfix": True},
        ]
        prompt = runner.build_wake_message("general", signals)
        marked = [line for line in prompt.splitlines() if "The human marked this message Bug fix / Ad hoc." in line]
        self.assertEqual(len(marked), 1)
        self.assertIn('"round": 2', marked[0])

    def test_unflagged_wake_has_no_mode_note(self):
        prompt = runner.build_wake_message("general", [{"kind": "user_message"}])
        self.assertNotIn("The human marked this message", prompt)


if __name__ == "__main__":
    unittest.main()
