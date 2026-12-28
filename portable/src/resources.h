#ifndef TENON_RESOURCES_H
#define TENON_RESOURCES_H
#include <stdint.h>
typedef struct {
    const char* name;
    int offset, length;
} PortAsset;
#ifdef TENON_EDITOR_WASM
extern PortAsset* editor_index;
extern unsigned char* editor_data;
#endif
extern const PortAsset port_index[];
extern const unsigned char port_data[];
int port_embedded(const void* data);
const PortAsset* port_lookup(const char* path);
int port_block_read(const uint8_t* key, uint8_t* out, uint32_t length);
const unsigned char* port_asset(const char* path, int* size);
#endif
