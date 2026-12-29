#ifndef TENON_RECONSTRUCT_H
#define TENON_RECONSTRUCT_H
#include "player.h"
bool port_trace_cpu(void);
void trace_release(void);
bool port_blit(Surface source);
bool port_filter(bool stabilize);
void filter_release(void);
#endif
