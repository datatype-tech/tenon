#include "check.h"
#include <bcrypt.h>
#include <wincodec.h>

char* text(const wchar_t* path, int limit) {
    FILE* f = _wfopen(path, L"rb");
    if (!f)
        return NULL;
    long n = fseek(f, 0, SEEK_END) ? -1 : ftell(f);
    char* data = n > 0 && n <= limit ? malloc((size_t)n + 1) : NULL;
    if (data && (fseek(f, 0, SEEK_SET) || fread(data, 1, n, f) != (size_t)n)) {
        free(data);
        data = NULL;
    }
    fclose(f);
    if (data)
        data[n] = 0;
    return data;
}

bool digest(const wchar_t* path, char hex[65]) {
    FILE* f = _wfopen(path, L"rb");
    if (!f)
        return false;
    BCRYPT_ALG_HANDLE alg = NULL;
    BCRYPT_HASH_HANDLE hash = NULL;
    unsigned char block[32768], value[32];
    bool ok = BCryptOpenAlgorithmProvider(&alg, BCRYPT_SHA256_ALGORITHM, NULL, 0) == 0 &&
              BCryptCreateHash(alg, &hash, NULL, 0, NULL, 0, 0) == 0;
    size_t n;
    bool seen = false;
    while (ok && (n = fread(block, 1, sizeof(block), f)) != 0) {
        seen = true;
        ok = BCryptHashData(hash, block, (ULONG)n, 0) == 0;
    }
    ok = ok && seen && !ferror(f) && BCryptFinishHash(hash, value, sizeof(value), 0) == 0;
    if (ok)
        for (int i = 0; i < 32; ++i)
            snprintf(hex + i * 2, 3, "%02x", value[i]);
    if (hash)
        BCryptDestroyHash(hash);
    if (alg)
        BCryptCloseAlgorithmProvider(alg, 0);
    fclose(f);
    return ok;
}

/** Ask Windows to decode the complete PNG, not just its header. */
bool screenshot(const wchar_t* name, char hex[65]) {
    IWICImagingFactory* factory = NULL;
    IWICBitmapDecoder* decoder = NULL;
    IWICBitmapFrameDecode* frame = NULL;
    IWICFormatConverter* convert = NULL;
    UINT w = 0, h = 0;
    static BYTE pixels[CHECK_WIDTH * CHECK_HEIGHT * 4];
    bool ok = SUCCEEDED(CoCreateInstance(&CLSID_WICImagingFactory, NULL, CLSCTX_INPROC_SERVER,
                                         &IID_IWICImagingFactory, (void**)&factory)) &&
              SUCCEEDED(IWICImagingFactory_CreateDecoderFromFilename(
                  factory, name, &GUID_VendorMicrosoft, GENERIC_READ, WICDecodeMetadataCacheOnLoad,
                  &decoder)) &&
              SUCCEEDED(IWICBitmapDecoder_GetFrame(decoder, 0, &frame)) &&
              SUCCEEDED(IWICBitmapFrameDecode_GetSize(frame, &w, &h)) && w == CHECK_WIDTH &&
              h == CHECK_HEIGHT &&
              SUCCEEDED(IWICImagingFactory_CreateFormatConverter(factory, &convert)) &&
              SUCCEEDED(IWICFormatConverter_Initialize(
                  convert, (IWICBitmapSource*)frame, &GUID_WICPixelFormat32bppRGBA,
                  WICBitmapDitherTypeNone, NULL, 0, WICBitmapPaletteTypeCustom)) &&
              SUCCEEDED(IWICFormatConverter_CopyPixels(convert, NULL, CHECK_WIDTH * 4,
                                                       sizeof(pixels), pixels));
    if (convert)
        IWICFormatConverter_Release(convert);
    if (frame)
        IWICBitmapFrameDecode_Release(frame);
    if (decoder)
        IWICBitmapDecoder_Release(decoder);
    if (factory)
        IWICImagingFactory_Release(factory);
    return ok && digest(name, hex);
}

bool sound(int* frames) {
    if (GetFileAttributesW(L"mix.wav") == INVALID_FILE_ATTRIBUTES)
        return GetLastError() == ERROR_FILE_NOT_FOUND;
    FILE* f = _wfopen(L"mix.wav", L"rb");
    if (!f)
        return false;
    unsigned char header[44];
    bool ok = fread(header, 1, sizeof(header), f) == sizeof(header) && !memcmp(header, "RIFF", 4) &&
              !memcmp(header + 8, "WAVEfmt ", 8) &&
              !memcmp(header + 20, "\x01\0\x02\0\x80\xbb\0\0", 8) &&
              !memcmp(header + 32, "\x04\0\x10\0data\0\x2c\x01\0", 12) && !fseek(f, 0, SEEK_END) &&
              ftell(f) == 44 + 19200 * 4;
    fclose(f);
    if (ok)
        *frames = 19200;
    return ok;
}

void inspect(Evidence* e) {
    char* log = text(L"gpu.log", 1024 * 1024);
    if (log && strstr(log, "Vulkan 1.1 compute unavailable"))
        e->blocked = true;
    const char* info = log ? strstr(log, "Tenon | Vulkan adapter | type=") : NULL;
    const char* name = log ? strstr(log, "Tenon | Vulkan compute RT | ") : NULL;
    if (info && name && sscanf(info, "Tenon | Vulkan adapter | type=%d", &e->type) == 1) {
        size_t n = strcspn(name, "\r\n");
        snprintf(e->adapter, sizeof(e->adapter), "%.*s / %.*s", (int)n, name,
                 (int)strcspn(info, "\r\n"), info);
    }
    e->frames = count_frames(L"trace.json", true);
    free(log);
}

int count_frames(const wchar_t* path, bool gpu) {
    char* data = text(path, 1024 * 1024);
    int frames = 0;
    for (char* line = data ? strtok(data, "\n") : NULL; line; line = strtok(NULL, "\n")) {
        if (!strstr(line, "\"ph\":\"X\",\"cat\":\"tenon\",\"name\":\"trace\""))
            continue;
        char expected[128];
        snprintf(expected, sizeof(expected),
                 "\"args\":{\"frame\":%d,\"stepBudget\":6,"
                 "\"backend\":\"%s\",\"width\":%d,\"height\":%d,",
                 frames, gpu ? "compute" : "cpu", CHECK_WIDTH, CHECK_HEIGHT);
        if (!strstr(line, expected) || !strstr(line, "\"view\":\"beauty\"," CHECK_RAYS) ||
            !strstr(line, CHECK_EFFECTS)) {
            frames = -1;
            break;
        }
        ++frames;
    }
    free(data);
    return frames;
}
