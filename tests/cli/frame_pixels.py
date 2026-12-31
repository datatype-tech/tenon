"""Compare cropped RGB and RGBA PNGs against a two-pass reference on the full SDK."""
from math import isclose
from pathlib import Path
from random import Random
import sys

from image_fixture import png

sys.path.insert(0, str(Path(__file__).resolve().parents[2]/"editor"/"qualification"))
from review_score import scorer

RNG = Random(20261230)


def similarity(p, q):
    size = len(p)
    a, b = sum(p)/size, sum(q)/size
    variance = sum((x-a)**2+(y-b)**2 for x, y in zip(p, q))/size
    covariance = sum((x-a)*(y-b) for x, y in zip(p, q))/size
    return (2*a*b+6.5025)/(a*a+b*b+6.5025)*(2*covariance+58.5225)/(variance+58.5225)


def reference(left, right, width, box, previous, channels):
    def luma(values):
        return .2126*values[0]+.7152*values[1]+.0722*values[2]

    x, y, w, h = box
    values = []
    quality = changed = 0
    worst = (-1, None, None, None)
    for v in range(y, y+h, 8):
        for u in range(x, x+w, 8):
            p, q, residual = [], [], []
            for j in range(v, min(y+h, v+8)):
                for i in range(u, min(x+w, u+8)):
                    start = (j*width+i)*channels
                    a, b = left[start:start+3], right[start:start+3]
                    changed += a != b
                    p.append(luma(a))
                    q.append(luma(b))
                    residual.extend(c-d for c, d in zip(a, b))
            values.extend(residual)
            score = similarity(p, q)
            quality += len(p)*score
            mae = sum(map(abs, residual))/len(residual)
            if mae > worst[0]:
                worst = (mae, u, v, score)
    expected = dict(ssim=quality/w/h, mae=sum(map(abs, values))/len(values), peak=max(map(abs, values)),
                    mse=sum(r*r for r in values)/len(values), changed=changed/w/h)
    if previous:
        expected["temporal"] = sum(abs(a-b) for a, b in zip(values, previous))/len(values)
    return values, expected, worst


def check(width, height, box, channels):
    score = scorer(sys.argv[1], width, height, box)
    previous = None
    n = width*height*channels
    for mode in ("random", "same", "alpha", "white", "black", "sparse", "same"):
        a = bytearray(RNG.randbytes(n))
        b = bytearray(RNG.randbytes(n))
        if mode in ("same", "alpha", "sparse"):
            b[:] = a
            if mode == "alpha" and channels == 4:
                b[3::4] = RNG.randbytes(n//4)
            if mode == "sparse":
                for j in range(0, n, channels*17):
                    b[j] ^= 255
        if mode in ("white", "black"):
            high = 255 if mode == "white" else 0
            a[:] = bytes([high])*n
            b[:] = bytes([255-high])*n
        actual = score(png(width, height, a, channels), png(width, height, b, channels), previous is not None)
        previous, expected, worst = reference(a, b, width, box, previous, channels)
        for field, value in expected.items():
            assert isclose(actual[field], value, abs_tol=1e-11), (mode, box, field, value, actual)
        block = actual["worstBlock"]
        assert worst[:3] == (block["mae"], block["x"], block["y"])
        assert isclose(worst[3], block["ssim"], abs_tol=1e-11)


for size in (1, 7, 8, 9, 15, 16, 17, 31):
    for c in (3, 4):
        check(size, size, (0, 0, size, size), c)
        check(size+3, size+4, (1, 2, size, size+1), c)
print("224 PNG pairs OK, including both directions of a 510-step residual and single-pixel edges")
