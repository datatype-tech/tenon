#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <mmsystem.h>
#include "sound.h"

enum { BUFFERS = 64 };
static HWAVEOUT device;
static WAVEHDR headers[BUFFERS];
static int16_t output[BUFFERS][BLOCK * 2];

void port_sound_end(void) {
    if (!device)
        return;
    waveOutReset(device);
    for (int i = 0; i < BUFFERS; i++)
        if (headers[i].dwFlags & WHDR_PREPARED)
            waveOutUnprepareHeader(device, headers + i, sizeof(WAVEHDR));
    waveOutClose(device);
    device = NULL;
}
bool port_sound_start(void) {
    WAVEFORMATEX format = {WAVE_FORMAT_PCM, 2, RATE, RATE * 4, 4, 16, 0};
    if (waveOutOpen(&device, WAVE_MAPPER, &format, 0, 0, CALLBACK_NULL) != MMSYSERR_NOERROR)
        return false;
    for (int i = 0; i < BUFFERS; i++) {
        headers[i] = (WAVEHDR){.lpData = (char*)output[i], .dwBufferLength = sizeof output[i]};
        if (waveOutPrepareHeader(device, headers + i, sizeof(WAVEHDR)) != MMSYSERR_NOERROR) {
            port_sound_end();
            return false;
        }
    }
    return true;
}
int port_sound_queued(void) {
    int frames = 0;
    for (int i = 0; i < BUFFERS; i++)
        if (headers[i].dwFlags & WHDR_INQUEUE)
            frames += headers[i].dwBufferLength / 4;
    return frames;
}
bool port_sound_push(const float* stereo, int frames) {
    for (int i = 0; i < BUFFERS; i++) {
        WAVEHDR* h = headers + i;
        if (h->dwFlags & WHDR_INQUEUE)
            continue;
        for (int j = 0; j < frames * 2; ++j)
            output[i][j] = (int16_t)lrintf(stereo[j] * 32767.0f);
        h->dwBufferLength = frames * 4;
        return waveOutWrite(device, h, sizeof *h) == MMSYSERR_NOERROR;
    }
    return false;
}
