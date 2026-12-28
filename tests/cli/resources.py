"""Exercise selection and license propagation without a cross compiler."""
from pathlib import Path
import sys
import tempfile

sdk = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(sdk / "portable"))
from pack import selections
from resources import requested, stage


with tempfile.TemporaryDirectory() as directory:
    game = Path(directory)
    assets = game / "assets"
    assets.mkdir()
    (assets / "one.txt").write_text("game content")
    symbols = ["tenon_gltf_open", "tenon_audio_load", "bid_fs_read"]
    assert requested(sdk, game) is None
    assert any(p.suffix == ".glb" for p, _ in selections(sdk, game, symbols))
    manifest = game / "tenon.assets"
    manifest.write_text("# No SDK content\n")
    assert [str(p) for p, _ in selections(sdk, game, symbols)] == ["assets/one.txt"]
    listed = "game/audio/step.wav\ngame/fonts/DejaVuSans-Bold.ttf\n"
    manifest.write_text(listed)
    files = list(selections(sdk, game, symbols))
    assert [str(p) for p, _ in files] == ["assets/one.txt", *("samples/" + s for s in listed.splitlines())]
    dest = game / "release"
    stage(sdk, game, dest)
    assert (dest / "samples/game/fonts/DejaVu-LICENSE").is_file()
    assert not (dest / "samples/library").exists()
    for name, path in files[1:]:
        assert (dest / name).read_bytes() == path.read_bytes()

    overlay = assets / "tenon.hud.json"
    overlay.write_text('{"version":1,"widgets":[{"id":"life","type":"text","w":30,"h":10}]}')
    shared = requested(sdk, game)
    assert len(shared) == 3 and shared[-1].name == "DroidSansFallbackFull.ttf"
    overlay.write_text('{"version":1,"han":"own.ttf","widgets":[{"type":"button","w":30,"h":10}]}')
    assert len(requested(sdk, game)) == 2
    overlay.write_text('{"version":1,"widgets":[{"type":"box","w":30,"h":10}]}')
    assert len(requested(sdk, game)) == 2
    overlay.unlink()

    def reject():
        try:
            list(selections(sdk, game, symbols))
        except ValueError as e:
            assert "tenon.assets" in str(e)
        else:
            raise AssertionError("invalid manifest was accepted")

    for bad in (listed*2, "../test.wav", "game/unknown.wav", "game/*.wav", "/abs/file.wav",
                "game//audio/step.wav", "game/audio/step.wav\x00", "studio.bid"):
        manifest.write_text(bad)
        reject()
    manifest.unlink()
    manifest.symlink_to(assets / "one.txt")
    reject()
