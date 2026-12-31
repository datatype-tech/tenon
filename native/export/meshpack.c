#include <meshoptimizer.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

/** Private ABI for the SDK's offline GLB packer. With no destination, return
 * the upper bound. Verify every encoded stream byte-for-byte before export. */
size_t tenon_meshpack(int mode, int version, int stride, size_t bytes, const unsigned char* src,
                      unsigned char* dst, size_t capacity) {
    if (!src || !bytes || bytes > 256u * 1024 * 1024 || (unsigned)version > 1 || stride < 1 ||
        stride > 256 || bytes % stride || (mode ? stride != 2 && stride != 4 : stride % 4))
        return 0;
    size_t n = bytes / stride;
    size_t bound = mode ? meshopt_encodeIndexSequenceBound(n, 1u << 31)
                        : meshopt_encodeVertexBufferBound(n, stride);
    if (!dst)
        return bound;
    if (capacity < bound)
        return 0;
    size_t size = 0;
    if (mode) {
        unsigned* indices = malloc(n * sizeof(unsigned));
        if (!indices)
            return 0;
        for (size_t i = 0; i < n; i++) {
            indices[i] = 0;
            memcpy(&indices[i], src + i * stride, stride);
        }
        size = meshopt_encodeIndexSequence(dst, capacity, indices, n);
        free(indices);
    } else {
        size = meshopt_encodeVertexBufferLevel(dst, capacity, src, n, stride, 2, version);
    }
    if (!size)
        return 0;
    void* check = malloc(bytes);
    if (!check)
        return 0;
    int error = mode ? meshopt_decodeIndexSequence(check, n, stride, dst, size)
                     : meshopt_decodeVertexBuffer(check, n, stride, dst, size);
    if (error || memcmp(check, src, bytes))
        size = 0;
    free(check);
    return size;
}
