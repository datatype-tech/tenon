#include "gl_device.h"
Graphics graphics;

static GLuint program(int vertex, int fragment, unsigned features) {
    char header[64];
    snprintf(header, sizeof(header), "#version 330 core\n#define TENON_FEATURES %u\n", features);
    GLuint id = glCreateProgram();
    const int indices[] = {vertex, fragment};
    GLint ok = 0;
    char message[1024];
    for (int i = 0; i < 2; i++) {
        GLuint s = glCreateShader(i ? GL_FRAGMENT_SHADER : GL_VERTEX_SHADER);
        const char* parts[] = {header, port_shaders[indices[i]]};
        glShaderSource(s, 2, parts, NULL);
        glCompileShader(s);
        glGetShaderiv(s, GL_COMPILE_STATUS, &ok);
        if (!ok) {
            glGetShaderInfoLog(s, sizeof(message), NULL, message);
            fprintf(stderr, "Tenon shader: %s\n", message);
            return 0;
        }
        glAttachShader(id, s);
        glDeleteShader(s);
    }
    glLinkProgram(id);
    glGetProgramiv(id, GL_LINK_STATUS, &ok);
    if (!ok) {
        glGetProgramInfoLog(id, sizeof(message), NULL, message);
        fprintf(stderr, "Tenon program: %s\n", message);
        return 0;
    }
    glUseProgram(id);
    const char* names[] = {"paints",     "texels",     "shadowMap", "overlay",
                           "sceneColor", "sceneDepth", "fluxMap",   "frameColor", "frameDepth"};
    for (unsigned i = 0; i < sizeof names / sizeof names[0]; ++i)
        glUniform1i(glGetUniformLocation(id, names[i]), i);
    return id;
}

static GLuint attachment(int unit, int width, int height, bool depth, bool linear) {
    GLuint texture;
    glGenTextures(1, &texture);
    glActiveTexture(GL_TEXTURE0 + unit);
    glBindTexture(GL_TEXTURE_2D, texture);
    GLint mode = linear ? GL_LINEAR : GL_NEAREST;
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, mode);
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, mode);
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
    glTexImage2D(GL_TEXTURE_2D, 0, depth ? GL_DEPTH_COMPONENT24 : GL_RGBA8, width, height, 0,
                 depth ? GL_DEPTH_COMPONENT : GL_RGBA, depth ? GL_UNSIGNED_INT : GL_UNSIGNED_BYTE,
                 NULL);
    glFramebufferTexture2D(GL_FRAMEBUFFER, depth ? GL_DEPTH_ATTACHMENT : GL_COLOR_ATTACHMENT0,
                           GL_TEXTURE_2D, texture, 0);
    return texture;
}
static bool targets(void) {
    int quality = tenon_port_option(EFFECTS);
    int w = screen.width, h = screen.height;
    glGenFramebuffers(1, &graphics.shadow);
    glBindFramebuffer(GL_FRAMEBUFFER, graphics.shadow);
    attachment(2, SHADOW_SIZE, SHADOW_SIZE, true, false);
    if (quality >= 2) {
        attachment(6, SHADOW_SIZE, SHADOW_SIZE, false, false);
        glDrawBuffer(GL_COLOR_ATTACHMENT0);
    } else
        glDrawBuffer(GL_NONE);
    glReadBuffer(GL_NONE);
    if (glCheckFramebufferStatus(GL_FRAMEBUFFER) != GL_FRAMEBUFFER_COMPLETE)
        return false;
    if (quality == 0)
        return true;
    glGenFramebuffers(1, &graphics.scene);
    glBindFramebuffer(GL_FRAMEBUFFER, graphics.scene);
    graphics.layers[0] = attachment(4, w, h, false, true);
    graphics.layers[1] = attachment(5, w, h, true, false);
    glDrawBuffer(GL_COLOR_ATTACHMENT0);
    if (glCheckFramebufferStatus(GL_FRAMEBUFFER) != GL_FRAMEBUFFER_COMPLETE)
        return false;
    if (quality == 1)
        return true;
    glGenFramebuffers(1, &graphics.filtered);
    glBindFramebuffer(GL_FRAMEBUFFER, graphics.filtered);
    graphics.frame = attachment(7, w, h, false, true);
    attachment(8, w, h, true, false);
    glDrawBuffer(GL_COLOR_ATTACHMENT0);
    return glCheckFramebufferStatus(GL_FRAMEBUFFER) == GL_FRAMEBUFFER_COMPLETE;
}

