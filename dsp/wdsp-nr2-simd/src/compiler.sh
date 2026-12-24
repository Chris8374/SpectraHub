#!/usr/bin/env bash
# Recompile les deux modules. Utilisation : FFTW_LIB=/chemin/libfftw3.a ./compiler.sh SORTIE
# FFTW_LIB : l'archive d'origine, SHA-256 70fd6e0a314956cf3f86b54cdfe6a83dff3f19a05a466fe8e4265481462b90a0
set -euo pipefail
S=$(cd "$(dirname "$0")" && pwd); O=${1:?dossier de sortie}; : "${FFTW_LIB:?}"; mkdir -p "$O"
for V in scalaire simd; do
  F=; [ $V = simd ] && F=-msimd128
  emcc -O3 $F -DNNET_NSLOTS=1 "$S"/{bridge,nnr,nnet,nnio,nnr_model_0}.c "$FFTW_LIB" -I"$S" -lm -sMODULARIZE=1 -sEXPORT_NAME=createWDSP -sALLOW_MEMORY_GROWTH=1 -sENVIRONMENT=worker -sEXPORTED_RUNTIME_METHODS='["HEAPF64"]' -sEXPORTED_FUNCTIONS='["_nr_init","_nr_buffer","_nr_process","_nr_close"]' -o "$O/wdsp.js"
  mv "$O/wdsp.wasm" "$O/wdsp-$V.wasm"
done
sha256sum "$O"/wdsp*
