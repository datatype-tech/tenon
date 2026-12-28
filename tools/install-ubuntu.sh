#!/bin/sh
set -eu

# Ubuntu 24.04, x86-64. Run as root, or with sudo.
vulkan=yes
portable=no
video=no
ship=no
for flag in "$@"; do
    case "$flag" in
        --cpu-only) vulkan=no ;;
        --portable) portable=yes ;;
        --video) video=yes ;;
        --ship) ship=yes ;;
        *) printf '%s\n' "Usage: sh tools/install-ubuntu.sh [--cpu-only] [--portable] [--video] [--ship]" >&2; exit 2 ;;
    esac
done
set --
if [ "$video" = yes ]; then set -- ffmpeg; fi
if [ "$ship" = yes ]; then set -- "$@" wixl msitools dpkg-dev osslsigncode gpg openssl; fi
if [ "$vulkan" = yes ]; then
    set -- "$@" libvulkan-dev mesa-vulkan-drivers glslang-tools spirv-tools vulkan-validationlayers
fi
if [ "$portable" = yes ]; then
    set -- "$@" gcc-mingw-w64-x86-64-posix clang-18 llvm-18 lld-18 wasi-libc \
        libclang-rt-18-dev-wasm32 binaryen python3-pil
fi
apt-get update
apt-get install -y --no-install-recommends \
    build-essential cmake ninja-build pkg-config ca-certificates python3 xvfb xauth \
    libembree-dev libtbb-dev libcurl4-openssl-dev zlib1g-dev libgl-dev libgl1 "$@" \
    libfreetype-dev libharfbuzz-dev fonts-dejavu-core \
    libx11-dev libxext-dev libxrandr-dev libxcursor-dev libxi-dev libxss-dev \
    libxfixes-dev libxrender-dev libxtst-dev libxkbcommon-dev libwayland-dev \
    wayland-protocols libdecor-0-dev libdrm-dev libgbm-dev libegl-dev \
    libasound2-dev libpulse-dev libpipewire-0.3-dev
