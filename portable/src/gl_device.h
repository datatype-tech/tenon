#ifndef TENON_GL_DEVICE_H
#define TENON_GL_DEVICE_H
#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <GL/gl.h>
#include <GL/glext.h>
#include <windows.h>
// clang-format off
#define TENON_GL(X) \
    X(CREATEPROGRAM, CreateProgram) \
    X(CREATESHADER, CreateShader) \
    X(SHADERSOURCE, ShaderSource) \
    X(COMPILESHADER, CompileShader) \
    X(ATTACHSHADER, AttachShader) \
    X(LINKPROGRAM, LinkProgram) \
    X(GETPROGRAMIV, GetProgramiv) \
    X(GETSHADERIV, GetShaderiv) \
    X(GETPROGRAMINFOLOG, GetProgramInfoLog) \
    X(GETSHADERINFOLOG, GetShaderInfoLog) \
    X(DELETEPROGRAM, DeleteProgram) \
    X(DELETESHADER, DeleteShader) \
    X(USEPROGRAM, UseProgram) \
    X(ACTIVETEXTURE, ActiveTexture) \
    X(GENVERTEXARRAYS, GenVertexArrays) \
    X(BINDVERTEXARRAY, BindVertexArray) \
    X(GENBUFFERS, GenBuffers) \
    X(BINDBUFFER, BindBuffer) \
    X(BUFFERDATA, BufferData) \
    X(ENABLEVERTEXATTRIBARRAY, EnableVertexAttribArray) \
    X(VERTEXATTRIBPOINTER, VertexAttribPointer) \
    X(VERTEXATTRIBIPOINTER, VertexAttribIPointer) \
    X(GENFRAMEBUFFERS, GenFramebuffers) \
    X(BINDFRAMEBUFFER, BindFramebuffer) \
    X(FRAMEBUFFERTEXTURE2D, FramebufferTexture2D) \
    X(CHECKFRAMEBUFFERSTATUS, CheckFramebufferStatus) \
    X(UNIFORM1I, Uniform1i) \
    X(GETUNIFORMLOCATION, GetUniformLocation) \
    X(UNIFORM4FV, Uniform4fv)
// clang-format on
#define DECLARE(upper, name) extern PFNGL##upper##PROC gl##name;
TENON_GL(DECLARE)
#undef DECLARE
#else
#define GL_GLEXT_PROTOTYPES 1
#include <SDL3/SDL_opengl.h>
#endif
#include <stdio.h>

#include "desktop.h"
#include "gpu.h"

typedef struct {
#ifdef _WIN32
    HDC dc;
    HWND window;
    HGLRC context;
#endif
    GLuint buffers[2], vao, shadow, programs[9];
    GLuint scene, layers[2], filtered, frame;
    GLint uniforms[9], phase[2];
    unsigned features;
    int atlas, texels;
} Graphics;
extern Graphics graphics;
#ifdef _WIN32
bool port_gl_start(HWND window);
void port_gl_shutdown(void);
#endif
Box2 port_bounds(void);
bool port_swap(void);
bool port_gl_present(Box2 area, bool capture);
bool port_gl_pipeline(void);
bool port_gl_particles(void);
bool port_gl_materials(unsigned features);
#endif
