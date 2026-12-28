#!/bin/sh
set -eu

# Ubuntu 24.04. Run as root, or with sudo.
vulkan=yes
portable=no
video=no
ship=no
arm64=no
for flag in "$@"; do
    case "$flag" in
        --cpu-only) vulkan=no ;;
        --portable) portable=yes ;;
        --video) video=yes ;;
        --ship) ship=yes ;;
        --arm64) arm64=yes ;;
        *) printf '%s\n' "Usage: sh tools/install-ubuntu.sh [--cpu-only] [--portable] [--video] [--ship] [--arm64]" >&2; exit 2 ;;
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
if [ "$arm64" = yes ]; then
    set -- "$@" llvm-18 clang-18
    if [ "$(dpkg --print-architecture)" != arm64 ]; then
        set -- "$@" gcc-aarch64-linux-gnu libc6-dev-arm64-cross qemu-user ubuntu-keyring
    fi
fi
if [ "$(dpkg --print-architecture)" != arm64 ]; then
    set -- "$@" libembree-dev libtbb-dev
fi
apt-get update
apt-get install -y --no-install-recommends \
    build-essential cmake ninja-build pkg-config ca-certificates python3 xvfb xauth \
    libcurl4-openssl-dev zlib1g-dev libgl-dev libgl1 "$@" \
    libfreetype-dev libharfbuzz-dev fonts-dejavu-core \
    libx11-dev libxext-dev libxrandr-dev libxcursor-dev libxi-dev libxss-dev \
    libxfixes-dev libxrender-dev libxtst-dev libxkbcommon-dev libwayland-dev \
    wayland-protocols libdecor-0-dev libdrm-dev libgbm-dev libegl-dev \
    libasound2-dev libpulse-dev libpipewire-0.3-dev
