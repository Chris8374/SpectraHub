#!/usr/bin/env bash
set -euo pipefail
S=$(cd "$(dirname "$0")" && pwd)
O=$(mkdir -p "${1:?output directory}"; cd "$1"; pwd)
LIB="${FFTW_LIB:-$S/../fftw/libfftw3.a}"
test -f "$LIB"
command -v emcc >/dev/null
emcc -O3 -DNNET_NSLOTS=1 "$S"/src/{bridge,nnr,nnet,nnio}.c "$S/src/model_standard.c" "$LIB" -I"$S/src" -lm -sMODULARIZE=1 -sEXPORT_NAME=createWDSP -sALLOW_MEMORY_GROWTH=1 -sENVIRONMENT=worker -sEXPORTED_RUNTIME_METHODS='["HEAPF64"]' -sEXPORTED_FUNCTIONS='["_nr_init","_nr_buffer","_nr_process","_nr_close"]' -o "$O/wdsp-cw-standard.js"
