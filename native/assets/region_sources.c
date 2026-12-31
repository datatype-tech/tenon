#include "regions.h"

/** Keep the highest priority request for each region. Prefer the present position
 * over an equally important prediction and keep submission order for other ties. */
static void insert(StreamPlan* plan, int region, int rank) {
    if (region < 0)
        return;
    Interest* row = plan->queue;
    int i = 0;
    while (i < plan->size && row[i].region != region)
        ++i;
    if (i == plan->size)
        ++plan->size;
    else if (row[i].rank >= rank)
        return;
    while (i && row[i - 1].rank < rank) {
        row[i] = row[i - 1];
        --i;
    }
    row[i] = (Interest){region, rank};
}

int32_t tenon_regions_source(int64_t id, int32_t at, int32_t ahead, int32_t priority,
                             int32_t activate) {
    Library* p = region_library(id);
    if (!p || region_current() || p->plan.count >= REGION_SOURCES || at < -1 ||
        at >= REGION_COUNT || ahead < -1 || ahead >= REGION_COUNT || (unsigned)priority > 255 ||
        (unsigned)activate > 1)
        return 0;
    StreamPlan* plan = &p->plan;
    if (!plan->count)
        plan->skip = plan->lead = -1;
    ++plan->count;
    if (activate && at >= 0 && priority + 1 > plan->priority) {
        plan->focus = at;
        plan->priority = priority + 1;
    }
    insert(plan, at, priority * 2 + 1);
    insert(plan, ahead, priority * 2);
    return 1;
}

int32_t tenon_regions_focus(int64_t id) {
    Library* p = region_library(id);
    return p && p->plan.priority ? p->plan.focus : -1;
}

/** Exclude the activation target or the retained scene when planning a prepared candidate. */
int32_t tenon_regions_lead(int64_t id, int32_t skip) {
    Library* p = region_library(id);
    if (!p || skip < -1 || skip >= REGION_COUNT)
        return -1;
    StreamPlan* plan = &p->plan;
    plan->skip = skip;
    plan->lead = -1;
    for (int i = 0; i < plan->size; ++i) {
        if (plan->queue[i].region != skip) {
            plan->lead = plan->queue[i].region;
            break;
        }
    }
    return plan->lead;
}

void tenon_regions_cancel(int64_t id) {
    Library* p = region_library(id);
    if (p)
        p->plan = (StreamPlan){0};
}

static bool resident(const Library* p, int group) {
    const Region* g = p->groups + group;
    for (unsigned i = 0; i < g->count; ++i) {
        const RegionFile* f = p->assets + g->files[i];
        if (f->loaded < f->size)
            return false;
    }
    return true;
}

int32_t tenon_regions_resident(int64_t id, int32_t group) {
    Library* p = region_library(id);
    return p && (unsigned)group < REGION_COUNT && resident(p, group);
}

/** Files shared between cells count once. A missing hint must not fail the active scene. */
static int fetch(Library* p, int index, uint32_t* remaining) {
    Region* g = p->groups + index;
    for (unsigned i = 0; i < g->count; ++i) {
        RegionFile* f = p->assets + g->files[i];
        if (f->pin == p->epoch)
            continue;
        if (f->size <= *remaining) {
            f->pin = p->epoch;
            *remaining -= f->size;
        } else
            ++p->deferred;
    }
    int status = region_load(p, g);
    if (status < 0)
        ++p->stream[3];
    return status;
}

/** Consume all priorities within one epoch and one block budget. A decoded scene or
 * prepared candidate may no longer need its encoded files, so omit those requests. */
int32_t tenon_regions_tick(int64_t id, int32_t current, int32_t predicted) {
    Library* p = region_library(id);
    if (!p || region_current() || current < -1 || current >= REGION_COUNT || predicted < -1 ||
        predicted >= REGION_COUNT || (current < 0 && predicted >= 0))
        return -1;
    ++p->epoch;
    p->pending = p->spent = 0;
    StreamPlan* plan = &p->plan;
    p->stream[0] = plan->count;
    p->stream[1] = plan->size;
    p->stream[2] = p->stream[3] = 0;
    uint32_t remaining = p->budget;
    int status = 0;
    if (current >= 0) {
        Region* g = p->groups + current;
        remaining -= g->size;
        for (unsigned i = 0; i < g->count; ++i)
            p->assets[g->files[i]].pin = p->epoch;
        status = region_load(p, g);
        if (status > 0 && predicted >= 0 && predicted != current &&
            fetch(p, predicted, &remaining) > 0)
            status = 3;
    }
    if (!plan->count)
        return status;
    if (status > 0 || current < 0) {
        for (int i = 0; i < plan->size; ++i) {
            int region = plan->queue[i].region;
            if (region != current && region != predicted && region != plan->skip &&
                (current >= 0 || region != plan->lead))
                fetch(p, region, &remaining);
        }
    }
    for (int i = 0; i < plan->size; ++i)
        p->stream[2] += resident(p, plan->queue[i].region);
    *plan = (StreamPlan){0};
    return status;
}
