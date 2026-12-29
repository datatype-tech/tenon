#ifndef TENON_RESIDENT_H
#define TENON_RESIDENT_H
#include <stdbool.h>
#include <stdint.h>

enum { PAGE_FACES = 32, PAGE_POINTS = 3 * PAGE_FACES, PAGE_SLOTS = 16384 };
int port_count(void);
const uint32_t* port_remap(void);
bool port_record_pages(int first, int faces, uint32_t limit, uint32_t key);
void port_reset_resident(void);
void port_free_resident(void);
#endif
