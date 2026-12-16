import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


GENERATOR = Path(__file__).resolve().parents[1] / "generate-activity.py"


class UniqueGamesTest(unittest.TestCase):
    def test_game_names_are_counted_in_consecutive_snapshot_runs(self):
        def game(name, difficulty=0, mode=0):
            return {"name": name, "difficulty": difficulty, "mode": mode}

        snapshots = []
        for index in range(9):
            games = [game("asd3", 2 if index else 0, 1 if index else 0)] if index != 6 else []
            if index == 0:
                games.extend([game("asd3", 1, 1), game("asd4", 3, 1), game(None), game("")])
            snapshots.append({
                "timestamp": f"2026-01-01T00:{index:02d}:00+00:00",
                "public_games": games,
            })

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            social = root / "data" / "social"
            social.mkdir(parents=True)
            (social / "snapshots.jsonl").write_text(
                "".join(json.dumps(snapshot) + "\n" for snapshot in snapshots),
                encoding="utf8",
            )
            subprocess.run(
                [sys.executable, str(GENERATOR)], cwd=root, check=True,
                capture_output=True, text=True,
            )
            history = json.loads(
                (root / "data" / "activity" / "activity_history.json").read_text()
            )
            latest = json.loads(
                (root / "data" / "activity" / "activity_latest.json").read_text()
            )

        self.assertEqual(
            [s["interesting"]["unique_game_names"] for s in history],
            [2, 1, 1, 1, 1, 1, 0, 1, 1],
        )
        self.assertEqual(
            [s["interesting"]["unique_game_starts"] for s in history],
            [2, 0, 0, 0, 0, 0, 0, 1, 0],
        )
        self.assertEqual(latest["interesting"]["unique_game_names"], 1)
        self.assertEqual(latest["interesting"]["unique_game_starts"], 0)
        self.assertEqual(history[0]["interesting"]["unique_names"], 1)
        self.assertEqual(history[0]["unique_game_breakdown"], {
            "difficulty_mode": {"0|0": 1, "2|1": 1},
            "activities": {"Misc. Public MF Runs": 2},
        })
        self.assertEqual(history[1]["unique_game_breakdown"]["difficulty_mode"], {"2|1": 1})
        self.assertEqual(history[1]["unique_game_start_breakdown"]["difficulty_mode"], {})
        self.assertEqual(history[7]["unique_game_start_breakdown"]["difficulty_mode"], {"2|1": 1})
        self.assertEqual(latest["unique_game_breakdown"]["difficulty_mode"], {"2|1": 1})


if __name__ == "__main__":
    unittest.main()
