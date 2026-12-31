"""Runtime map links should survive inspection, relocation, prefab expansion and grid splitting."""
import json

from asset_packs import cli, project
from common import EXE, ROOT, check, run
from library.document import Document
from library.expand import reference
from library.grid_bake import layer
from library.grid_layout import Cell, static_groups
from material_files import shot


def map_links(root):
    src = project(root / "Atrium")
    assets = src / "assets"
    assets.mkdir()
    stage = assets / "Stage.tnm"
    paint = assets / "Glaze.material.json"
    parent = json.loads((ROOT / "samples/levels/Celadon.material.json").read_bytes())
    parent["surface_graph"]["size"] = 64
    paint.write_text(json.dumps(parent))
    ppm = b"P6\n2 2\n255\n"
    (assets / "Red.ppm").write_bytes(ppm + bytes([233, 25, 30]) * 4)
    (assets / "Blue.ppm").write_bytes(ppm + bytes([12, 35, 244]) * 4)

    def write(connection="", source='albedo_map="Blue.ppm";', extra=""):
        stage.write_text('level Stage {\n'
                         '    entity Eye {type=camera; pos=0,0,3; target=0,0,0;}\n'
                         '    entity Sun {type=sun; direction=0.2,-1,-0.7; intensity=4;}\n'
                         f'    entity A {{type=material; albedo_map="Red.ppm"; {connection}}}\n'
                         '    entity Pot {type=sphere; material=A;}\n'
                         f'    entity B {{type=material; {source}}}\n'
                         f'    {extra}\n'
                         '}')

    write()
    red = shot(stage, root / "red.png")
    write("albedo_source=B;")
    blue = shot(stage, root / "blue.png")
    assert red != blue
    graph = cli(src, "--strict")
    edges = [e for e in graph["edges"] if e["field"] == "albedo_source"]
    assert len(edges) == 1 and edges[0]["target"] == "B"
    assert reference("albedo_source", "B", {"B": "C"}) == "C"
    assert reference("albedo_map", "B", {"B": "C"}) == "B"

    write("albedo_source=B;", 'albedo_map="Blue.ppm"; albedo_source=A; normal_source=C;',
          'entity C {type=material; material_file="Glaze.material.json";}')
    assert shot(stage, root / "pair.png") == blue
    cli(src, "--strict")
    doc = Document(EXE, stage, stage.read_text())
    _, pinned, refs = static_groups(doc, [], assets)
    assert "Pot" not in pinned and refs["Pot"] == {"A", "B", "C"}
    tile = Cell("Island", roots=["Pot"], required=refs["Pot"])
    text = layer(doc, tile, "Island")
    assert all(text.count("entity " + name + " ") == 1 for name in ("A", "B", "C", "Pot"))
    island = assets / "Island.tnm"
    island.write_text(text)
    cli(src, "--strict")

    for tag, prop in (("mirror", "roughness=0.12;"), ("glass", "transmission=0.91;"),
                      ("cutout", "alpha=mask; opacity=0.23;"), ("blend", "alpha=blend; opacity=0.32;")):
        write("albedo_source=B;", extra=f"entity Spare {{type=material; {prop}}}")
        assert shot(stage, root / f"{tag}.png") == blue
    write("albedo_source=B; metal_rough_source=B; normal_source=B;", 'material_file="Glaze.material.json";')
    green = shot(stage, root / "glaze.png")
    assert green != red and green != blue
    cli(src, "--strict")
    assert json.loads(paint.read_bytes()) == parent

    for field in ("albedo_source=A;", "albedo_source=Pot;", "albedo_source=Missing;",
                  "normal_source=B;", "emissive_source=1;", "occlusion_source=B;"):
        write(field)
        record = cli(src)
        assert any("A." + field.split("=")[0] in issue["detail"] and issue["line"] == 4
                   for issue in record["issues"]), record["issues"]
        cli(src, "--strict", fail=True)
        run("--scene", stage, "-o", root / "invalid.png", expect=2)
    assert not (root / "invalid.png").exists()


if __name__ == "__main__":
    check({"map_links": map_links})
