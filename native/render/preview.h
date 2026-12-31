#ifndef TENON_PREVIEW_DEVICE_H
#define TENON_PREVIEW_DEVICE_H
#include "scene.h"

/** Called by the frame owner. No application, camera or frame handle survives a request. */
Gpu* preview_acquire(int index, int backend, unsigned dlss, int* status);
void preview_release(Gpu* gpu);
bool gpu_suspend(Gpu* gpu);
#endif
