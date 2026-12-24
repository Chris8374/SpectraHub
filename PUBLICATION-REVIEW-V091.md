# SpectraHub PUBLIC V091 — publication preparation review

Date: 2026-12-24.

## Scope

Documentation and source-distribution review only. No functional change,
new build, or new version of SpectraHub. The local mirror is assembled
from the four repository preparation archives and the site source package.
It is not a fresh clone of the private GitHub repository.

## Verified locally

- PUBLIC V091 / web/index.html: SHA-256
  `01675012241e6a968915599a7ea2ae94ac1903186edb0f1b211592cf9c787a59`.
- All 12 supplied deployed WDSP runtime files match the recovered reference.
- Seven browser pages loaded successfully in Chromium: console, licenses,
  HFtools home, NAVTEX, SSTV, FT8 and WEFAX. No page or HTTP errors were
  reported during this smoke test.
- All six supplied WASM files compiled successfully via WebAssembly.compile.
  This does not constitute a DSP execution test or rebuild.
- Nine local license/source links returned HTTP 200.
- External HTTP and WebSocket connections were blocked in the browser test.
  No public receivers were contacted. The supplied production catalogue and
  frequency data were used privately for the local test only.
- Preliminary secret-pattern scan of the composed files did not flag
  suspicious credentials. This is not an exhaustive audit of nested
  archives or the actual Git history.

## Confirmed by the maintainer

The maintainer confirms the two source ZIP downloads on spectrahub.fr
work after correction of the web-server access rules. These downloads were
not independently re-verified in this review.

## Additional decoder and notice review

Both historical decoder SHA-256 values match the values recorded on
11 December 2026. Go 1.23.2 was identified from their embedded build data.
The two original local main.go files have not been recovered. Direct
synthetic tests of both historical binaries passed. The names and symbols
of the Zstandard files point strongly to Go's internal/zstd implementation;
local changes cannot be ruled out. The exact upstream Go and Emscripten
notices are now included. The maintainer has elected to retain the
historical decoders. No candidate decoder is included in this repository
update.

## Remaining work

- Recover exact sources and build recipes for phantom-zstd.wasm and
  uber-zstd.wasm. Their original local Go source has not been recovered.
- Resolve third-party implementation provenance and notices, including
  Emscripten, Go, and possible OpenWebRX/KiwiSDR code reuse.
- Rebuild distributed components and check the corresponding source.
- Review redistribution rights before including the receiver catalogue
  or frequency directory. Neither dataset is included in this package.
- Verify actual GitHub contents and history, and perform installation and
  real reception tests before tagging a fully validated standalone release.

The project maintainer selected GPL-3.0-only for original SpectraHub
software he has the right to license; third-party terms remain applicable.
The preparation review is not a legal clearance or an attestation of
complete corresponding source. Existing public distribution obligations
remain to be addressed promptly.

## Test evidence

The accompanying PUBLICATION-SMOKE-V091.json records the local browser
smoke test. The deployment and HFtools audit reports record earlier
byte-level checks and their limitations.
