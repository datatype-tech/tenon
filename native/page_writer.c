#include "assets/page_format.h"
#include <stdio.h>
#include <limits.h>

typedef struct {
    uint32_t stamp, key;
} Lookup;
static struct {
    FILE* file;
    char* path;
    TvHeader header;
    TvEntry* nodes;
    Lookup* map;
    uint32_t count, vertices, used;
    TvVertex* data;
    uint32_t* elements;
} book;

int32_t tenon_pages_finish(int32_t commit) {
    if (!book.file)
        return 0;
    bool ok = commit && !book.data && book.used == 0 && book.count == book.header.count;
    if (ok) {
        size_t n = sizeof(TvEntry) * book.count;
        book.header.check = tv_check(book.nodes, n);
        ok = !fseek(book.file, 0, SEEK_SET) &&
             fwrite(&book.header, sizeof(TvHeader), 1, book.file) == 1 &&
             fwrite(book.nodes, 1, n, book.file) == n;
    }
    if (fclose(book.file) != 0)
        ok = false;
    if (!ok)
        remove(book.path);
    free(book.path);
    free(book.nodes);
    free(book.data);
    free(book.elements);
    free(book.map);
    memset(&book, 0, sizeof(book));
    return ok;
}

int32_t tenon_pages_create(const char* path, int32_t pages, int32_t vertices, int32_t faces) {
    if (!path || !*path || book.file || pages < 1 || pages > TVG_NODES || vertices < 1 ||
        vertices > TVG_MAX * 3 || faces < 1 || faces > TVG_MAX)
        return 0;
    book.path = malloc(strlen(path) + 1);
    if (!book.path)
        return 0;
    strcpy(book.path, path);
    book.file = fopen(path, "wbx");
    if (!book.file) {
        free(book.path);
        book.path = NULL;
        return 0;
    }
    book.nodes = calloc(pages, sizeof(TvEntry));
    book.map = calloc(vertices, sizeof(Lookup));
    book.vertices = vertices;
    book.header = (TvHeader){TVG1, pages, faces, sizeof(TvHeader) + pages * sizeof(TvEntry), 0};
    if (!book.nodes || !book.map || fseek(book.file, book.header.length, SEEK_SET))
        return tenon_pages_finish(0);
    return 1;
}

int32_t tenon_pages_cluster(int32_t left, int32_t right, int32_t faces, double x, double y,
                            double z, double radius, double error) {
    if (!book.file || book.used || book.data || book.count >= book.header.count || faces < 1 ||
        faces > (int32_t)book.header.source)
        return 0;
    if (left == -1 && right == -1) {
        if (faces > 96)
            return 0;
    } else if ((uint32_t)left >= book.count || (uint32_t)right >= book.count || left == right)
        return 0;
    TvEntry* n = book.nodes + book.count++;
    *n = (TvEntry){.center = {x, y, z},
                   .radius = radius,
                   .error = error,
                   .left = left,
                   .right = right,
                   .offset = book.header.length,
                   .faces = faces};
    book.data = malloc(3 * faces * sizeof(TvVertex));
    book.elements = malloc(3 * faces * sizeof(uint32_t));
    return tv_bounds(n) && book.data && book.elements;
}

static bool encode(TvEntry* entry) {
    size_t length = tv_length(entry);
    if (length > INT_MAX - book.header.length)
        return false;
    unsigned char* buffer = malloc(length);
    if (!buffer)
        return false;
    unsigned char* p = buffer;
    for (unsigned i = 0; i < entry->vertices; ++i) {
        const TvVertex* v = book.data + i;
        memcpy(p, v->p, 12);
        p += 12;
        if (entry->mask & 1) {
            memcpy(p, v->n, 12);
            p += 12;
        }
        if (entry->mask & 2) {
            memcpy(p, v->uv, 8);
            p += 8;
        }
        if (entry->mask & 4) {
            memcpy(p, v->uv + 2, 8);
            p += 8;
        }
    }
    unsigned width = tv_width(entry->vertices);
    for (unsigned i = 0; i < book.used; ++i, p += width)
        memcpy(p, book.elements + i, width);
    entry->length = (uint32_t)length;
    entry->check = tv_check(buffer, length);
    book.header.length += entry->length;
    bool ok = fwrite(buffer, 1, length, book.file) == length;
    free(buffer);
    free(book.data);
    free(book.elements);
    book.data = NULL;
    book.elements = NULL;
    book.used = 0;
    return ok;
}

int32_t tenon_pages_corner(int32_t source, double x, double y, double z, double nx, double ny,
                           double nz, double u, double v, double s, double t) {
    if (!book.data || !book.elements || !book.count || (uint32_t)source >= book.vertices)
        return 0;
    TvEntry* e = book.nodes + book.count - 1;
    Lookup* link = book.map + source;
    if (link->stamp != book.count) {
        TvVertex q = {{x, y, z}, {nx, ny, nz}, {u, v, s, t}};
        for (int i = 0; i < 3; i++)
            if (!isfinite(q.p[i]) || !isfinite(q.n[i]))
                return 0;
        for (int i = 0; i < 4; i++)
            if (!isfinite(q.uv[i]))
                return 0;
        link->key = e->vertices++;
        link->stamp = book.count;
        book.data[link->key] = q;
        if (nx != 0 || ny != 0 || nz != 0)
            e->mask |= 1;
        if (u != 0 || v != 0)
            e->mask |= 2;
        if (s != 0 || t != 0)
            e->mask |= 4;
    }
    book.elements[book.used++] = link->key;
    return book.used < 3 * e->faces || encode(e);
}
