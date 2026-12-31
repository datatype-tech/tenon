/** Only linked into the static IDE's scene worker and its embedded player.
 * A Wasm instance owns the immutable editor pack for its entire lifetime. */
#include "resources.h"
#include "inspect.h"
#include "trace.h"
#include "player.h"

#define EXPOSE(name) __attribute__((export_name(name)))

PortAsset* editor_index;
unsigned char* editor_data;
static uint32_t capacity, available, files;

EXPOSE("stage_begin")
unsigned char* stage_begin(uint32_t entries, uint32_t bytes) {
    if (editor_data || entries == 0 || entries > 8192 || bytes == 0 || bytes > (192u << 20))
        return NULL;
    editor_index = calloc(entries + 1, sizeof(PortAsset));
    editor_data = malloc(bytes);
    capacity = entries;
    available = bytes;
    return editor_index ? editor_data : NULL;
}

EXPOSE("stage_file")
int stage_file(uint32_t name, uint32_t offset, uint32_t length) {
    if (files >= capacity || name >= offset || offset >= available ||
        length >= available - offset || !memchr(editor_data + name, 0, offset - name) ||
        editor_data[offset + length])
        return 0;
    editor_index[files++] = (PortAsset){(const char*)editor_data + name, (int)offset, (int)length};
    return 1;
}

/** Camera-space ID rays use the same BVH as the rendered frame. A smaller
 * pick buffer bounds CPU cost on high-DPI devices independently of film size. */
EXPOSE("stage_ids")
uint32_t* stage_ids(int width, int height) {
    if (width < 1 || height < 1 || width > 1280 || height > 720 || !world.count)
        return NULL;
    uint32_t* ids = calloc((size_t)width * height, sizeof(uint32_t));
    if (!ids)
        return NULL;
    const float sx = (float)screen.width / width, sy = (float)screen.height / height;
    for (int y = 0; y < height; ++y) {
        for (int x = 0; x < width; ++x) {
            float forward;
            PhotoRay ray = port_camera_ray((x + .5f) * sx, (y + .5f) * sy, &forward);
            PhotoHit hit;
            if (photo_cast(&world, ray, &hit))
                ids[y * width + x] = world.points[world.faces[hit.id].a].tag & 0xffffffu;
        }
    }
    return ids;
}
