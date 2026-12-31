#ifndef TENON_NGX_MATRICES_H
#define TENON_NGX_MATRICES_H

/** Row vectors, unjittered projection, positive view depth, clip depth in [0, 1]. */
typedef struct {
    float m[16];
} Matrix;

typedef struct {
    Matrix view, clip, inverse_view, inverse_clip;
    float half_width, half_height;
} Projection;

static inline Matrix multiply(Matrix a, Matrix b) {
    Matrix out = {0};
    for (unsigned i = 0; i < 4; ++i)
        for (unsigned j = 0; j < 4; ++j)
            for (unsigned k = 0; k < 4; ++k)
                out.m[i * 4 + j] += a.m[i * 4 + k] * b.m[k * 4 + j];
    return out;
}

static inline Matrix reproject(const Projection* from, const Projection* to) {
    return multiply(multiply(from->inverse_clip, multiply(from->inverse_view, to->view)), to->clip);
}
#endif
