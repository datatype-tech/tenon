"""Validate image references across declarations without resolving through another alias."""
from bisect import bisect_right
import json

from . import materials
from .document import MATERIALS, local
from .recipes import unique
from .surface_graph import OUTPUTS


def slots(graph, base, source):
    """Read only the authored channels, which are independent of all other connections."""
    parent = source.get("material_file")
    if parent is not None:
        if not isinstance(parent, str) or not parent.endswith(materials.EXT):
            raise ValueError("来源材质文件无效")
        file = local(graph.assets, base, parent)
        source = materials.resolved(graph, file)
    available = {k for k in materials.MAPS if isinstance(source.get(k), str)
                 and source[k]}
    if "surface_graph" in source:
        data = source["surface_graph"]
        if isinstance(data, str):
            source = dict(source, surface_graph=json.loads(data, object_pairs_hook=unique))
        available.update(OUTPUTS[key] for key in materials.graph_outputs(source))
    return available


def check(graph, file, base, nodes, lines, shift):
    """Visit each donor once, including late declarations in a linked layer."""
    known = {}
    for name, node in nodes.items():
        props = node["values"]
        for field in sorted((MATERIALS & props.keys()) - {"material"}):
            other = props[field]
            line = bisect_right(lines, node["spans"][field][0]) + 1 - shift
            try:
                if props.get("type") != "material":
                    raise ValueError("仅共享材质可指定贴图来源")
                if not isinstance(other, str) or not other or other == name:
                    raise ValueError("请选择另一个共享材质")
                if other not in nodes:
                    continue
                donor = nodes[other]["values"]
                if donor.get("type") != "material":
                    raise ValueError(f"{other} 不是共享材质")
                if other not in known:
                    known[other] = slots(graph, base, donor)
                slot = field.removesuffix("_source") + "_map"
                if slot not in known[other]:
                    raise ValueError(f"{other} 缺少原始贴图 {slot}")
            except (ValueError, OSError, RecursionError) as error:
                graph.problem(file, f"{name}.{field} · {error}", line)
