#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
base="$(cd ../WDSP-Standard-Lab-V0.1 && pwd)"
lib="$base/deps/fftw-3.3.10/.libs/libfftw3.a"
command -v emcc >/dev/null
test -f "$lib"
for model in standard premium; do
  emcc -O3 -DNNET_NSLOTS=1 src/bridge.c src/nnr.c src/nnet.c src/nnio.c "src/model_${model}.c" "$lib" -Isrc -lm -sMODULARIZE=1 -sEXPORT_NAME=createWDSP -sALLOW_MEMORY_GROWTH=1 -sENVIRONMENT=worker -sEXPORTED_RUNTIME_METHODS='["HEAPF64"]' -sEXPORTED_FUNCTIONS='["_nr_init","_nr_buffer","_nr_process","_nr_close"]' -o "web/wdsp-cw-${model}.js"
done
ls -lh web/
