#include "joints.h"

/** Array indices survive growth. Removing a body patches the compacted tail index. */
static uint32_t pair(int a, int b) {
    return a < b ? (uint32_t)(a * BODY_CAPACITY + b) : (uint32_t)(b * BODY_CAPACITY + a);
}

static int compare(const void* x, const void* y) {
    uint32_t a = *(const uint32_t*)x, b = *(const uint32_t*)y;
    return (a > b) - (a < b);
}

static void rebuild(JointBook* book) {
    book->skipped = 0;
    book->changed = true;
    for (int i = 0; i < book->count; i++) {
        SharedJoint* j = book->links + i;
        if (j->suppress)
            book->pairs[book->skipped++] = pair(j->index[0], j->index[1]);
    }
    qsort(book->pairs, book->skipped, sizeof(uint32_t), compare);
}

bool port_joint_skip(const Space* w, const Body* a, const Body* b) {
    const JointBook* book = w->joints;
    if (!book || !book->skipped)
        return false;
    uint32_t key = pair((int)(a - w->list), (int)(b - w->list));
    return bsearch(&key, book->pairs, book->skipped, sizeof(uint32_t), compare) != NULL;
}

void port_joint_close(Space* w) {
    if (w->joints) {
        free(w->joints->links);
        free(w->joints);
        w->joints = NULL;
    }
}

void port_joint_detach(Space* w, int index) {
    JointBook* book = w->joints;
    if (!book)
        return;
    int kept = 0;
    for (int i = 0; i < book->count; i++) {
        SharedJoint* j = book->links + i;
        if (j->index[0] == index || j->index[1] == index)
            continue;
        for (int n = 0; n < 2; n++)
            if (j->index[n] == w->count - 1)
                j->index[n] = index;
        if (kept != i)
            book->links[kept] = *j;
        kept++;
    }
    book->count = kept;
    rebuild(book);
}

static SharedJoint* find(Space* w, int64_t key) {
    JointBook* book = w ? w->joints : NULL;
    int lo = 0, hi = book ? book->count : 0;
    while (lo < hi) {
        int mid = (lo + hi) / 2;
        SharedJoint* j = book->links + mid;
        if (j->key == key)
            return j;
        if (j->key < key)
            lo = mid + 1;
        else
            hi = mid;
    }
    return NULL;
}

static int64_t add(int64_t world, const TenonJoint* s) {
    Space* w = port_space(world);
    if (!w || w->last_joint == INT64_MAX)
        return 0;
    Body *a = port_body(w, s->a), *b = port_body(w, s->b);
    if (!a || !b || (!a->inverse && !b->inverse))
        return 0;
    if (!w->joints && !(w->joints = calloc(1, sizeof(JointBook))))
        return 0;
    JointBook* book = w->joints;
    if (book->count == TENON_JOINT_CAP)
        return 0;
    if (book->count == book->capacity) {
        int n = book->capacity ? book->capacity * 2 : 8;
        SharedJoint* links = realloc(book->links, n * sizeof(SharedJoint));
        if (!links)
            return 0;
        book->links = links;
        book->capacity = n;
    }
    SharedJoint* j = book->links + book->count++;
    *j = (SharedJoint){.key = ++w->last_joint,
                       .kind = s->type,
                       .suppress = !s->collide,
                       .low = s->low,
                       .high = s->high,
                       .cone = s->cone,
                       .index = {(int)(a - w->list), (int)(b - w->list)}};
    port_joint_bind(j, a, b, s);
    book->changed = true;
    if (j->suppress) {
        uint32_t key = pair(j->index[0], j->index[1]);
        int i = book->skipped++;
        while (i && book->pairs[i - 1] > key) {
            book->pairs[i] = book->pairs[i - 1];
            i--;
        }
        book->pairs[i] = key;
    }
    w->rest = 0;
    return j->key;
}

static int32_t remove_joint(int64_t world, int64_t key) {
    Space* w = port_space(world);
    SharedJoint* j = find(w, key);
    if (!j)
        return 0;
    JointBook* book = w->joints;
    size_t count = (size_t)(book->links + --book->count - j);
    memmove(j, j + 1, count * sizeof(*j));
    rebuild(book);
    w->rest = 0;
    return 1;
}

static int32_t drive(int64_t world, int64_t key, int32_t mode, double target, double cap, double hz,
                     double damping) {
    Space* w = port_space(world);
    SharedJoint* j = find(w, key);
    if (!j || (j->kind != TENON_HINGE && j->kind != TENON_SLIDER))
        return 0;
    if (j->mode != mode)
        w->joints->changed = true;
    j->mode = mode;
    j->target = mode == 2 ? bound(target, j->low, j->high) : target;
    j->cap = cap;
    j->hz = hz;
    j->damping = damping;
    w->rest = 0;
    return 1;
}

static double read_joint(int64_t world, int64_t key, int32_t field) {
    Space* w = port_space(world);
    SharedJoint* j = find(w, key);
    if (!j)
        return NAN;
    if (field == 1)
        return j->reaction;
    JointPose p = port_joint_pose(j, w->list + j->index[0], w->list + j->index[1]);
    if (field == 2)
        return j->kind == TENON_SWING ? p.twist : NAN;
    if (j->kind == TENON_HINGE)
        return p.twist;
    if (j->kind == TENON_SLIDER)
        return dot3(p.axis, p.offset);
    if (j->kind == TENON_SWING)
        return p.angle;
    return sqrt(length2(p.offset.v));
}

const TenonJointAPI tenon_shared_joints = {add, remove_joint, drive, read_joint};
