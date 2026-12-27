#ifndef TENON_STORAGE_H
#define TENON_STORAGE_H
#include <stdint.h>
enum { SAVE_LIMIT = 8 * 1024 * 1024 };
#ifdef __wasm__
__attribute__((import_module("tenon"),import_name("fetchSave")))
#endif
int port_fetch(const char* key,char* out,int capacity);
#ifdef __wasm__
__attribute__((import_module("tenon"),import_name("storeSave")))
#endif
int port_store(const char* key,const char* data,int size);
const char* port_read_text(const char* path, int* length);
int port_saved(const char* path);
#endif
