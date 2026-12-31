"""Verify the cover list, offline fallback and content-addressed files on the actual encoder when present."""
from pathlib import Path
import os
import shutil
import subprocess
from tempfile import TemporaryDirectory

from catalog import FEATURE, GAMES
from digests import sha256_file
import pictures
from portal import collection


def check_pictures():
    """Keep English, Chinese and offline pages independent of the optional codec."""
    names = [g.image for g in GAMES]
    choices = {name: f"/covers/{index:064x}.webp 512w" for index, name in enumerate(names)}
    for english in (False, True):
        html = collection(english, covers=choices)
        assert html.count('<source type="image/webp"') == len(names)
        for name in names:
            assert html.count(f'src="/{name}"') == 1
            assert html.count(choices[name]) == 1
        assert ".webp" not in collection(english, offline=True, covers=choices)
        assert "<picture>" not in collection(english)
    assert not pictures.variants(None, None, names)
    encoder = os.environ.get("TENON_FFMPEG") or shutil.which("ffmpeg")
    if not encoder or not Path(encoder).is_file():
        return
    available = subprocess.check_output([encoder, "-hide_banner", "-encoders"])
    if b" libwebp " not in available:
        return
    with TemporaryDirectory(prefix="tenon-covers-") as folder:
        root = Path(folder)
        file = root / FEATURE.image
        shutil.copyfile(Path(__file__).resolve().parents[2] / "guides/media/meridian.png", file)
        before = sha256_file(file).hexdigest()
        widths = pictures.variants(encoder, root, [file.name])[file.name].split(", ")
        assert [int(pair.split()[1][:-1]) for pair in widths] == [512, 960, 1280]
        for pair in widths:
            resource = root / pair.split()[0].lstrip("/")
            assert resource.stem == sha256_file(resource).hexdigest()
            assert resource.stat().st_size < file.stat().st_size
            subprocess.run([encoder, "-nostdin", "-v", "error", "-xerror", "-i", resource,
                            "-frames:v", "1", "-f", "null", "-"], check=True, timeout=30)
        assert before == sha256_file(file).hexdigest()
