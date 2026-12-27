#ifndef TENON_SOFTWARE_OPTICS_H
#define TENON_SOFTWARE_OPTICS_H
#include "draw.h"

V3 port_optics(V3 p, V3 n, int object, float shadow);
V3 water_reflection(V3 p, V3 ray, V3 sky);
float water_transmission(V3 p, V3 ray, V3 absorption, V3* water);
float water_noise(float x, float z);
float water_wake(V3 p, const Liquid* water);
#endif
