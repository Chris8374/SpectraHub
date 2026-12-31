# SpectraHub

> Source snapshot of PUBLIC V150, for technical review and contributions.
> This is not a complete standalone distribution or an attestation of complete corresponding source. Known gaps are documented below.

SpectraHub is a web-based multi-protocol SDR reception console developed by
Christophe Suarez (F5PGP). Its aim is an intuitive listening experience,
with a selection of receivers and audio processing performed locally in
the browser. It connects directly to remote SDR receivers rather than
routing audio through a central proxy.

Project: https://spectrahub.fr/

## Listening with V150

SpectraHub supports OpenWebRX+, UberSDR, PhantomSDR+ and KiwiSDR. Start audio in SDR mode and choose USB or LSB. Enable AFC and allow a few seconds for station detection. On a phone, use the arrows around AFC to move between signals. Tap AFC again to restore the zoom buttons.

[Quick Guide](web/SpectraHub-Quick-Guide.pdf) · [Release notes](RELEASE-NOTES.md)

For keyboard shortcuts and detailed instructions, open Help in the desktop console. The monthly feature uses a separately maintained page at `web/sdr-of-the-month.html`.

## Development approach

SpectraHub is an independent amateur radio project developed by Christophe Suarez (F5PGP), with extensive assistance from ChatGPT and occasional technical contributions from Claude.

AI tools have been used for software development, debugging, technical research, testing and documentation. The project's direction, design decisions, real-world reception tests and final validation remain under my responsibility.

I believe transparency about the development process is important. Constructive criticism, technical reviews and contributions are therefore particularly welcome.

## Repository layout

- `web/` — public console V150, browser help, quick guide
  and source download page, including the recovered WDSP runtime binaries,
  RF decoder binaries, HFtools modules and PWA assets. The source copy and
  ZIP under web/sources/ are deployable release artifacts.
- `dsp/` — recovered WDSP Standard, CW Standard, NR2 SIMD and FFTW
  source trees, model files, modifications, and build recipes.
- `THIRD_PARTY_NOTICES.md` — tracked component attribution and open items.
- `PUBLICATION-CHECKLIST.md` — remaining source and validation work.

This repository snapshot is not yet a standalone installation. The
receiver catalogue and frequency data are deliberately withheld pending
a provenance and redistribution review. The exact local Zstandard decoder
sources, remaining third-party provenance, reproducible builds and complete
installation/reception validation also remain open. See the deployment
and HFtools audit reports and the publication checklist. The historical Zstandard binaries are retained unchanged; their Go 1.23.2 runtime and probable standard-library origin have been identified, but the original local adapter sources have not been recovered. No replacement binaries have been integrated.

## Local inspection

From the repository root, start a local static server:

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory web
```

Open http://127.0.0.1:8000/ in a browser. Use locally supplied compatible
catalogue and frequency files for reception tests; the production data
are not included. Do not redistribute those files without reviewing their
rights. This command is for local inspection, not a public deployment.

The historical V091 browser smoke test with privately supplied data loaded seven pages
and compiled all six WASM modules successfully without contacting public
receivers. This is not a real reception test or a reproducible build.
See [PUBLICATION-REVIEW-V091.md](PUBLICATION-REVIEW-V091.md).

## Build the DSP

See [dsp/README.md](dsp/README.md). Historical compiler versions and
the reference archive hashes are recorded there.

## Releases and contributions

Issue reports and contributions should identify the release number,
receiver protocol, browser, operating system, and steps to reproduce.
Do not post personal receiver credentials or private diagnostic logs.
See [CONTRIBUTING.md](CONTRIBUTING.md).

## Licensing

The original SpectraHub software to the extent that Christophe Suarez (F5PGP)
holds the rights to license it is made available under the GNU General Public
License, version 3 only (GPL-3.0-only). See [LICENSE](LICENSE).

This license selection does not relicense third-party software. WDSP, FFTW,
ft8ts, Go and other components retain their applicable notices and licenses.
See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and [COPYRIGHT.md](COPYRIGHT.md).

The receiver catalogue, frequency data and third-party media are not
automatically covered by this license. No third-party rights, trademark
rights or rights in logos are granted beyond the scope of the applicable
licenses. The provenance and license compatibility review remains open.
