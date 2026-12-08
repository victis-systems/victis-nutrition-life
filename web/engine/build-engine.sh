#!/usr/bin/env bash
# Builds the browser speech engine: whisper.cpp (MIT, ggml) + victis-whisper.c -> whisper-engine.mjs + whisper-engine.wasm.
# One thread, WebAssembly SIMD, no file system, no pthreads (the sites aren't cross-origin isolated). No ONNX Runtime,
# no Google code: ggml's CPU backend only (no WebGPU/Dawn, no KleidiAI, no BLAS), nothing fetched by CMake.
#
#   build-engine.sh <whisper.cpp source dir> <output dir>
#
# Needs Emscripten 7.0.4 (emsdk, MIT): EMSDK=<emsdk folder>, or emcc on PATH. Only this PC's build uses it; the apps ship
# the two files it writes (pinned by SHA-256 in engine.lock.json next to this script). Copyright Victis Systems, MIT.
set -euo pipefail
SRC="$(cd "$1" && pwd)"
OUT="$(mkdir -p "$2" && cd "$2" && pwd)"
HERE="$(cd "$(dirname "$0")" && pwd)"
EM_VERSION="7.0.4"

if ! command -v emcc >/dev/null 2>&1; then
  : "${EMSDK:?emcc is not on PATH, so set EMSDK to the emsdk folder}"
  export PATH="$EMSDK/upstream/emscripten:$PATH" EM_CONFIG="$EMSDK/.emscripten"
  for p in "$EMSDK"/python/*/python.exe "$EMSDK"/python/*/bin/python3; do
    [ -x "$p" ] && { export EMSDK_PYTHON="$p"; break; }
  done
fi
got="$(emcc --version | head -1)"
case "$got" in *" $EM_VERSION "*) ;; *) echo "build-engine: need Emscripten $EM_VERSION, have: $got" >&2; exit 1 ;; esac

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

G="$SRC/ggml/src"
C="$G/ggml-cpu"
SOURCES=(
  "$SRC/src/whisper.cpp" "$SRC/src/aneforge/whisper-aneforge.cpp"
  "$G/ggml.c" "$G/ggml.cpp" "$G/ggml-alloc.c" "$G/ggml-backend.cpp" "$G/ggml-backend-meta.cpp" "$G/ggml-backend-reg.cpp" "$G/ggml-opt.cpp"
  "$G/ggml-quants.c" "$G/ggml-threading.cpp" "$G/gguf.cpp"
  "$C/ggml-cpu.c" "$C/ggml-cpu.cpp" "$C/repack.cpp" "$C/hbm.cpp" "$C/quants.c" "$C/traits.cpp"
  "$C/binary-ops.cpp" "$C/unary-ops.cpp" "$C/vec.cpp" "$C/ops.cpp" "$C/arch/wasm/quants.c"
  "$C/amx/amx.cpp" "$C/amx/mmq.cpp" "$C/tiled/tiled.cpp" "$C/tiled/tiled-kernel.cpp"
  "$HERE/victis-whisper.c"
)
for f in "${SOURCES[@]}"; do [ -f "$f" ] || { echo "build-engine: missing $f" >&2; exit 1; }; done

v() { sed -n "s/^set($1 \([0-9]*\)).*/\1/p" "$2"; }
VER="$(v WHISPER_VERSION_MAJOR "$SRC/CMakeLists.txt").$(v WHISPER_VERSION_MINOR "$SRC/CMakeLists.txt").$(v WHISPER_VERSION_PATCH "$SRC/CMakeLists.txt")"
GVER="$(v GGML_VERSION_MAJOR "$SRC/ggml/CMakeLists.txt").$(v GGML_VERSION_MINOR "$SRC/ggml/CMakeLists.txt").$(v GGML_VERSION_PATCH "$SRC/ggml/CMakeLists.txt")"
case "$VER.$GVER" in .*|*..*) echo "build-engine: can't read the versions ($VER, $GVER)" >&2; exit 1 ;; esac
printf '#pragma once\n#define GGML_VERSION "%s"\n#define GGML_COMMIT  "%s"\n' "$GVER" "v$VER" > "$WORK/ggml-version.h"
DEFS=(-DNDEBUG -DGGML_USE_CPU -DGGML_SCHED_MAX_COPIES=4
      "-DWHISPER_VERSION=\"$VER\"" -D_XOPEN_SOURCE=600 -D_GNU_SOURCE)
INCS=(-I"$WORK" -I"$SRC/include" -I"$SRC/ggml/include" -I"$G" -I"$C")
FLAGS=(-O3 -msimd128 -ffunction-sections -fdata-sections -ffile-prefix-map="$SRC"=whisper.cpp -ffile-prefix-map="$HERE"=engine)

objs=()
i=0
for f in "${SOURCES[@]}"; do
  o="$WORK/$i.o"; i=$((i + 1))
  case "$f" in
    *.c)   emcc "${FLAGS[@]}" -std=c11 "${DEFS[@]}" "${INCS[@]}" -c "$f" -o "$o" ;;
    *.cpp) em++ "${FLAGS[@]}" -std=c++17 "${DEFS[@]}" "${INCS[@]}" -c "$f" -o "$o" ;;
  esac
  objs+=("$o")
done

# It runs in a worker but is built for "web": the worker hands it the .wasm bytes (wasmBinary), so the loader never
# fetches anything itself, and "web" leaves out the file reader Emscripten adds for workers (no network code at all).
em++ -O3 -msimd128 "${objs[@]}" -o "$OUT/whisper-engine.mjs" \
  -sMODULARIZE=1 -sEXPORT_ES6=1 -sENVIRONMENT=web -sFILESYSTEM=0 \
  -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=64MB -sMAXIMUM_MEMORY=2GB -sSTACK_SIZE=5MB \
  -sEXPORTED_FUNCTIONS=_malloc,_free,_vw_init,_vw_transcribe,_vw_free \
  -sEXPORTED_RUNTIME_METHODS=HEAPU8,HEAPF32 \
  -sINCOMING_MODULE_JS_API=wasmBinary,print,printErr \
  -sDYNAMIC_EXECUTION=0 -sTEXTDECODER=2 -sASSERTIONS=0 \
  --no-entry

# The licences of everything compiled in, shipped next to the engine.
E="$(dirname "$(command -v emcc)")"
{
  echo "whisper-engine.wasm and whisper-engine.mjs are built from these, all under permissive licences (no GPL, no Google code):"
  echo "whisper.cpp and ggml (MIT), Emscripten's runtime (MIT), musl libc (MIT), LLVM libc++/libc++abi/compiler-rt (Apache-2.0 with LLVM Exceptions), dlmalloc (public domain)."
  echo; echo "==== whisper.cpp / ggml ===="; cat "$SRC/LICENSE"
  echo; echo "==== Emscripten ===="; sed -n '/^Copyright (c) 2010-2014 Emscripten authors/,/^THE SOFTWARE\.$/p' "$E/LICENSE" | head -n 21
  echo; echo "==== musl libc ===="; sed -n '1,/^Authors\/contributors include:/p' "$E/system/lib/libc/musl/COPYRIGHT" | head -n 30
  echo; echo "==== LLVM libc++, libc++abi, compiler-rt ===="; cat "$E/system/lib/libcxx/LICENSE.TXT"
} > "$OUT/whisper-engine.LICENSES.txt"
echo "build-engine: $(cd "$OUT" && sha256sum whisper-engine.mjs whisper-engine.wasm)"
