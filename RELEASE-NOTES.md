# SpectraHub release notes

## PUBLIC V150 — changes since V091

### Station navigation on phones

Start audio in SDR mode, select USB or LSB, then tap AFC. Allow a few seconds for the receiver to supply enough spectrum readings. Arrows on either side of AFC become available independently as signals are detected. Tap either arrow to tune. Tap AFC again to restore the zoom buttons. The zoom factor and Full span stay visible. A recent signal may already have gone quiet.

On UberSDR, PhantomSDR+ and KiwiSDR, the phone profile menu offers 10 amateur bands, 16 broadcast bands and Full span. Presets reuse the desktop tuning commands. OpenWebRX+ retains its native profiles. Radio mode is unchanged.

### Desktop and receiver updates

- SSB fine tuning, desktop station navigation, return to a previous frequency and a second set of arrows above the waterfall. An AFC check mark means an estimate was accepted. It does not guarantee exact tuning.
- Receiver-specific spectrum processing for PhantomSDR+ and KiwiSDR. Both can zoom in when AFC is enabled or an SSB band is selected. KiwiSDR recentres the view for out-of-view direct tuning.
- Lower-confidence OpenWebRX+ suggestions above 125 and up to 500 Hz per bin. Corrected detection near the upper LSB and lower USB spectrum edges.
- Other server supports all four protocols, including UberSDR /v2/ home links. Connection diagnostics, desktop mute, WAV recording by default, WebSDR of the Month, keyboard shortcuts and updated Help are included.

### Documentation and verification

The console entry point is `web/index.html`. The updated [Quick Guide](web/SpectraHub-Quick-Guide.pdf) and browser help ship alongside it. The V091 audit reports and file hashes apply only to that snapshot.

The V150 packaging checks covered embedded JavaScript syntax, simulated band selection and AFC button handling. They did not include live reception or a physical phone.

## V091 — historical notes

Automatic local squelch threshold on activation, manual slider override and re-calibration by switching SQL off and on. Calibrate on a quiet frequency; the estimated threshold is then fixed. With insufficient data playback stays open. No change to NR engines or receiver protocols.
Local simulated measurement and browser tests passed; live reception validation and source/provenance checklist still pending. No new features after validation. The historical DSP source ZIP is unchanged.
