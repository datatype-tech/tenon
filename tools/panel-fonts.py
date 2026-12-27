"""Rebuild the small desktop settings faces from the SDK fonts with FontTools 4.46."""
from pathlib import Path
import string
from fontTools import subset
from fontTools.ttLib import TTFont

root = Path(__file__).resolve().parents[1]
inputs = root / "samples/game/fonts"
output = root / "portable/panel"
output.mkdir(exist_ok=True)


def build(name, original, characters):
    font = TTFont(inputs / original, recalcTimestamp=False)
    missing = set(map(ord, characters)) - set(font.getBestCmap())
    if missing:
        raise ValueError("Missing glyphs " + str(sorted(missing)))
    options = subset.Options()
    options.hinting = False
    options.name_IDs = [0, 13, 14]
    options.drop_tables += ["FFTM"]
    chosen = subset.Subsetter(options=options)
    chosen.populate(text=characters)
    chosen.subset(font)
    family = "Tenon Panel " + name
    for key, value in ((1, family), (2, "Regular"), (3, family + " v1"), (4, family),
                       (5, "Version 1.0"), (6, "TenonPanel-" + name)):
        font["name"].setName(value, key, 3, 1, 0x409)
    font.save(output / (name + ".ttf"))


source = "".join(p.read_text(encoding="utf-8") for p in sorted((root / "portable/src").glob("panel*.c")))
han = "".join(sorted({ch for ch in source if "\u4e00" <= ch <= "\u9fff"}))
if not han:
    raise ValueError("No panel labels found")
build("Latin", "DejaVuSans-Bold.ttf", string.ascii_letters + string.digits + string.punctuation + " ")
build("Han", "DroidSansFallbackFull.ttf", han)
