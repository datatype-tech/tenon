#ifndef TENON_INPUT_H
#define TENON_INPUT_H
#include <SDL3/SDL.h>
void input_reset(void);
void input_connect(void);
bool window_active(void);
bool window_refresh(bool verify);
bool window_prepare_input(void);
SDL_Rect window_viewport(const SDL_Surface* source, const SDL_Surface* destination);
bool window_blit(SDL_Window* window, SDL_Surface* source, bool verify);
#endif
