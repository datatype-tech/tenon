#ifndef TENON_RESOURCES_H
#define TENON_RESOURCES_H
#include <stdint.h>
typedef struct {
    const char* name;
    int offset, length;
} PortAsset;
extern const PortAsset port_index[];
extern const unsigned char port_data[];
const unsigned char* port_asset(const char* path, int* size);
#endif
