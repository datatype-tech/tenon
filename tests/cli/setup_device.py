"""Exercise the game library against deterministic CLI results without requiring a GPU."""
from pathlib import Path
import subprocess
import tempfile

from build import compile_host

ROOT = Path(__file__).resolve().parents[2]

PLAYER = r'''#!/bin/sh
if [ "$TENON_NGX_TRACE" != 1 ]; then exit 2; fi
case " $* " in
    *" --dlss ultra-performance "*) exit 77 ;;
    *" --height 720 "*) exec sleep 8 ;;
    *" --height 1080 "*" --frame-generation auto "*) exec sleep 8 ;;
    *" --frame-generation auto --frame-target 144 "*) ;;
    *) exit 2 ;;
esac
printf '%s\n' 'TEST ONLY | interface fixture' >&2
printf '%s\n' 'Tenon NGX: selected Test renderer (vendor=0x10005, driver=12345)'
printf '%s\n' 'Tenon NGX: optimal=480x270 minimum=320x180 maximum=960x540'
printf '%s\n' 'Tenon | Vulkan NGX generation=-1 maximum=6 target=144'
printf '%s\n' 'Tenon | Vulkan NGX DLSS + RR 480x270 -> 960x540 preset=1 model=E target=60'
'''


def exercise(base, node, window):
    """Use the installed paths, a Unicode module name and an isolated save root."""
    with tempfile.TemporaryDirectory(dir=base) as temp:
        root = Path(temp)
        library = compile_host(root, "linux", "arcade")
        player = root / "Games/Meridian/game"
        player.parent.mkdir(parents=True)
        player.write_text(PLAYER)
        player.chmod(0o755)
        module = root / "测试 模块.so"
        module.write_bytes(b"fixture")
        saves = root / "players"
        with window(library, TENON_NGX_MODULE_PATH=str(module), TENON_GAME_HOME=str(saves),
                    TENON_NGX_RUNTIME_DIR=str(root / "测试 运行库")) as url:
            subprocess.run([node, ROOT / "tests/portable/setup_device.mjs", url, "fixture", ""],
                           check=True, timeout=90)
        assert not saves.exists()
        player.write_text("""#!/bin/sh
case " $* " in
    *" --reflex off --dlss-info --headless --no-audio "*)
        echo 'TEST ONLY | interface fixture'
        echo 'Tenon NGX: selected Test software (vendor=0x10005, driver=12345)'
        echo 'Tenon | Vulkan NGX generation=2 maximum=6 target=0'
        case " $* " in
            *" --width 2560 --height 1080 "*) dimensions='1280x540 -> 2560x1080' ;;
            *) exit 3 ;;
        esac
        case " $* " in
            *" --dlss quality "*) preset=1 ;;
            *" --dlss balanced "*) preset=2 ;;
            *" --dlss performance "*) preset=3 ;;
            *" --dlss ultra-performance "*) preset=4 ;;
            *) exit 77 ;;
        esac
        echo "Tenon | Vulkan NGX DLSS + RR $dimensions preset=$preset model=- target=0"
        exit 0 ;;
esac
exec python3 -B "$0.py" "$@"
""")
        player.with_suffix(".py").write_bytes(Path(__file__).with_name("bench_player.py").read_bytes())
        with window(library, TENON_NGX_MODULE_PATH=str(module), TENON_GAME_HOME=str(saves)) as url:
            subprocess.run([node, ROOT / "tests/portable/setup_bench.mjs", url, "fixture", ""],
                           check=True, timeout=100)
        with window(library, TENON_NGX_MODULE_PATH=str(module), TENON_GAME_HOME=str(saves)) as url:
            subprocess.run([node, ROOT / "tests/portable/setup_series.mjs", url, "fixture", root / "series"],
                           check=True, timeout=100)
        assert not saves.exists()
