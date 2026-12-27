#ifndef TENON_INPUT_H
#define TENON_INPUT_H
#include <SDL3/SDL.h>
void input_reset(void);
void input_connect(void);
bool window_active(void);
bool window_refresh(bool verify);
#endif
