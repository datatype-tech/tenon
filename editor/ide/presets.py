"""Shared project identifiers and preview images for the two editor hosts."""
from pathlib import Path
from . import files

TEMPLATES = ("scene", "celadon", "beacon", "motion", "starter", "counterform", "relay", "flux", "meridian", "optics", "cloister", "duet", "coop", "crossing", "showcase", "voyage", "lantern")
PREVIEWS = {key: Path(__file__).with_name("previews") / (key + ".png") for key in TEMPLATES}
PREVIEWS["meridian"] = files.SDK / "guides/media/meridian.png"
