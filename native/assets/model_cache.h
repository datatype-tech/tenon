#ifndef TENON_MODEL_CACHE_H
#define TENON_MODEL_CACHE_H

#include "document.h"
#include "regions.h"

/** A single importer borrows one parsed document at a time. All live leases
 * have fresh ids, including a document taken out of the regional cache. */
typedef struct {
    const RegionFile* file;
    uint64_t serial;
} Dependency;

typedef struct Model {
    Document doc;
    struct Model *older, *newer;
    Library* owner;
    int64_t library, origin;
    uint64_t bytes;
    Dependency* files;
    size_t count, capacity;
    struct AttributeSet** attributes;
    bool transient;
} Model;

bool model_open(Document* doc, cgltf_options* options, const char* path);
void model_dependency(Model* m, const RegionFile* part);
void model_close(Document* doc, bool valid);
void model_dispose(Document* doc);
bool model_select(Document* doc, const cgltf_mesh* mesh, int part);
void model_retain(Document* doc, const cgltf_mesh* mesh, int part);
void model_clear(Document* doc);

#endif
