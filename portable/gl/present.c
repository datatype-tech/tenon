#include "gl_device.h"

static void bind(int stage, const PortPacket* p) {
    glUseProgram(graphics.programs[stage]);
    if (graphics.uniforms[stage] != -1)
        glUniform4fv(graphics.uniforms[stage], PARAMS, &p->data[0][0]);
}

static bool upload(const PortPacket* p) {
    glBufferData(GL_ARRAY_BUFFER, p->vertices * VERTEX_SIZE, p->points, GL_STREAM_DRAW);
    glBufferData(GL_ELEMENT_ARRAY_BUFFER, p->indices * 4, p->faces, GL_STREAM_DRAW);
    glActiveTexture(GL_TEXTURE0);
    if (p->materials)
        glTexSubImage2D(GL_TEXTURE_2D, 0, 0, 0, TABLE_WIDTH, p->materials, GL_RGBA, GL_FLOAT,
                        p->table);
    if (!p->texel_count || (p->atlas == graphics.atlas && p->texel_count == graphics.texels))
        return true;
    glActiveTexture(GL_TEXTURE1);
    int n = p->texel_count;
    GLint limit = 0;
    glGetIntegerv(GL_MAX_TEXTURE_SIZE, &limit);
    int w = n > 2048 * limit ? 4096 : 2048;
    int h = (n + w - 1) / w;
    if (w > limit || h > limit)
        return false;
    glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA8, w, h, 0, GL_RGBA, GL_UNSIGNED_BYTE, NULL);
    if (glGetError() != GL_NO_ERROR)
        return false;
    if (n >= w)
        glTexSubImage2D(GL_TEXTURE_2D, 0, 0, 0, w, n / w, GL_RGBA, GL_UNSIGNED_BYTE, p->texels);
    if (n % w)
        glTexSubImage2D(GL_TEXTURE_2D, 0, 0, n / w, n % w, 1, GL_RGBA, GL_UNSIGNED_BYTE,
                        p->texels + n - n % w);
    if (glGetError() != GL_NO_ERROR)
        return false;
    graphics.atlas = p->atlas;
    graphics.texels = n;
    return true;
}
static void submit(const PortPacket* p, int phase, int first, int end, bool mapped) {
    if (phase < 0)
        bind(mapped ? 6 : 1, p);
    else {
        bind(mapped ? 7 : 2, p);
        glUniform1i(graphics.phase[mapped], phase);
    }
    const void* offset = (const void*)((uintptr_t)first * sizeof(uint32_t));
    glDrawElements(GL_TRIANGLES, end - first, GL_UNSIGNED_INT, offset);
}
static void scene(const PortPacket* p, int phase) {
    glEnable(GL_DEPTH_TEST);
    int solid = p->indices - (int)p->data[13][2];
    int first = phase == 3 ? solid : 0;
    int end = phase < 0 || phase == 3 ? p->indices : solid;
    if (first == end)
        return;
    int n = (int)p->data[13][3];
    if (!n) {
        submit(p, phase, first, end, p->data[12][3] != 0);
        return;
    }
    int cursor = 0;
    for (int i = 0; i < n && cursor < end; i++) {
        int length = p->runs[i];
        int next = cursor + abs(length);
        if (next > first)
            submit(p, phase, high(cursor, first), low(next, end), length > 0);
        cursor = next;
    }
}
static void layers(bool show) {
    for (int i = 0; i < 2; i++) {
        glActiveTexture(GL_TEXTURE4 + i);
        glBindTexture(GL_TEXTURE_2D, show ? graphics.layers[i] : 0);
    }
}
int port_gpu_frame(const PortPacket* p) {
    const int puffs = (int)p->data[13][0];
    if ((puffs && !port_gl_particles()) || !port_gl_materials((unsigned)p->data[12][3]))
        return 0;
    if (!upload(p)) return 0;
    if (p->data[9][3]) {
        glEnable(GL_DEPTH_TEST);
        glBindFramebuffer(GL_FRAMEBUFFER, graphics.shadow);
        glViewport(0, 0, SHADOW_SIZE, SHADOW_SIZE);
        glClear(GL_DEPTH_BUFFER_BIT);
        scene(p, -1);
    }
    if (graphics.scene) {
        layers(false);
        glBindFramebuffer(GL_FRAMEBUFFER, graphics.scene);
        glViewport(0, 0, screen.width, screen.height);
        glClear(GL_COLOR_BUFFER_BIT | GL_DEPTH_BUFFER_BIT);
        scene(p, 1);
        layers(true);
    }
    Box2 b = port_bounds();
    glBindFramebuffer(GL_FRAMEBUFFER, graphics.filtered);
    if (graphics.filtered)
        glViewport(0, 0, screen.width, screen.height);
    else
        glViewport(b.x, b.y, b.w, b.h);
    glClear(GL_COLOR_BUFFER_BIT | GL_DEPTH_BUFFER_BIT);
    if (graphics.scene) {
        glEnable(GL_DEPTH_TEST);
        glDepthFunc(GL_ALWAYS);
        bind(4, p);
        glDrawArrays(GL_TRIANGLES, 0, 3);
        glDepthFunc(GL_LESS);
        if (p->data[12][1])
            scene(p, 2);
    } else {
        glDisable(GL_DEPTH_TEST);
        bind(0, p);
        glDrawArrays(GL_TRIANGLES, 0, 3);
        scene(p, 0);
    }
    if (p->data[13][2]) {
        glEnable(GL_BLEND);
        glBlendFunc(GL_ONE, GL_ONE_MINUS_SRC_ALPHA);
        glDepthMask(GL_FALSE);
        scene(p, 3);
        glDepthMask(GL_TRUE);
        glDisable(GL_BLEND);
    }
    if (puffs) {
        glEnable(GL_BLEND);
        glBlendFunc(GL_ONE, GL_ONE_MINUS_SRC_ALPHA);
        glDepthMask(GL_FALSE);
        bind(8, p);
        glDrawArrays(GL_TRIANGLES, 0, 6 * puffs);
        glDepthMask(GL_TRUE);
        glDisable(GL_BLEND);
    }
    if (graphics.filtered) {
        glBindFramebuffer(GL_FRAMEBUFFER, 0);
        glViewport(b.x, b.y, b.w, b.h);
        glDisable(GL_DEPTH_TEST);
        glClear(GL_COLOR_BUFFER_BIT);
        bind(5, p);
        glDrawArrays(GL_TRIANGLES, 0, 3);
    }
    return 1;
}
static bool readback(Box2 b) {
    if (b.w <= 0 || b.h <= 0 || b.w > 16384 || b.h > 16384)
        return false;
    uint32_t* color = malloc((size_t)b.w * b.h * 4);
    if (!color)
        return false;
    glReadPixels(b.x, b.y, b.w, b.h, GL_BGRA, GL_UNSIGNED_BYTE, color);
    for (int y = 0; y < screen.height; ++y) {
        int row = b.h - 1 - y * b.h / screen.height;
        for (int x = 0; x < screen.width; ++x)
            screen.pixels[y * screen.width + x] =
                color[row * b.w + x * b.w / screen.width] | 0xff000000;
    }
    free(color);
    return true;
}
bool port_gl_present(Box2 area, bool capture) {
    glDisable(GL_DEPTH_TEST);
    glEnable(GL_BLEND);
    glBlendFunc(GL_ONE, GL_ONE_MINUS_SRC_ALPHA);
    glActiveTexture(GL_TEXTURE3);
    glTexSubImage2D(GL_TEXTURE_2D, 0, 0, 0, screen.width, screen.height, GL_BGRA, GL_UNSIGNED_BYTE,
                    screen.pixels);
    glUseProgram(graphics.programs[3]);
    glDrawArrays(GL_TRIANGLES, 0, 3);
    glDisable(GL_BLEND);
    if (capture && !readback(area))
        return false;
    GLenum error = glGetError();
    if (error != GL_NO_ERROR) {
        fprintf(stderr, "Tenon: OpenGL error %u\n", (unsigned)error);
        return false;
    }
    return port_swap();
}
