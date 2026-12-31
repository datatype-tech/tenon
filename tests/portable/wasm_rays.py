"""Cross-check traversal and nearest hits against the same scalar flat mesh in WASI."""
from pathlib import Path
import os
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
RUN = """
import {WASI} from 'node:wasi'
import {readFileSync} from 'node:fs'
const api=new WASI({version:'preview1',args:[],env:{},returnOnExit:true})
const {instance}=await WebAssembly.instantiate(readFileSync(process.argv[1]),{wasi_snapshot_preview1:api.wasiImport})
process.exitCode=api.start(instance)
"""


def compile_rays(folder, vector, benchmark=False):
    """Keep auto-vectorization off to test exactly the explicit four-lane path."""
    compiler = os.environ.get("TENON_WASM_CC", "clang-18")
    linker = os.environ.get("TENON_WASM_LD", "wasm-ld-18")
    root = os.environ.get("TENON_WASI_SYSROOT", "/usr")
    output = folder / ("packet.wasm" if vector else "scalar.wasm")
    options = ["-msimd128", "-fno-vectorize", "-fno-slp-vectorize"] if vector else []
    if benchmark:
        options += ["-DTENON_RAY_MEASURE=1", "-mexec-model=reactor"]
    subprocess.run([compiler, "--target=wasm32-wasi", "--sysroot=" + root, "-O3", "-ffp-contract=off",
                    "-fuse-ld=" + (shutil.which(linker) or linker), "-Iportable/src", "-Inative", *options,
                    "tests/native/rays.c", "portable/src/photo_cast.c", "portable/src/photo_bvh.c",
                    "-lm", "-o", output], check=True, cwd=ROOT)
    return output


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="tenon-rays-") as work:
        folder = Path(work)
        for simd in (False, True):
            output = compile_rays(folder, simd)
            subprocess.run([sys.argv[1], "--no-warnings", "--input-type=module", "-e", RUN, output], check=True)
        print("8192 rays before and after refit per scalar and SIMD player", flush=True)
        if "--bench" in sys.argv[2:]:
            paths = [compile_rays(folder, flag, True) for flag in (False, True)]
            subprocess.run([sys.argv[1], "--no-warnings", Path(__file__).with_name("ray_bench.mjs"), *paths],
                           check=True)
