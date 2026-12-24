# HFtools / PWA supplemental audit - V091

24 December 2026. Private repository preparation, no code changes.

## HFtools

Both deployed directories were supplied by the author. All 81 included
files are byte-for-byte copies of the supplied directories. Two unused
WEFAX demonstration media files are withheld pending provenance review;
the supplied executable code does not reference their filenames. No
receiver recordings or private lab logs are included. Historical README
and inventory docs are preserved. The modules retain their existing paths;
the word lab in these paths does not mean they are private pages.

## FT8 source recovery

The FT8 worker identifies upstream e04/ft8ts 0.0.18, GPL-3.0. Its local
JavaScript bundle and license text are byte-identical to both recovered
historical HFtools archives. Their ft8ts-source.zip files are also
byte-identical. The restored archive contains 38 TypeScript files and
package.json version 0.0.18, package-lock.json and build configuration.
A fresh build comparison has not yet been performed. The source archive
is supplied at the exact relative path already linked by ft8/index.html.

Upstream: https://github.com/e04/ft8ts
Package: https://www.npmjs.com/package/@e04/ft8ts
Source ZIP SHA-256: 85b8294c748ad7151e204737d1ac63f4f8ff78daab0d44d1ab750de1a3a0688e
Bundle SHA-256: 0bcc26605e2c963c2e32d7669893b87f71e6e55dc8badc3f3c9598bd45fb8898

The library's GPL-3.0 terms and provenance must be respected. The
console-wide license and possible additional requirements remain open.
This audit is not legal clearance.

## PWA icons

The author-provided chat images are WebP, not original PNG bytes.
The two PNG files from the historical radio-sdr-last-version.zip were
recovered without conversion. Each is byte-identical to the corresponding
icon-192.png and icon-512.png supplied from the current public deployment.
They are restored under the names the current manifest requires. The exact
currently served radio-sdr-pwa-*.png bytes were not independently checked.

## Outstanding

- Restore the FT8 source ZIP alongside the currently distributed FT8
  bundle on the public website if it is absent there; do not wait for
  repository publication to address existing GPL obligations.
- Review remaining HFtools and other code provenance, runtime notices,
  the Zstandard modules and data redistribution before public release.
- Verify standalone installation / full actual reception and confirm
  overall license. No full build or real-receiver tests were performed here.
