# Third-party notices and source status

| Component | Origin and license information | Status |
| --- | --- | --- |
| WDSP | Warren Pratt NR0V; GPL-2.0-or-later notices in recovered source files | Standard, CW Standard and SIMD source trees retrieved; 12/12 deployed WDSP runtime file hashes match the recovered reference archive; rebuild not yet verified |
| FFTW 3.3.10 | FFTW authors; GPL-2.0-or-later; notices in source tarball | Tarball and reference static archive retrieved |
| Emscripten | https://github.com/emscripten-core/emscripten | Historical versions 4.0.14 and 4.0.9; verify generated runtime notices |
| Go runtime | The Go Authors; BSD-3-Clause; https://github.com/golang/go/blob/go1.23.2/LICENSE | Both decoder binaries identify Go 1.23.2; exact local sources and full notices pending |
| Zstandard RF decoders | phantom-zstd.wasm and uber-zstd.wasm | Both supplied binaries hashed; modules phantomlab and uberlab; exact local source and build recipe not recovered |
| OpenWebRX / OpenWebRX+ | https://github.com/jketterl/openwebrx and https://github.com/luarvique/openwebrx | AGPL upstream; verify any actual code reuse and applicable terms |
| KiwiSDR | John Seamons and contributors | Verify provenance of client implementation |
| PhantomSDR+ / UberSDR | respective receiver projects | Verify client and decoder implementation provenance |
| HFtools | F5PGP and contributors | Supplied HFtools/WEFAX code inventoried; remaining third-party provenance review open |
| ft8ts | e04/ft8ts 0.0.18, GPL-3.0, https://github.com/e04/ft8ts | Original source ZIP recovered from two historical archives with identical deployed JS and license; build reproduction pending |
| FLAC/CBOR, PWA, frequency catalogue | mixed/undetermined | Complete source, provenance and licensing inventory |

Remote receiver software is not automatically part of the console's
distribution simply because the console communicates with it. Assess
actual code reuse, linking and distribution separately.
