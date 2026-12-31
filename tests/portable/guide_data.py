"""Read little-endian test captures of the actual Vulkan reconstruction inputs."""
from math import dist, isfinite
from struct import Struct

HEADER = Struct("<4I35f")


def dot(a, b):
    return sum(x * y for x, y in zip(a, b))


class Guide:
    def __init__(self, file):
        blob = file.read_bytes()
        self.w, self.h, self.cut, self.flags, *values = HEADER.unpack_from(blob)
        self.jx, self.jy, self.ms = values[:3]
        assert all(map(isfinite, values)) and max(abs(self.jx), abs(self.jy)) < .5
        view = values[3:19]
        self.axes = [view[i:12:4] for i in range(3)]
        self.eye = [-dot(view[j:j + 3], view[12:15]) for j in (0, 4, 8)]
        self.clip = values[19:]
        for i, axis in enumerate(self.axes):
            for j, other in enumerate(self.axes):
                assert abs(dot(axis, other) - (i == j)) < .00001
        count, offset = self.w * self.h, HEADER.size

        def plane(code):
            nonlocal offset
            fmt = Struct("<" + code)
            start = HEADER.size + ((offset - HEADER.size + 7) & ~7)
            offset = start + count * fmt.size
            result = list(fmt.iter_unpack(memoryview(blob)[start:offset]))
            assert len(result) == count and all(isfinite(x) for sample in result for x in sample)
            return result

        self.hdr = plane("4e")
        self.depth = [z for z, in plane("f")]
        self.velocity = plane("2f")
        if self.flags & 1:
            self.diffuse = plane("4e")
            self.specular = plane("4e")
            self.normals = plane("4e")
            self.distance = [d for d, in plane("f")]
        self.bias = [a for a, in plane("f")]
        assert len(blob) == offset

    def prediction(self, old, index):
        """Reproject a stationary surface from hardware depth independent of shader motion."""
        z = self.depth[index]
        u = (index % self.w + .5 + self.jx) / self.w
        v = (index // self.w + .5 + self.jy) / self.h
        reciprocal = 0 if z == 1 else (z - self.clip[10]) / self.clip[14]
        dx, dy = (2 * u - 1) / self.clip[0], (1 - 2 * v) / self.clip[5]
        world = [f + r * dx + a * dy + (e - p) * reciprocal
                 for r, a, f, e, p in zip(*self.axes, self.eye, old.eye)]
        x, y, z = [dot(world, axis) for axis in old.axes]
        return ((.5 + .5 * old.clip[0] * x / z - u) * self.w,
                (.5 - .5 * old.clip[5] * y / z - v) * self.h)

    def validate_beacon(self, old):
        assert self.cut == (old is None)
        assert min(self.depth) > 0 and min(self.depth) < .99 and max(self.depth) == 1
        assert max(max(pixel[:3]) for pixel in self.hdr) > 1 and not any(self.bias)
        if self.flags & 1:
            lengths = [dist((0, 0, 0), v[:3]) for v in self.normals]
            assert sum(l > 0 for l in lengths) > len(self.depth) // 4
            assert max(abs(l - 1) for l in lengths if l > 0) < .002
            assert all(0 <= v[3] <= 1 for v in self.normals)
            assert min(self.distance) >= 0 and max(self.distance) > 1
        if old is None:
            assert all(x == y == 0 for x, y in self.velocity)
            return 0.
        errors = [dist(self.prediction(old, i), self.velocity[i]) for i in range(len(self.depth))]
        assert max(dist((0, 0), v) for v in self.velocity) > .01
        return max(errors)
