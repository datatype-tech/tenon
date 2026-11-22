#pragma once

#include <atomic>
#include <cerrno>
#include <climits>
#include <cstdint>
#include <cstdio>
#include <filesystem>
#include <mutex>
#include <string>
#include <utility>

#if defined(_WIN32)
#include <fcntl.h>
#include <io.h>
#include <windows.h>
#else
#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>
#endif

#include <stb_image_write.h>

namespace tenon::render {

inline bool isValidUtf8(const std::string& text)
{
    size_t index = 0;
    while (index < text.size()) {
        const unsigned char first = static_cast<unsigned char>(text[index++]);
        if (first < 0x80) {
            continue;
        }
        uint32_t codepoint = 0;
        size_t continuation = 0;
        if ((first & 0xe0u) == 0xc0u) {
            codepoint = first & 0x1fu;
            continuation = 1;
            if (codepoint < 2) return false;
        } else if ((first & 0xf0u) == 0xe0u) {
            codepoint = first & 0x0fu;
            continuation = 2;
        } else if ((first & 0xf8u) == 0xf0u) {
            codepoint = first & 0x07u;
            continuation = 3;
            if (codepoint > 4) return false;
        } else {
            return false;
        }
        if (text.size() - index < continuation) return false;
        for (size_t count = 0; count < continuation; ++count) {
            const unsigned char next = static_cast<unsigned char>(text[index++]);
            if ((next & 0xc0u) != 0x80u) return false;
            codepoint = (codepoint << 6) | (next & 0x3fu);
        }
        if ((continuation == 2 && codepoint < 0x800u) ||
            (continuation == 3 && codepoint < 0x10000u) ||
            codepoint > 0x10ffffu ||
            (codepoint >= 0xd800u && codepoint <= 0xdfffu)) {
            return false;
        }
    }
    return true;
}

class AtomicPngFile {
public:
    AtomicPngFile() = default;
    AtomicPngFile(const AtomicPngFile&) = delete;
    AtomicPngFile& operator=(const AtomicPngFile&) = delete;

    ~AtomicPngFile()
    {
        if (file_ != nullptr) {
            std::fclose(file_);
        }
        if (owns_temporary_) {
            std::error_code ignored;
            std::filesystem::remove(temporary_, ignored);
        }
    }

    bool open(const char* utf8_path, std::string& error)
    {
        const std::string text(utf8_path);
        if (!isValidUtf8(text)) {
            error = "export path is not valid UTF-8";
            return false;
        }
#if defined(_WIN32)
        if (text.size() > static_cast<size_t>(INT_MAX)) {
            error = "export path is too long";
            return false;
        }
        const int length = MultiByteToWideChar(
            CP_UTF8, MB_ERR_INVALID_CHARS, text.data(),
            static_cast<int>(text.size()), nullptr, 0);
        if (length <= 0) {
            error = "export path is not valid UTF-8";
            return false;
        }
        std::wstring wide(static_cast<size_t>(length), L'\0');
        if (MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, text.data(),
                                static_cast<int>(text.size()), wide.data(),
                                length) != length) {
            error = "export path is not valid UTF-8";
            return false;
        }
        destination_ = std::filesystem::path(wide);
#else
        destination_ = std::filesystem::u8path(text);
#endif
        std::error_code filesystem_error;
        const auto parent = destination_.parent_path();
        if (!parent.empty() &&
            (!std::filesystem::exists(parent, filesystem_error) ||
             filesystem_error || !std::filesystem::is_directory(parent,
                                                                filesystem_error))) {
            error = "export parent directory does not exist";
            return false;
        }
        if (filesystem_error) {
            error = "failed to inspect export parent directory";
            return false;
        }

        static std::atomic<uint64_t> counter{0};
        for (unsigned int attempt = 0; attempt < 64; ++attempt) {
            temporary_ = destination_;
            temporary_ += std::string(".tenon-") +
                          std::to_string(counter.fetch_add(1)) + ".tmp";
            file_ = createExclusive(temporary_);
            if (file_ != nullptr) {
                owns_temporary_ = true;
                return true;
            }
            if (!isCollision()) {
                error = "failed to create temporary PNG file";
                return false;
            }
        }
        error = "could not reserve temporary PNG file";
        return false;
    }

