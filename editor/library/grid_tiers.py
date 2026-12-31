"""Build a sparse cell hierarchy. Emit only the levels referenced by at least one region."""
from collections import defaultdict
from dataclasses import dataclass
import math

from .grid_layout import code, ranges


def validate_tiers(options, raw):
    """Require nested distances and non-increasing geometric detail, rejecting non-finite input."""
    if not isinstance(raw, list) or len(raw) > 3:
        raise ValueError("最多再添加三个远景层级")
    result = []
    distance, ratio, error = options["near"], options["ratio"], options["error"]
    for tier in raw:
        if (not isinstance(tier, dict) or set(tier) != {"distance", "ratio", "error"} or
                any(type(n) not in (int, float) for n in tier.values())):
            raise ValueError("请提供每层的起始距离、三角形比例和简化容差")
        if not distance < tier["distance"] < options["far"]:
            raise ValueError("每层距离需依次增大，且小于最远距离")
        if not 0.01 <= tier["ratio"] < ratio:
            raise ValueError("远景三角形比例需逐级降低，最低 1%")
        if not error <= tier["error"] <= 10000:
            raise ValueError("简化容差应逐级保持或增加，最高 10000 米")
        distance, ratio, error = tier["distance"], tier["ratio"], tier["error"]
        result.append(dict(distance=distance, ratio=ratio, error=error))
    return result


@dataclass
class Cluster:
    """A proxy always references original geometry. Coarsening never compounds simplification errors."""
    name: str
    depth: int
    grid: tuple
    members: tuple
    children: tuple = ()
    uses: int = 0

    def active(self, distances, thresholds, far, chosen):
        """Collapse only when every member is visible and beyond this level's threshold."""
        nearest = min(distances[cell.name] for cell in self.members)
        if nearest > far:
            return
        if nearest > thresholds[self.depth-1] and all(distances[c.name] <= far for c in self.members):
            self.uses += 1
            chosen.append((self.name, True))
        elif self.children:
            for child in self.children:
                child.active(distances, thresholds, far, chosen)
        else:
            chosen.append((self.name, False))


def hierarchy(cells, count):
    """Use floor division so a cell has the same parent on either side of the origin."""
    levels = [[Cluster(c.name, 1, c.grid, (c,)) for c in cells]]
    for depth in range(2, count+1):
        groups = defaultdict(list)
        for node in levels[-1]:
            x, z = node.grid
            groups[x//2, z//2].append(node)
        parents = []
        for (x, z), children in groups.items():
            members = tuple(cell for child in children for cell in child.members)
            parents.append(Cluster(f"Cluster{depth}{code(x, z)}", depth, (x, z), members, tuple(children)))
        levels.append(parents)
    return levels


def regions(cells, eye, stem, options):
    """Use the region's circumscribed circle to protect corners and the runtime's overlap margin."""
    size, far = options["cell"], options["far"]
    tiers = [dict(distance=options["near"], ratio=options["ratio"], error=options["error"])]
    tiers.extend(options.get("tiers", []))
    thresholds = [t["distance"] for t in tiers]
    levels = hierarchy(cells, len(tiers))
    radius = math.hypot(size/2, size/2) + size*1e-9
    xs, zs = ranges(cells, eye, size)
    rows = []
    for iz in zs:
        for ix in xs:
            x, z, chosen = ix*size, iz*size, []
            distances = {cell.name: cell.distance(x, z)-radius for cell in cells}
            for cluster in levels[-1]:
                cluster.active(distances, thresholds, far, chosen)
            if not chosen:
                # The client needs a renderable fragment even when every cell lies beyond the horizon.
                first = min(levels[0], key=lambda node: distances[node.name])
                first.uses += 1
                chosen.append((first.name, True))
            if len(chosen) > 64:
                raise ValueError(f"Over 64 layers at ({x}, {z}). Reduce far range or increase cell size.")
            layers = [dict(name=name, level=f"{stem}_{name}{'_Proxy' if distant else ''}.tnm")
                      for name, distant in chosen]
            rows.append(dict(name="Zone"+code(ix, iz), x=x, z=z, radius=round(radius, 9),
                             level=stem+"_Base.tnm", layers=layers))
    used = [(cluster, tiers[cluster.depth-1]) for level in levels for cluster in level if cluster.uses]
    return rows, used
