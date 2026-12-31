#ifndef TENON_FILM_POOL_H
#define TENON_FILM_POOL_H
#include "../scene.h"

enum { FILM_MAX_LANES = 64 };
typedef struct FilmPool FilmPool;
typedef void (*ShadeFilm)(Frame* source, Frame* scratch);

/** Run one invocation per participant. The caller is one of the requested lanes. */
unsigned film_run(FilmPool** owner, Frame* source, unsigned lanes, ShadeFilm shade);
void film_stop(FilmPool* pool);
#endif
