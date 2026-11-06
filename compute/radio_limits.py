"""Shared deployment limits; frontend imports the same JSON at build time."""
import json
from pathlib import Path

LIMITS = json.loads(Path(__file__).with_name("radio_limits.json").read_text(encoding="utf-8"))
for key, value in LIMITS.items():
    if type(value) is not int or value <= 0:
        raise ValueError(f"Invalid radio limit: {key}")
if LIMITS["maxCells"] > 100000 or LIMITS["maxSectorValues"] > 1000000 or LIMITS["maxResultBytes"] > 32000000:
    raise ValueError("Radio limits exceed the supported deployment safety envelope")
