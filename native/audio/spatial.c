#include "mixer.h"

void spatial_clear(Spatial* s) {
    if (s->hrtf)
        iplBinauralEffectRelease(&s->hrtf);
    if (s->pan)
        iplPanningEffectRelease(&s->pan);
}

bool spatial_init(Mixer* m, int i) {
    IPLAudioSettings audio = {RATE, BLOCK};
    Spatial* s = m->spatial + i;
    if (m->hrtf) {
        IPLBinauralEffectSettings config = {m->hrtf};
        if (!s->hrtf && iplBinauralEffectCreate(m->context,&audio,&config,&s->hrtf))
            return false;
        iplBinauralEffectReset(s->hrtf);
    } else {
        IPLPanningEffectSettings config = {0};
        config.speakerLayout.type = m->channels == 2 ? IPL_SPEAKERLAYOUTTYPE_STEREO :
            m->channels == 6 ? IPL_SPEAKERLAYOUTTYPE_SURROUND_5_1 : IPL_SPEAKERLAYOUTTYPE_SURROUND_7_1;
        if (!s->pan && iplPanningEffectCreate(m->context,&audio,&config,&s->pan))
            return false;
        iplPanningEffectReset(s->pan);
    }
    return true;
}

int32_t tenon_audio_reset(int64_t id, int32_t slot) {
    Mixer* m = audio_device(id);
    return m && (unsigned)slot < VOICES && spatial_init(m,slot);
}

int32_t tenon_audio_input(int64_t id, int32_t sample, double value) {
    Mixer* m = audio_device(id);
    if (!m || (unsigned)sample >= BLOCK || !isfinite(value))
        return 0;
    m->dry[sample] = (float)value;
    return 1;
}

int32_t tenon_audio_apply(int64_t id, int32_t slot, int32_t tail, double x, double y, double z) {
    Mixer* m = audio_device(id);
    if (!m || (unsigned)slot >= VOICES || !(fabs(x*x+y*y+z*z-1)<0.001))
        return -1;
    IPLVector3 direction = {x,y,z};
    Spatial* s = m->spatial + slot;
    float* channels[CHANNELS], *mono = m->dry;
    SDL_memset(m->signal, 0, sizeof(m->signal));
    for (int c = 0; c < m->channels; ++c)
        channels[c] = m->signal[c];
    IPLAudioBuffer in = {1, BLOCK, &mono}, out = {m->channels, BLOCK, channels};
    if (s->hrtf) {
        IPLBinauralEffectParams p = {direction, IPL_HRTFINTERPOLATION_BILINEAR, 1, m->hrtf, NULL};
        IPLAudioEffectState state = tail ? iplBinauralEffectGetTail(s->hrtf,&out) :
                                          iplBinauralEffectApply(s->hrtf,&p,&in,&out);
        return state == IPL_AUDIOEFFECTSTATE_TAILREMAINING;
    }
    if (!s->pan)
        return -1;
    IPLPanningEffectParams p = {direction};
    iplPanningEffectApply(s->pan,&p,&in,&out);
    return 0;
}

double tenon_audio_output(int64_t id, int32_t sample, int32_t channel) {
    Mixer* m = audio_device(id);
    if (!m || (unsigned)sample >= BLOCK || (unsigned)channel >= (unsigned)m->channels)
        return 0;
    return m->signal[channel][sample];
}
