# Deployed snapshot audit - V091

24 December 2026. **Private repository preparation.** No new functional version.

The author supplied copies from the SpectraHub deployment; this is a local
verification of those copies, not an independent HTTP inspection. The console
HTML is byte-for-byte identical to PUBLIC V091 (already in web/index.html).
All 12 WDSP JavaScript and WASM files match the historical reference hashes
in dsp/EXPECTED-DEPLOYED-SHA256.tsv. This confirms binary identification,
not a new reproducible build or exhaustive license clearance.

This complement contains the verified WDSP runtime binaries and glue in the
paths expected by the unmodified V091 page, the two deployed RF decoder
binaries, the service worker, manifest, and two provided PNG icons.

## RF decoders

Both binaries identify Go 1.23.2, compiler gc, buildmode exe, trimpath,
CGO_ENABLED=0, GOARCH=wasm and GOOS=js. The module paths are phantomlab
and uberlab respectively, with internal package names ending in /zstd.
Their symbols strongly suggest adaptation of Go's internal/zstd package.
Exact local main.go, go.mod, zstd sources and build scripts have not been
recovered. The original build location and authoring history are unconfirmed.
Go has BSD-style notices; the exact notices and third-party provenance
still need review. The binaries are retained unchanged in this private
snapshot, not represented as fully reproducible or cleared for redistribution.

## Deferred items

- HFtools and WEFAX directories and sources have not been reconciled.
- The PWA manifest and service worker reference radio-sdr-pwa-192.png and
  radio-sdr-pwa-512.png; these files were not in the supplied archive.
  No substitute images were generated.
- servers.json (54 validated entries) and frequencies.json (1,127 entries)
  were supplied and parse successfully. They are intentionally NOT included
  in this complement pending a redistribution and provenance review. All
  54 stations have public_distribution_approved=false in the supplied data;
  that field is not interpreted as a statement of operator consent or refusal.
  The technical status validated is distinct from permission to redistribute.
  The frequency data includes both government and third-party sources.
- The service worker retains its existing scope restriction and cache list.
  No PWA or other functional fixes were made here.
- The root license and remaining runtime notices, source provenance and
  standalone/full real-reception verification remain open.

The TSV also records the hashes of the checked but intentionally omitted
files. This is not a standalone distribution and should not be made
public merely because the files in this complement have been collected.