    bool write(const unsigned char* pixels, int width, int height,
               int stride, int compression, std::string& error)
    {
        if (file_ == nullptr) {
            error = "temporary PNG file is not open";
            return false;
        }
        struct Writer {
            FILE* file;
            bool failed = false;
        } writer{file_};
        auto callback = [](void* context, void* data, int size) {
            Writer* state = static_cast<Writer*>(context);
            if (size < 0 ||
                (size > 0 && std::fwrite(data, 1, static_cast<size_t>(size),
                                         state->file) != static_cast<size_t>(size))) {
                state->failed = true;
            }
        };
        int encoded = 0;
        {
            std::lock_guard<std::mutex> lock(pngMutex());
            const int previous = stbi_write_png_compression_level;
            stbi_write_png_compression_level = compression;
            encoded = stbi_write_png_to_func(callback, &writer, width, height,
                                              4, pixels, stride);
            stbi_write_png_compression_level = previous;
        }
        if (encoded == 0 || writer.failed) {
            error = "failed to encode PNG data";
            return false;
        }
        return true;
    }

    bool commit(bool overwrite, std::string& error)
    {
        if (file_ == nullptr || std::fflush(file_) != 0 || !syncFile()) {
            error = "failed to flush PNG data";
            return false;
        }
        const bool close_ok = std::fclose(file_) == 0;
        file_ = nullptr;
        if (!close_ok) {
            error = "failed to close PNG data";
            return false;
        }
#if defined(_WIN32)
        const DWORD flags = MOVEFILE_WRITE_THROUGH |
            (overwrite ? MOVEFILE_REPLACE_EXISTING : 0);
        const bool moved = MoveFileExW(temporary_.c_str(), destination_.c_str(),
                                       flags) != 0;
#else
        bool moved = false;
        if (overwrite) {
            moved = std::rename(temporary_.c_str(), destination_.c_str()) == 0;
        } else {
            moved = link(temporary_.c_str(), destination_.c_str()) == 0;
            if (moved) {
                unlink(temporary_.c_str());
            }
        }
#endif
        if (!moved) {
            error = overwrite ? "failed to replace PNG destination"
                              : "failed to commit PNG without overwrite";
            return false;
        }
        committed_ = true;
        return true;
    }

private:
#if defined(_WIN32)
    FILE* createExclusive(const std::filesystem::path& path)
    {
        HANDLE handle = CreateFileW(path.c_str(), GENERIC_WRITE, 0, nullptr,
                                    CREATE_NEW, FILE_ATTRIBUTE_NORMAL, nullptr);
        if (handle == INVALID_HANDLE_VALUE) {
            last_error_ = GetLastError();
            return nullptr;
        }
        const int descriptor = _open_osfhandle(
            reinterpret_cast<intptr_t>(handle), _O_BINARY | _O_WRONLY);
        if (descriptor < 0) {
            CloseHandle(handle);
            return nullptr;
        }
        FILE* file = _fdopen(descriptor, "wb");
        if (file == nullptr) {
            _close(descriptor);
            DeleteFileW(path.c_str());
        }
        return file;
    }

    bool isCollision() const
    {
        return last_error_ == ERROR_FILE_EXISTS ||
               last_error_ == ERROR_ALREADY_EXISTS;
    }

    bool syncFile()
    {
        return _commit(_fileno(file_)) == 0;
    }

    DWORD last_error_ = ERROR_SUCCESS;
#else
    FILE* createExclusive(const std::filesystem::path& path)
    {
        const int descriptor = ::open(path.c_str(), O_WRONLY | O_CREAT | O_EXCL,
                                      S_IRUSR | S_IWUSR);
        if (descriptor < 0) {
            last_error_ = errno;
            return nullptr;
        }
        FILE* file = fdopen(descriptor, "wb");
        if (file == nullptr) {
            ::close(descriptor);
            ::unlink(path.c_str());
        }
        return file;
    }

    bool isCollision() const { return last_error_ == EEXIST; }
    bool syncFile() { return fsync(fileno(file_)) == 0; }
    int last_error_ = 0;
#endif

    static std::mutex& pngMutex()
    {
        static std::mutex mutex;
        return mutex;
    }

    std::filesystem::path destination_;
    std::filesystem::path temporary_;
    FILE* file_ = nullptr;
    bool committed_ = false;
    bool owns_temporary_ = false;
};

} // namespace tenon::render
