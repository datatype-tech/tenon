#ifndef TENON_TEXT_SDL_H
#define TENON_TEXT_SDL_H
#include <SDL3/SDL.h>
#include "text_events.h"

SDL_Window* text_viewport(SDL_Rect* rect);
bool text_event(const SDL_Event* event);
#endif
