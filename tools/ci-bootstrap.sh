#!/bin/sh
# Bootstrap the pinned compiler outside the Tenon source tree on the CI runner.
set -eu
: "${RUNNER_TEMP:?Requires a GitHub Actions runner}"
: "${GITHUB_PATH:?Requires a GitHub Actions runner}"
sudo sh tools/install-ubuntu.sh "$@"
sudo apt-get install -y --no-install-recommends llvm-18-dev libzstd-dev ffmpeg
dir="$RUNNER_TEMP/bid"
git init -q "$dir"
git -C "$dir" fetch --no-tags --depth 1 https://github.com/datatype-tech/bid.git e3975ce475c93dc01b88645ce2457bebaa565bdb
git -C "$dir" checkout -q --detach FETCH_HEAD
cmake -S "$dir" -B "$dir/build" -G Ninja -DCMAKE_BUILD_TYPE=Release -DLLVM_DIR="$(llvm-config-18 --cmakedir)"
cmake --build "$dir/build" --parallel 2 --target bid bid-bind
echo "$dir/build" >> "$GITHUB_PATH"
