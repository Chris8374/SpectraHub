# SpectraHub

> Repository preparation snapshot — not yet a complete public release.
> Complete the publication checklist and resolve the console-wide license before publishing.

SpectraHub is a web-based multi-protocol SDR reception console developed by
Christophe Suarez (F5PGP). Its aim is an intuitive listening experience,
with a selection of receivers and audio processing performed locally in
the browser. It connects directly to remote SDR receivers rather than
routing audio through a central proxy.

Project: https://spectrahub.fr/

## Development approach

SpectraHub is an independent amateur radio project developed by Christophe Suarez (F5PGP), with extensive assistance from ChatGPT and occasional technical contributions from Claude.

AI tools have been used for software development, debugging, technical research, testing and documentation. The project's direction, design decisions, real-world reception tests and final validation remain under my responsibility.

I believe transparency about the development process is important. Constructive criticism, technical reviews and contributions are therefore particularly welcome.

## Repository layout

- `web/` — public console candidate V091 (V090 with automatic squelch)
  and source download page. The source copy and ZIP under web/sources/
  are deployable release artifacts.
- `dsp/` — recovered WDSP Standard, CW Standard, NR2 SIMD and FFTW
  source trees, model files, modifications, and build recipes.
- `THIRD_PARTY_NOTICES.md` — tracked component attribution and open items.
- `PUBLICATION-CHECKLIST.md` — unresolved items before public release.

This repository snapshot is not yet a standalone installation. The
current receiver catalogue, frequency data, decoder binaries and their
sources, PWA files and HFtools modules must be reconciled with the deployed
site and added as appropriate. Do not infer that a missing dependency
has been licensed or cleared.

## Build the DSP

See [dsp/README.md](dsp/README.md). Historical compiler versions and
the reference archive hashes are recorded there.

## Releases and contributions

Issue reports and contributions should identify the release number,
receiver protocol, browser, operating system, and steps to reproduce.
Do not post personal receiver credentials or private diagnostic logs.
See [CONTRIBUTING.md](CONTRIBUTING.md).

## Licensing

WDSP and FFTW retain their original GPL notices, including the complete
license texts in the respective source distributions. Other components
retain their own licenses. The overall console license and compatibility
review are pending; no new license for the whole repository is asserted
by this preparation snapshot.
