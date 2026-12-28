#include "check.h"
#include <objbase.h>
#include "release.h"

static wchar_t game[8192];
#define COMMON L" --headless --ticks 24 --stride 6 --filter off --view beauty --anisotropy 4" CHECK_TRACING
#define REPLAY COMMON L" --replay game.tnr"

static int play(const wchar_t* args, const wchar_t* filename) {
    wchar_t cmd[9216];
    if (swprintf(cmd, 9216, L"\"%ls\"%ls", game, args) < 0)
        return -1;
    SECURITY_ATTRIBUTES security = {sizeof(security), NULL, TRUE};
    HANDLE file = CreateFileW(filename, GENERIC_WRITE, FILE_SHARE_READ, &security,
                              CREATE_NEW, FILE_ATTRIBUTE_NORMAL, NULL);
    if (file == INVALID_HANDLE_VALUE)
        return -1;
    HANDLE input = CreateFileW(L"NUL", GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, &security,
                               OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, NULL);
    STARTUPINFOW start = {.cb = sizeof(start), .dwFlags = STARTF_USESTDHANDLES,
                          .hStdOutput = file, .hStdError = file, .hStdInput = input};
    PROCESS_INFORMATION process = {0};
    BOOL ok = input != INVALID_HANDLE_VALUE &&
              CreateProcessW(game, cmd, NULL, NULL, TRUE, CREATE_NO_WINDOW, NULL, NULL,
                             &start, &process);
    CloseHandle(file);
    if (input != INVALID_HANDLE_VALUE)
        CloseHandle(input);
    if (!ok)
        return -1;
    DWORD code = 1;
    if (WaitForSingleObject(process.hProcess, 240000) == WAIT_OBJECT_0)
        GetExitCodeProcess(process.hProcess, &code);
    else {
        TerminateProcess(process.hProcess, 1);
        WaitForSingleObject(process.hProcess, 2000);
    }
    CloseHandle(process.hThread);
    CloseHandle(process.hProcess);
    return (int)code;
}

static void verify(Evidence* e) {
    puts("Testing " CHECK_RESOLUTION " (" CHECK_PROFILE ")");
    puts("[1/3] Recording 24 ticks on the CPU ray tracer...");
    e->detail = "CPU recording failed. See record.log";
    if (play(COMMON L" --demo --renderer software --capture cpu.png --record game.tnr"
                    L" --audio-out mix.wav --layout stereo --trace cpu.json", L"record.log"))
        return;
    e->detail = "Invalid CPU trace, capture, input recording or stereo WAV";
    if (count_frames(L"cpu.json", false) != 4 || !screenshot(L"cpu.png", e->image) ||
        !digest(L"game.tnr", e->tape) || !sound(&e->audio))
        return;
    puts("[2/3] Replaying and comparing captured pixels...");
    char shot[65];
    e->detail = "CPU playback failed or returned different pixels. See replay.log";
    if (play(REPLAY L" --renderer software --capture repeat.png --trace replay.json", L"replay.log") ||
        count_frames(L"replay.json", false) != 4 || !screenshot(L"repeat.png", shot) || strcmp(e->image, shot))
        return;
    e->cpu = true;
    e->detail = "Demo and playback matched at " CHECK_RESOLUTION;
    puts("[3/3] Testing Vulkan compute rays with the same recording...");
    int code = play(REPLAY L" --renderer gpu --capture gpu.png --trace trace.json", L"gpu.log");
    inspect(e);
    e->blocked |= code == 77;
    e->computed = !code && e->frames == 4 && screenshot(L"gpu.png", e->gpu);
    if (e->computed)
        e->blocked = e->wine || (e->type != 1 && e->type != 2);
}

static int run(void) {
    DWORD len = GetModuleFileNameW(NULL, game, 8192);
    if (!len || len >= 8150)
        return 1;
    wchar_t* tail = wcsrchr(game, L'\\');
    if (!tail)
        return 1;
    *tail = 0;
    if (!SetCurrentDirectoryW(game))
        return 1;
    wcscpy(tail, L"\\windows\\game.exe");
    char hash[65];
    if (!digest(game, hash) || strcmp(hash, TENON_CLIENT)) {
        puts("The packaged game.exe is missing or does not match this test kit.");
        return 1;
    }
    SYSTEMTIME now;
    GetSystemTime(&now);
    wchar_t folder[96];
    swprintf(folder, 96, L"Test-%04u%02u%02u-%02u%02u%02u-%03u-%lu", now.wYear, now.wMonth,
             now.wDay, now.wHour, now.wMinute, now.wSecond, now.wMilliseconds, GetCurrentProcessId());
    if (!CreateDirectoryW(folder, NULL) || !SetCurrentDirectoryW(folder)) {
        puts("Extract the entire kit to a writable directory before running.");
        return 1;
    }
    Evidence e = {.type = -1};
    e.wine = GetProcAddress(GetModuleHandleW(L"ntdll.dll"), "wine_get_version") != NULL;
    verify(&e);
    if (!write_results(&e, hash, &now))
        return 1;
    printf("Saved %ls\\Report.html and record.json\n", folder);
    puts(e.detail);
    puts(e.computed && !e.blocked ? "Hardware compute verified." :
         e.blocked ? "Hardware compute pending." : "Hardware compute failed or not tested.");
    return !e.cpu || (!e.computed && !e.blocked) ? 1 : e.blocked ? 77 : 0;
}

int wmain(int argc, wchar_t** argv) {
    if (argc > 2 || (argc == 2 && wcscmp(argv[1], L"--batch")))
        return 2;
    if (FAILED(CoInitializeEx(NULL, COINIT_APARTMENTTHREADED)))
        return 1;
    int code = run();
    CoUninitialize();
    if (argc == 1) {
        puts("Press Enter to close.");
        (void)getchar();
    }
    return code;
}
