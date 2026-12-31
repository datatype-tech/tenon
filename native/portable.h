#ifndef TENON_PORTABLE_H
#define TENON_PORTABLE_H
#include <stdint.h>

int32_t tenon_port_resolution(int32_t width, int32_t rays);
int32_t tenon_port_texture_filter(int32_t taps);
int32_t tenon_port_graphics(int32_t aa, int32_t style, int32_t strength, double detail);
int32_t tenon_port_dlss(int32_t policy, int32_t preset, int32_t target, int32_t rr,
                        const char* sr_model, const char* rr_model);
int32_t tenon_port_presentation(int32_t generation, int32_t target, const char* reflex);
int32_t tenon_port_open(const char* title);
int32_t tenon_port_pad(int32_t kind, int32_t mask, const char* mark, const char* label);
int32_t tenon_port_option(int32_t slot);
int32_t tenon_port_script(int32_t query, int32_t remaining, const char* message, const char* brief);
int32_t tenon_port_pump(void);
int32_t tenon_port_progress(int32_t completed, int32_t total);
int32_t tenon_port_input(int32_t slot);
int32_t tenon_port_show(void);
int32_t tenon_port_close(void);
int32_t tenon_port_camera(double ex, double ey, double ez, double tx, double ty, double tz,
                          double ux, double uy, double uz, double fov, double ortho);
int32_t tenon_port_lens(double aperture, double focus);
int32_t tenon_port_sky(int32_t mode, double time, double wind, int32_t top, int32_t horizon,
                       int32_t ground);
int32_t tenon_port_absorption(int32_t index, double r, double g, double b);
int32_t tenon_port_primitive(int32_t object, int32_t material, int32_t shape, int32_t segments,
                             double xx, double xy, double xz, double ox, double yx, double yy,
                             double yz, double oy, double zx, double zy, double zz, double oz);
int32_t tenon_port_remember(void);
int32_t tenon_port_pattern(int32_t index, int32_t kind, double r, double g, double b,
                           double amount);
int32_t tenon_port_optics(int32_t index, double transmit, double ior);
int32_t tenon_port_material(int32_t index, double r, double g, double b, double metal, double rough,
                            double er, double eg, double eb, double scale);
int32_t tenon_port_subset(int32_t material, int32_t object, int32_t count);
int32_t tenon_port_element(int32_t a, int32_t b, int32_t c);
int32_t tenon_port_grade(double ev, double contrast, double saturation, double temperature,
                         double vignette, double bloom);
int32_t tenon_port_filmic(void);
int32_t tenon_port_finish(void);

#endif
