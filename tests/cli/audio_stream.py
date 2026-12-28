"""Check decoder continuity, sparse PCM, bounded eviction and stale handles."""
import ctypes as ct
from pathlib import Path
import resource
import struct
import sys
import tempfile
import wave


lib = ct.CDLL(sys.argv[1])
sample = sys.argv[2].encode()
i32, i64, string, ptr = ct.c_int32, ct.c_int64, ct.c_char_p, ct.c_void_p


def bind(name, result, *args):
    func = getattr(lib, name)
    func.argtypes, func.restype = args, result
    return func


device = bind("tenon_audio_open", i64, i32, i32)(2, 0)
assert device > 0
load = bind("tenon_audio_load", i64, i64, string)
stream = bind("tenon_audio_stream", i64, i64, string, i32)
pcm = bind("tenon_audio_pcm", ct.c_double, i64, i64, i32, i32)
duration = bind("tenon_audio_duration", ct.c_double, i64, i64)
info = bind("tenon_audio_stream_info", i64, i64, i64, i32)
prefetch = bind("tenon_audio_prefetch", i32, i64, i64, i32)
unload = bind("tenon_audio_unload", i32, i64, i64)


def metrics(key):
    return tuple(info(device, key, i) for i in range(5))


def ogg():
    # Compare non-sequential page reads against an independent linear decode.
    frames = 1536000
    ref = (ct.c_float * (2 * frames))()
    reader = bind("stb_vorbis_open_filename", ptr, string, ptr, ptr)(sample, None, None)
    assert reader
    read = bind("stb_vorbis_get_samples_float_interleaved", i32, ptr, i32, ptr, i32)
    assert read(reader, 2, ref, len(ref)) == frames
    bind("stb_vorbis_close", None, ptr)(reader)
    for invalid in (-1, 0, 32, 65, 1025, 2048):
        assert stream(device, sample, invalid) == -1
    key = stream(device, sample, 64)
    assert key > 0 and metrics(key) == (65536, 0, 0, 0, 0)
    assert prefetch(device, key, 0) and prefetch(device, key, 4095)
    assert metrics(key) == (65536, 65536, 2, 0, 0)
    assert not prefetch(device, key, -1) and not prefetch(device, key, frames)
    for i in [4095, 4096, frames-1, 0, 12012, 44098, 0, *range(0, frames, 4096),
              *range(frames - 4097, 0, -6221), 3, 81, frames - 1]:
        for ch in (0, 1):
            value = pcm(device, key, i, ch)
            target = min(1, max(-1, ref[2*i + ch]))
            assert abs(value - target) < 2e-6, (i, ch, value, target, metrics(key))
    cap, used, reads, seeks, errors = metrics(key)
    assert cap == used == 65536 and reads > 375 and 5 < seeks < reads and errors == 0
    print("Vorbis", metrics(key))
    assert unload(device, key) and not unload(device, key)
    assert pcm(device, key, 3, 0) == 0 and duration(device, key) == -1
    new = load(device, sample)
    assert new > key and info(device, new, 0) == 262144 and info(device, key, 0) == -1
    assert unload(device, new)


def header(length, rate=48000, channels=1, bits=16, fmt=1):
    stride = channels * (bits // 8)
    return struct.pack("<4sI8sIHHIIHH4sI", b"RIFF", length+36, b"WAVEfmt ", 16, fmt,
                       channels, rate, stride*rate, stride, bits, b"data", length)


def sparse(path):
    before = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    last = 3600 * 48000 - 1
    with path.open("wb") as f:
        f.write(header(2*(last+1)))
        for i in [0, 4095, 4096, 87321, last]:
            f.seek(44 + 2*i)
            f.write(struct.pack("<h", -16384))
    key = load(device, bytes(path))
    assert key > 0 and duration(device, key) == 3600 and metrics(key) == (262144, 0, 0, 0, 0)
    for i in [0, 4095, 4096, 87321, last, 0]:
        assert pcm(device, key, i, 0) == pcm(device, key, i, 1) == -0.5
    assert pcm(device, key, 7, 1) == pcm(device, key, last + 1, 1) == 0
    assert pcm(device, key, 0, 2) == 0
    after = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    assert after - before < 32768, (before, after)
    print("1h WAV", path.stat().st_size, metrics(key), "peak RSS growth KiB", after - before)
    # I/O failure after open produces silence, with no stale or repeated reads.
    with path.open("r+b") as f:
        f.truncate(44)
    assert not prefetch(device, key, 480000)
    for i in range(128):
        assert pcm(device, key, 480000+i, 0) == 0
    assert metrics(key)[4] == 1 and unload(device, key)


def waveforms(path):
    for width in range(1, 5):
        with wave.open(str(path), "wb") as f:
            f.setparams((2, width, 24000, 0, "NONE", ""))
            zeros = b"\x80" if width == 1 else bytes(width)
            impulse = b"\x40" if width == 1 else bytes(width-1) + b"\xc0"
            f.writeframes(zeros*8191 + impulse + zeros*2)
        a = load(device, bytes(path))
        b = stream(device, bytes(path), 64)
        assert a > 0 and b > 0 and metrics(a)[0] == 0
        for key in (a, b):
            assert [pcm(device, key, i, 1) for i in range(8188, 8194)] == [0,-.25,-.5,-.25,0,0]
            assert pcm(device, key, 8190, 0) == 0
            assert unload(device, key)
    path.write_bytes(header(16, bits=32, fmt=3) + struct.pack("<4f", 2, -2, float("nan"), 0.2))
    key = stream(device, bytes(path), 64)
    assert key > 0 and [pcm(device, key, i, 0) for i in range(3)] == [1,-1,0]
    for data in [b"", b"OggS" * 6, header(8), header(1, bits=64) + bytes(1),
                 header(4, rate=11) + bytes(4), header(4, channels=3) + bytes(4)]:
        path.write_bytes(data)
        assert stream(device, bytes(path), 64) < 0


with tempfile.TemporaryDirectory() as root:
    sparse(Path(root) / "large.wav")
    waveforms(Path(root) / "test.wav")
    ogg()
    bind("tenon_audio_close", None, i64)(device)
