#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
command -v emcc >/dev/null || { echo 'Active Emscripten (source emsdk_env.sh)'; exit 1; }
mkdir -p deps
if [ ! -f deps/fftw-3.3.10.tar.gz ]; then curl -fL https://www.fftw.org/fftw-3.3.10.tar.gz -o deps/fftw-3.3.10.tar.gz; fi
if [ ! -d deps/fftw-3.3.10 ]; then tar -xzf deps/fftw-3.3.10.tar.gz -C deps; fi
if [ ! -f deps/fftw-3.3.10/.libs/libfftw3.a ]; then
 (cd deps/fftw-3.3.10; emconfigure ./configure --host=wasm32-unknown-emscripten --disable-fortran --disable-shared --enable-static --disable-threads --disable-openmp CC=emcc CFLAGS='-O3'; emmake make -j2)
fi
emcc -O3 -DNNET_NSLOTS=1 src/{bridge,nnr,nnet,nnio,nnr_model_0}.c deps/fftw-3.3.10/.libs/libfftw3.a -Isrc -lm -sMODULARIZE=1 -sEXPORT_NAME=createWDSP -sALLOW_MEMORY_GROWTH=1 -sENVIRONMENT=web -sEXPORTED_FUNCTIONS='["_nr_init","_nr_buffer","_nr_process","_nr_close"]' -o web/wdsp.js
