#include "../../native/portable.h"
#ifdef __wasm__
__attribute__((import_module("tenon"), import_name("script"))) extern int
browser_script(int query, int remaining, const char* message);
int32_t tenon_port_script(int32_t query, int32_t remaining, const char* message,
                          const char* brief) {
    (void)brief;
    return browser_script(query, remaining, message);
}
#else
#include "desktop.h"
#include "monitor.h"
#include <stdio.h>
#include <string.h>

static const char* expression;
static int mode;
char port_script_brief[192];

bool port_script_option(const char* key, const char* arg) {
    if (mode || !*arg || strlen(arg) > 256)
        return false;
    mode = !strcmp(key, "--break") ? 2 : 1;
    expression = arg;
    return true;
}

/** Read the launch rule once. A subsequent message is consumed synchronously
 * so no references to the script's temporary arena survive the tick. */
int32_t tenon_port_script(int32_t query, int32_t remaining, const char* message,
                          const char* brief) {
    if (query == -1)
        return mode;
    if (!mode)
        return 0;
    if (query >= 0)
        return (size_t)query < strlen(expression) ? (unsigned char)expression[query] : 0;
    if (query != -2 && query != -3)
        return 0;
    fprintf(stderr, "TENON_SCRIPT %s\n", message);
    port_times_script(message);
    snprintf(port_script_brief, sizeof port_script_brief, "%s", brief);
    if (query != -3 || headless)
        return 0;
    return port_script_pause(remaining);
}
#endif
