#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
base="$(cd ../WDSP-Standard-Lab-V0.1 && pwd)"
command -v emcc >/dev/null
lib="$base/deps/fftw-3.3.10/.libs/libfftw3.a"
test -f "$lib"
mkdir -p src
cp "$base/src/nnr.c" src/nnr.c
sed -i 's/FFTW_PATIENT/FFTW_ESTIMATE/g' src/nnr.c
cp "$base/web/"reference-{in,out}.f64 web/
cp "$base/COPYING" .
emcc -O3 -DNNET_NSLOTS=1 src/bridge.c src/nnr.c "$base/src/nnet.c" "$base/src/nnio.c" "$base/src/nnr_model_0.c" "$lib" -I"$base/src" -lm -sMODULARIZE=1 -sEXPORT_NAME=createWDSP -sALLOW_MEMORY_GROWTH=1 -sENVIRONMENT=worker -sEXPORTED_RUNTIME_METHODS='["HEAPF64"]' -sEXPORTED_FUNCTIONS='["_nr_init","_nr_buffer","_nr_process","_nr_close"]' -o web/wdsp.js
ls -lh web/
