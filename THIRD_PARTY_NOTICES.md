# Third-party notices and source status

| Component | Origin and license information | Status |
| --- | --- | --- |
| WDSP | Warren Pratt NR0V; GPL-2.0-or-later notices in recovered source files | Standard, CW Standard and SIMD source trees retrieved; 12/12 deployed WDSP runtime file hashes match the recovered reference archive; rebuild not yet verified |
| FFTW 3.3.10 | FFTW authors; GPL-2.0-or-later; notices in source tarball | Tarball and reference static archive retrieved |
| Emscripten | https://github.com/emscripten-core/emscripten | Historical versions 4.0.14 and 4.0.9; upstream license and AUTHORS files for both versions are byte-identical and supplied under web/sources/notices/; complete generated-runtime dependency notices still under review |
| Go runtime | The Go Authors; BSD-3-Clause; https://github.com/golang/go/blob/go1.23.2/LICENSE | Both decoder binaries identify Go 1.23.2; exact SDK LICENSE and PATENTS supplied under web/sources/notices/. The embedded JavaScript runtime matches the official SDK apart from surrounding newlines. |
| Zstandard RF decoders | phantom-zstd.wasm and uber-zstd.wasm | Both supplied binaries match the recorded historical SHA-256 values; modules phantomlab and uberlab; symbols strongly support derivation from Go internal/zstd. Exact local source and build recipe not recovered. BSD terms alone do not require publication of Go source; the applicable terms for the complete distributed application remain subject to review. |
| OpenWebRX / OpenWebRX+ | https://github.com/jketterl/openwebrx and https://github.com/luarvique/openwebrx | AGPL upstream; verify any actual code reuse and applicable terms |
| KiwiSDR | John Seamons and contributors | Verify provenance of client implementation |
| PhantomSDR+ / UberSDR | respective receiver projects | Verify client and decoder implementation provenance |
| HFtools | F5PGP and contributors | Supplied HFtools/WEFAX code inventoried; remaining third-party provenance review open |
| ft8ts | e04/ft8ts 0.0.18, GPL-3.0, https://github.com/e04/ft8ts | Original source ZIP recovered from two historical archives with identical deployed JS and license; build reproduction pending |
| FLAC/CBOR, PWA, frequency catalogue | mixed/undetermined | Complete source, provenance and licensing inventory |

Remote receiver software is not automatically part of the console's
distribution simply because the console communicates with it. Assess
actual code reuse, linking and distribution separately.

The full upstream notices included here are identified in [web/sources/notices/NOTICE-SOURCES.txt](web/sources/notices/NOTICE-SOURCES.txt). They do not purport to cover every transitive component.
