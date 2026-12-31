"""Three-way line merge using the same unique-line anchors as the editor draft resolver."""
from bisect import bisect_left
from collections import Counter


def anchors(left, right, a, b, c, d):
    """Find the longest increasing sequence of unambiguous matching lines."""
    left_count, right_count = Counter(left[a:b]), Counter(right[c:d])
    index = {right[i]: i for i in range(c, d) if right_count[right[i]] == 1}
    ends, paths = [], []
    for i in range(a, b):
        line = left[i]
        if left_count[line] != 1 or line not in index:
            continue
        j = index[line]
        pos = bisect_left(ends, j)
        item = i, j, (paths[pos - 1] if pos else None)
        if pos == len(ends):
            ends.append(j)
            paths.append(item)
        else:
            ends[pos], paths[pos] = j, item
    result = []
    top = paths[-1] if paths else None
    while top:
        i, j, top = top
        result.append((i, j))
    return reversed(result)


def edits(base, side, identity):
    def visit(a, b, c, d, depth):
        while a < b and c < d and base[a] == side[c]:
            a, c = a + 1, c + 1
        while a < b and c < d and base[b - 1] == side[d - 1]:
            b, d = b - 1, d - 1
        if a == b and c == d:
            return
        points = []
        if depth < 11 and a < b and c < d and b - a + d - c <= 160000:
            points = list(anchors(base, side, a, b, c, d))
        if not points:
            yield a, b, identity, "".join(side[c:d])
            return
        for i, j in points:
            yield from visit(a, i, c, j, depth + 1)
            a, c = i + 1, j + 1
        yield from visit(a, b, c, d, depth + 1)

    return list(visit(0, len(base), 0, len(side), 0))


def segment(source, start, end, changes):
    result = []
    for a, b, _, text in changes:
        result.extend(source[start:a])
        result.append(text)
        start = b
    return "".join(result + source[start:end])


def merge(base, local, incoming, choose):
    if base == local or local == incoming:
        return incoming
    if base == incoming:
        return local
    if max(map(lambda text: text.count("\n"), (base, local, incoming))) > 160000:
        return choose("全文", base, local, incoming)
    source, ours, theirs = (text.splitlines(keepends=True) for text in (base, local, incoming))
    changes = sorted(edits(source, ours, 0) + edits(source, theirs, 1))
    i, cursor, output = 0, 0, []
    while i < len(changes):
        start, end = changes[i][:2]
        output.extend(source[cursor:start])
        sides = [], []
        while i < len(changes):
            a, b, side, _ = changes[i]
            if a >= end and not a == b == start == end:
                break
            sides[side].append(changes[i])
            end = max(end, b)
            i += 1
        left, right = (segment(source, start, end, group) for group in sides)
        if sides[0] and sides[1] and left != right:
            output.append(choose(f"第 {start + 1} 行", "".join(source[start:end]), left, right))
        else:
            output.append(left if sides[0] else right)
        cursor = end
    return "".join(output + source[cursor:])
