// The maths behind the diffraction tool's "Explain this" view: a picture of
// the edge-source model, not a full field simulation. Everything here is the
// same model as baffleDiffractionResponse, taken apart so it can be drawn:
//
//  - edgeContributions: at one frequency, what each piece of the edge adds
//    to the sound at the listener. They sum exactly to the response.
//  - fieldMapDb: the response at many listening positions on a horizontal
//    plane in front of the baffle, at one frequency (the interference
//    pattern, seen from above).
//  - describeFrequency: a plain-English reading of the two.
import { edgeGeometry } from './diffraction.js';

const SPEED_OF_SOUND = 343;

/**
 * Each arc of the edge's contribution at one frequency, for the listener in
 * params. H = 1 + sum(re + j im): the direct sound plus every arc's
 * (inverted, half-strength, delayed) edge sound. re > 0 means that arc's
 * sound arrives in step with the direct sound and adds to it; re < 0 means
 * it opposes it.
 * @returns {{arcs: {x: number, y: number, weight: number, re: number, im: number, extraPathM: number}[],
 *   gainDb: number, phaseDeg: number}}
 */
export function edgeContributions(params, frequencyHz) {
  const c = params.speedOfSoundMps ?? SPEED_OF_SOUND;
  const k = (2 * Math.PI * frequencyHz) / c;
  const { sources, listener } = edgeGeometry(params);
  const arcCount = sources[0].arcs.length;
  const re = new Float64Array(arcCount);
  const im = new Float64Array(arcCount);
  const weight = new Float64Array(arcCount);
  const pathSum = new Float64Array(arcCount);
  const share = 1 / sources.length;
  for (const source of sources) {
    const direct = Math.hypot(listener.x - source.x, listener.y - source.y, listener.z);
    source.arcs.forEach((arc, i) => {
      for (const term of arc.terms) {
        const extra = term.face + Math.hypot(listener.x - term.x, listener.y - term.y, listener.z + term.depth) - direct;
        const w = term.weight * share;
        re[i] -= 0.5 * w * Math.cos(k * extra);
        im[i] += 0.5 * w * Math.sin(k * extra);
        weight[i] += w;
        pathSum[i] += w * extra;
      }
    });
  }
  let totalRe = 1;
  let totalIm = 0;
  for (let i = 0; i < arcCount; i++) {
    totalRe += re[i];
    totalIm += im[i];
  }
  // Arc positions are the same for every cone point (they're spaced evenly
  // round the perimeter), so take them from the first.
  const arcs = sources[0].arcs.map((arc, i) => ({
    x: arc.x,
    y: arc.y,
    weight: weight[i],
    re: re[i],
    im: im[i],
    extraPathM: weight[i] > 0 ? pathSum[i] / weight[i] : 0,
  }));
  return {
    arcs,
    gainDb: 10 * Math.log10(totalRe * totalRe + totalIm * totalIm),
    phaseDeg: (Math.atan2(totalIm, totalRe) * 180) / Math.PI,
  };
}

/**
 * Gain (dB, relative to an infinite baffle) at listening positions on a
 * horizontal plane through the listening axis, seen from above, at one
 * frequency. x runs across the baffle (0 = its left edge, metres), z out
 * from its front face. The cone is treated as a point here, for speed.
 * @returns {{xs: Float64Array, zs: Float64Array, db: Float64Array}} db is row-major: db[iz * xs.length + ix]
 */
export function fieldMapDb(params, frequencyHz, { xMinM, xMaxM, zMinM, zMaxM, nx = 64, nz = 48 }) {
  const c = params.speedOfSoundMps ?? SPEED_OF_SOUND;
  const k = (2 * Math.PI * frequencyHz) / c;
  const { sources } = edgeGeometry({ ...params, driverDiameterM: 0, arcCount: Math.min(params.arcCount ?? 360, 240) });
  const source = sources[0];
  const terms = source.arcs.flatMap((a) => a.terms);
  const y = params.listenerAxisYM ?? params.driverOffsetYM;
  const xs = Float64Array.from({ length: nx }, (_, i) => xMinM + ((xMaxM - xMinM) * i) / (nx - 1));
  const zs = Float64Array.from({ length: nz }, (_, i) => zMinM + ((zMaxM - zMinM) * i) / (nz - 1));
  const db = new Float64Array(nx * nz);
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      const lx = xs[ix];
      const lz = zs[iz];
      const direct = Math.hypot(lx - source.x, y - source.y, lz);
      let hr = 1;
      let hi = 0;
      for (const t of terms) {
        const extra = t.face + Math.hypot(lx - t.x, y - t.y, lz + t.depth) - direct;
        hr -= 0.5 * t.weight * Math.cos(k * extra);
        hi += 0.5 * t.weight * Math.sin(k * extra);
      }
      db[iz * nx + ix] = 10 * Math.log10(hr * hr + hi * hi);
    }
  }
  return { xs, zs, db };
}

/**
 * A plain-English reading of edgeContributions at one frequency.
 * @returns {{kind: 'step'|'peak'|'dip'|'flat', text: string, reinforcingShare: number, wavelengthMm: number, extraPathMm: number}}
 */
export function describeFrequency(frequencyHz, contributions, speedOfSoundMps = SPEED_OF_SOUND) {
  const { arcs, gainDb } = contributions;
  const total = arcs.reduce((a, arc) => a + arc.weight, 0);
  const reinforcing = arcs.filter((arc) => arc.re > 0).reduce((a, arc) => a + arc.weight, 0);
  const reinforcingShare = total > 0 ? reinforcing / total : 0;
  const extraPathMm = (1000 * arcs.reduce((a, arc) => a + arc.weight * arc.extraPathM, 0)) / (total || 1);
  const wavelengthMm = (1000 * speedOfSoundMps) / frequencyHz;
  const lags = extraPathMm / wavelengthMm;
  const f = frequencyHz >= 1000 ? `${(frequencyHz / 1000).toFixed(2)} kHz` : `${frequencyHz.toFixed(0)} Hz`;
  const lead = `At ${f} the wavelength is ${wavelengthMm.toFixed(0)} mm. Sound from the edge has travelled on average ${extraPathMm.toFixed(0)} mm further than the direct sound — ${lags.toFixed(2)} of a wavelength — and the edge sends it back inverted.`;

  let kind;
  let text;
  if (lags < 0.15) {
    kind = 'step';
    text = `${lead} That’s so little of a wavelength that the inverted edge sound arrives almost in step with the direct sound and cancels part of it: this is the baffle step, heading for −6 dB as the frequency falls.`;
  } else if (gainDb > 0.5) {
    kind = 'peak';
    text = `${lead} Being inverted and also about half a wavelength late puts much of it back in step with the direct sound (${Math.round(reinforcingShare * 100)}% of the edge is adding here), so it reinforces: a peak of ${gainDb.toFixed(1)} dB.`;
  } else if (gainDb < -0.5) {
    kind = 'dip';
    text = `${lead} Inverted and about a whole number of wavelengths late, most of it opposes the direct sound (only ${Math.round(reinforcingShare * 100)}% of the edge is adding here), so it cancels: a dip of ${gainDb.toFixed(1)} dB.`;
  } else {
    kind = 'flat';
    text = `${lead} Different parts of the edge arrive at different points in the cycle (${Math.round(reinforcingShare * 100)}% adding, the rest opposing) and largely cancel each other out, so the response here is close to flat (${gainDb.toFixed(1)} dB).`;
  }
  return { kind, text, reinforcingShare, wavelengthMm, extraPathMm };
}
