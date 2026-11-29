# Validating the diffraction model

Step 2 of [DIFFRACTION-NICE-TO-HAVE.md](../DIFFRACTION-NICE-TO-HAVE.md): set up identical cases in
another tool (VituixCAD's diffraction tool first, then The Edge), export the curves, and compare
them against this tool's, case by case.

The reference tools are Windows programs, so the reference curves have to be produced by hand and
committed here; everything else is automated.

## Files

- `cases.json` — the test matrix: four baffles (centred square, offset bookshelf, tall floorstander,
  wide centre channel) × sharp edge / 20 mm roundover × 0°, 30°, 60° horizontal, plus one 20 mm
  chamfer case. Point-source driver, 2 m distance. Edit this to add cases.
- `SETUP.md` — generated table of the exact inputs for every case. **Start here.**
- `ours/<case id>.frd` — this tool's curves (relative to an infinite baffle), to overlay in the
  reference tool if that's easier than reading numbers.
- `reference/<tool>/<case id>.frd` — the reference curves you export, one folder per tool
  (`vituixcad/`, `the-edge/`, `measured/`...).
- `REPORT.md` — generated comparison (not committed).

## Procedure

1. `npm run validate:generate` (only needed after editing `cases.json` or the model).
2. In VituixCAD's diffraction tool, set up each case from `SETUP.md`:
   - match the baffle size, driver position (from the top-left corner, seen from the front),
     distance and angle;
   - use a point source, or the smallest driver diameter it allows — if it won't do a point
     source, say so in a note here so we can change `driverDiameterMm` in `cases.json` to match;
   - use a deep cabinet so the back edges matter as little as possible (this tool models a flat
     baffle only).
3. Export each curve as .frd and save it as `reference/vituixcad/<case id>.frd`, using the case ids
   in `SETUP.md` exactly. Partial sets are fine; start with the sharp-edged cases.
4. `npm run validate` prints the comparison and writes `REPORT.md`. `npm test` also runs the
   comparison for every reference file present.

## How curves are compared

- **Level reference:** tools differ (infinite baffle, full space, absolute SPL), so a constant
  offset — the median difference — is removed first and reported. An offset of about ±6 dB just
  means the other tool uses the other reference.
- **Grid:** the reference is interpolated onto this tool's frequencies (dB against log frequency);
  only the range both cover is compared.
- **Magnitude only:** exported phase may or may not include the propagation delay depending on the
  tool, so it isn't a like-for-like comparison.
- **Bands:** max |difference| and RMS in 20–200 Hz, 200 Hz–1 kHz, 1–5 kHz and 5–20 kHz.
- **Target:** within 1 dB in 200 Hz–5 kHz, where the models should agree. This is *enforced* (a
  failing test) for sharp-edged cases and *reported only* for roundovers and chamfers, whose model
  here is our own approximation — those results are exactly what we want to learn from, not a
  pass/fail gate.

Differences above 5 kHz are expected to be larger if the reference tool includes the driver's own
directivity or models the cabinet's sides; check what it does before reading anything into them.
