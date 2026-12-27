#!/bin/sh
# Keep the hosted and local build paths on exactly the same pins.
set -eu
: "${GITHUB_PATH:?Requires a GitHub Actions runner}"
exec python3 -B tools/setup_dependencies.py --jobs 2 --system "$@"
