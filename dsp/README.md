# SpectraHub — WDSP / FFTW source package (V089/V090)
24 December 2026. **Reference sources recovered from the original build archives.**
The expected deployed file hashes are listed in EXPECTED-DEPLOYED-SHA256.tsv.
They are hashes of the archived binaries and JavaScript, not of a fresh
download from a live website. Verify the currently served files against
these hashes before treating the association as confirmed. No new build
was executed for this package.

## Contents and provenance

- `wdsp-standard/`: WDSP Standard Lab V0.1 sources plus V0.2 bridge and
  the precise FFTW_PATIENT → FFTW_ESTIMATE change implemented by the
  original V0.2 build recipe. Model 0 and the archived browser worker/glue.
  Emscripten 4.0.14 was the historical build toolchain.
- `wdsp-cw-standard/`: WDSP CW Lab V0.1 sources for the Standard model
  (original model 2 mapped to slot 0), bridge, original build recipe and
  archived browser worker/glue. Emscripten 4.0.14 historical. The unused
  premium model 3 is not part of the deployed Standard target.
- `wdsp-nr2-simd/`: V047 source tree and original compiler recipe, with
  the optimized nnet.c, its diff, model 0 and the associated JS workers
  and glue. Emscripten 4.0.9 per the V046/V047 engineering report.
  Both SIMD and scalar builds use the historical FFTW static library.
- `fftw/`: complete original FFTW 3.3.10 source tarball, reference
  static archive and clean configure/build recipe derived from its
  original configuration. The archive SHA-256 matches the V047 recipe.
  FFTW's license and copyright notices are inside the upstream tarball.

WDSP code and model files carry Warren Pratt NR0V's GPL version 2 or later
notices; see the included COPYING files. FFTW is GPL version 2 or later
(see the source tarball). Retain these notices. Emscripten-generated
runtime/glue may contain separately licensed components; see the
Emscripten source and license for the relevant compiler version:
https://github.com/emscripten-core/emscripten/tree/4.0.14 and
https://github.com/emscripten-core/emscripten/tree/4.0.9.
The complete notice/provenance audit for generated runtime is still open.

## Build instructions

Activate the indicated Emscripten version. Use a fresh output directory.
Example from this package's root (Linux):

```sh
bash wdsp-standard/build.sh "$PWD/build/standard"
bash wdsp-cw-standard/build.sh "$PWD/build/cw"
FFTW_LIB="$PWD/fftw/libfftw3.a" bash wdsp-nr2-simd/src/compiler.sh "$PWD/build/simd"
```

To rebuild FFTW itself, run:
```sh
bash fftw/build.sh "$PWD/build/fftw"
```
Then use FFTW_LIB pointing at the rebuilt .libs/libfftw3.a.
The original Standard V0.2 script also copies reference recordings to a
test page; the new build-only script omits those test files and uses the
exact same compiler flags. The historical CW script loops over Standard
and Premium; the new build-only script selects the deployed Standard
target. The original recipes are preserved for provenance. Reproduction
of an identical binary has not been tested here. Browser glue and workers
are included in browser/ as archived, not regenerated.

## Scope

This package covers the retrieved WDSP/FFTW builds, not a declaration
that every dependency of the receiver console has been audited. Live
binary identification, Zstandard decoder sources, remaining runtime
notices, and provenance/licensing of the rest of SpectraHub and HFtools
remain to be checked. No private lab pages, logs, user settings or audio
test recordings are included.
