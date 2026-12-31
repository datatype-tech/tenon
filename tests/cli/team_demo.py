"""Two scene authors share a base and independently adjust lighting and a display object."""
import shutil
import subprocess

from common import EXE

SCENE = """level Workshop {
    # 窑边陈列 · 手工青釉
    entity Lens { type=camera; pos=0,2,6; target=0,1,0; fov=32; }
    entity Sun { type=sun; direction=1,-1,0; intensity=2.0; }
    entity Jar {
        type=cylinder; pos=0,1,0; size=1,2,1;
        color=0.15,0.7,0.68; roughness=0.35;
    }
    entity Table { type=box; pos=0,-0.2,0; size=4,0.4,3; }
}
"""


def stage(project):
    (project / "assets/Workshop.tnm").write_text(SCENE)
    (project / "design.md").write_text("Camera\n灯光分组\nSun\n")
    (project / "assets/finish.json").write_text('{"metallic":0,"roughness":0.25}\n')
    (project / "old.txt").write_text("archive")
    remote = project.parent / "FromStudio"
    shutil.copytree(project, remote, symlinks=True, ignore=shutil.ignore_patterns(".tenon", "build"))
    (remote / "assets/Workshop.tnm").write_text(SCENE.replace("pos=0,1,0", "pos=1.2,1,0")
                                                .replace("2.0;", "3.4;").replace("0.35;", "0.18;"))
    (remote / "design.md").write_text("Camera\n灯光分组\nKey light\n")
    (remote / "assets/finish.json").write_text('{"metallic":0.2,"roughness":0.25}\n')
    (remote / "assets/light-notes.md").write_text("Warm side lighting\n")
    (remote / "old.txt").unlink()
    subprocess.run([EXE, "team", "export", remote, "--label", "青釉展厅 · 调整展台和侧光",
                    "--base", project, "-o", project.parent / "Lamp.tnchange"], check=True, timeout=30)
    (project / "assets/Workshop.tnm").write_text(SCENE.replace("pos=0,1,0", "pos=-0.4,1,0")
                                                 .replace("fov=32", "fov=42").replace("0.35;", "0.22;"))
    (project / "design.md").write_text("Wide angle\n灯光分组\nSun\n")
    (project / "assets/finish.json").write_text('{"metallic":0,"roughness":0.3}\n')
