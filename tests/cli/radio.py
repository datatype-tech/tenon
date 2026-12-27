"""Play the radio tree without rendering intermediate frames."""
from pathlib import Path
import subprocess
from common import check, EXE, png


def write(path, actions):
    limit = 255 * 255 * 256
    idle = 127 * 256
    path.write_text("TENON 3 60\n" + "".join(
        str((ticks * limit + idle) * 256 + event) + "\n" for ticks,event in actions))


def radio(root):
    path = root/"radio.tnr"
    def play(label, *args):
        data = subprocess.run([EXE, "play", "--game", "voyage", "--headless", "--backend", "cpu",
            "--quality", "live", "--fps", "60", "--width", "416", "--height", "234", *args,
            "-o", label+".png"], text=True, capture_output=True, cwd=root, timeout=60)
        assert data.returncode == 0, data
        png(root/(label+".png"),416,234)
        return data.stdout
    # A press during reveal cannot jump straight to a weather branch.
    start = [(1,64),(1,65),(1,67),(1,65)]
    write(path, [(1,64),(1,67),(1,68),(19,0)])
    assert "title" in play("unready","--replay",path)
    write(path, start + [(20,0)])
    for lang in ("en","zh"):
        assert "title" in play(lang,"--replay",path,"--lang",lang)
    assert (root/"zh.png").read_bytes() != (root/"en.png").read_bytes()
    log = play("resumed","--resume",path,"--resume-tick","4","--frames","20","--lang","zh")
    assert "title" in log and (root/"resumed.png").read_bytes() == (root/"zh.png").read_bytes()
    for label, event in (("storm",67),("sunset",68),("cancel",66)):
        write(path, start + [(1,event),(32,0)])
        log = play(label, "--replay",path)
        if label=="cancel":
            assert "title" in log
        else:
            assert "running" in log and "race ticks 32" in log
    assert (root/"storm.png").read_bytes() != (root/"sunset.png").read_bytes()


if __name__ == "__main__":
    check(dict(radio=radio))