// Keep the plain shaders and one material pair containing all texture slots
// requested so far. Growing this mask can cause at most six recompilations.
bool port_gl_materials(unsigned features) {
    if ((features & ~graphics.features) == 0)
        return true;
    const unsigned combined = features | graphics.features;
    GLuint depth = program(DEPTH_VERTEX, DEPTH_FRAGMENT, combined);
    GLuint color = program(WORLD_VERTEX, WORLD_FRAGMENT, combined);
    if (!depth || !color) {
        if (depth)
            glDeleteProgram(depth);
        if (color)
            glDeleteProgram(color);
        return false;
    }
    for (int i = 6; i < 8; i++) {
        if (graphics.programs[i])
            glDeleteProgram(graphics.programs[i]);
        graphics.programs[i] = i == 6 ? depth : color;
        graphics.uniforms[i] = glGetUniformLocation(graphics.programs[i], "f[0]");
    }
    graphics.phase[1] = glGetUniformLocation(color, "phase");
    graphics.features = combined;
    return true;
}

bool port_gl_particles(void) {
    if (graphics.programs[8])
        return true;
    graphics.programs[8] = program(PUFF_VERTEX, PUFF_FRAGMENT, 0);
    if (!graphics.programs[8])
        return false;
    graphics.uniforms[8] = glGetUniformLocation(graphics.programs[8], "f[0]");
    return true;
}

bool port_gl_pipeline(void) {
    graphics.features = 0;
    graphics.programs[8] = 0;
    graphics.programs[6] = graphics.programs[7] = 0;
    const int stages[][2] = {{SCREEN_VERTEX, SKY_FRAGMENT},     {DEPTH_VERTEX, DEPTH_FRAGMENT},
                             {WORLD_VERTEX, WORLD_FRAGMENT},    {SCREEN_VERTEX, OVERLAY_FRAGMENT},
                             {SCREEN_VERTEX, COMPOSE_FRAGMENT}, {SCREEN_VERTEX, FINISH_FRAGMENT}};
    for (int i = 0; i < 4 + tenon_port_option(EFFECTS); ++i) {
        graphics.programs[i] = program(stages[i][0], stages[i][1], 0);
        if (!graphics.programs[i])
            return false;
        graphics.uniforms[i] = glGetUniformLocation(graphics.programs[i], "f[0]");
    }
    graphics.phase[0] = glGetUniformLocation(graphics.programs[2], "phase");
    glGenVertexArrays(1, &graphics.vao);
    glBindVertexArray(graphics.vao);
    glGenBuffers(2, graphics.buffers);
    glBindBuffer(GL_ARRAY_BUFFER, graphics.buffers[0]);
    glBindBuffer(GL_ELEMENT_ARRAY_BUFFER, graphics.buffers[1]);
    for (int i = 0; i < 4; ++i)
        glEnableVertexAttribArray(i);
    glVertexAttribPointer(0, 3, GL_FLOAT, GL_FALSE, VERTEX_SIZE, NULL);
    glVertexAttribPointer(1, 3, GL_FLOAT, GL_FALSE, VERTEX_SIZE, (void*)12);
    glVertexAttribPointer(2, 4, GL_FLOAT, GL_FALSE, VERTEX_SIZE, (void*)24);
    glVertexAttribIPointer(3, 2, GL_INT, VERTEX_SIZE, (void*)40);

    GLuint tex[4];
    glGenTextures(4, tex);
    for (int i = 0; i < 4; ++i) {
        glActiveTexture(GL_TEXTURE0 + i);
        glBindTexture(GL_TEXTURE_2D, tex[i]);
        GLint mode = i == 3 ? GL_LINEAR : GL_NEAREST;
        glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, mode);
        glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, mode);
        glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
        glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
    }
    glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA8, screen.width, screen.height, 0, GL_BGRA,
                 GL_UNSIGNED_BYTE, NULL);
    glActiveTexture(GL_TEXTURE0);
    glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA32F, TABLE_WIDTH, 512, 0, GL_RGBA, GL_FLOAT, NULL);
    glActiveTexture(GL_TEXTURE1);
    glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA8, 1, 1, 0, GL_RGBA, GL_UNSIGNED_BYTE, NULL);
    glDisable(GL_DITHER);
    return targets() && glGetError() == GL_NO_ERROR;
}
