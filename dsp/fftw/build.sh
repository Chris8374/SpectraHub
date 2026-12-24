#!/usr/bin/env bash
set -euo pipefail
S=$(cd "$(dirname "$0")" && pwd)
O=$(mkdir -p "${1:?output directory}"; cd "$1"; pwd)
test ! -e "$O/fftw-3.3.10"
tar -xzf "$S/fftw-3.3.10.tar.gz" -C "$O"
cd "$O/fftw-3.3.10"
emconfigure ./configure --host=wasm32-unknown-emscripten --disable-fortran --disable-shared --enable-static --disable-threads --disable-openmp CC=emcc CFLAGS=-O3
emmake make -j2
