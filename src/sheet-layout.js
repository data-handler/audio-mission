// Laying a cut list out on stock sheets (MDF, plywood), for the cabinet
// designer. Pure functions, tested.
//
// Uses guillotine packing: every cut goes straight across the piece of
// sheet it's made in, which is how panels are actually cut on a table saw
// or with a track saw. Each panel is placed in the free rectangle it fits
// most snugly (best short-side fit), largest panels first, and the space
// left over is split along the shorter leftover side, keeping the bigger
// offcut whole. Not guaranteed optimal - nobody's packing is - but tidy and
// realistic to cut.
//
// Kerf: every panel is treated as one kerf wider and longer, and the usable
// sheet as one kerf bigger too, so cuts between panels are allowed for but
// a panel can still sit right up against the far edge.
// Trim: a margin taken off every sheet edge first (factory edges are often
// damaged or not square).

/**
 * @param {{part: string, count: number, lengthMm: number, widthMm: number}[]} parts
 * @param {{sheetLengthMm: number, sheetWidthMm: number, kerfMm?: number, trimMm?: number, allowRotation?: boolean}} sheet
 *   Without rotation, each part's length runs along the sheet's length (for wood grain).
 * @returns {{sheets: {placements: {part: string, index: number, x: number, y: number, lengthMm: number, widthMm: number, rotated: boolean}[], usedAreaMm2: number}[],
 *   sheetAreaMm2: number, usableLengthMm: number, usableWidthMm: number}}
 *   Placement x runs along the sheet's length and y across its width, both from the trimmed corner.
 */
export function layoutSheets(parts, { sheetLengthMm, sheetWidthMm, kerfMm = 3, trimMm = 0, allowRotation = true }) {
  const usableLengthMm = sheetLengthMm - 2 * trimMm;
  const usableWidthMm = sheetWidthMm - 2 * trimMm;
  if (!(usableLengthMm > 0) || !(usableWidthMm > 0)) throw new Error('The edge trim leaves nothing of the sheet');

  const pieces = [];
  for (const p of parts) {
    for (let i = 0; i < p.count; i++) pieces.push({ part: p.part, index: i + 1, lengthMm: p.lengthMm, widthMm: p.widthMm });
  }
  // Largest first (by area, then by longest side) packs best.
  pieces.sort((a, b) => b.lengthMm * b.widthMm - a.lengthMm * a.widthMm || Math.max(b.lengthMm, b.widthMm) - Math.max(a.lengthMm, a.widthMm));

  const binL = usableLengthMm + kerfMm;
  const binW = usableWidthMm + kerfMm;
  const fits = (pl, pw) => pl <= binL + 1e-9 && pw <= binW + 1e-9;
  for (const piece of pieces) {
    const l = piece.lengthMm + kerfMm;
    const w = piece.widthMm + kerfMm;
    if (!fits(l, w) && !(allowRotation && fits(w, l))) {
      throw new Error(
        `${piece.part} (${Math.round(piece.lengthMm)} × ${Math.round(piece.widthMm)} mm) won’t fit on a ${sheetLengthMm} × ${sheetWidthMm} mm sheet${allowRotation ? '' : ' with the grain along its length'}`
      );
    }
  }

  const sheets = [];
  for (const piece of pieces) {
    const options = [{ l: piece.lengthMm + kerfMm, w: piece.widthMm + kerfMm, rotated: false }];
    if (allowRotation && piece.lengthMm !== piece.widthMm) options.push({ l: piece.widthMm + kerfMm, w: piece.lengthMm + kerfMm, rotated: true });

    let best = null;
    for (const sheet of sheets) {
      sheet.free.forEach((rect, rectIndex) => {
        for (const o of options) {
          if (o.l <= rect.l + 1e-9 && o.w <= rect.w + 1e-9) {
            const shortSide = Math.min(rect.l - o.l, rect.w - o.w);
            const longSide = Math.max(rect.l - o.l, rect.w - o.w);
            if (!best || shortSide < best.shortSide - 1e-9 || (Math.abs(shortSide - best.shortSide) < 1e-9 && longSide < best.longSide)) {
              best = { sheet, rectIndex, o, shortSide, longSide };
            }
          }
        }
      });
    }
    if (!best) {
      const sheet = { free: [{ x: 0, y: 0, l: binL, w: binW }], placements: [], usedAreaMm2: 0 };
      sheets.push(sheet);
      const o = options.find((opt) => opt.l <= binL + 1e-9 && opt.w <= binW + 1e-9);
      best = { sheet, rectIndex: 0, o };
    }

    const { sheet, rectIndex, o } = best;
    const rect = sheet.free[rectIndex];
    sheet.placements.push({
      part: piece.part,
      index: piece.index,
      x: rect.x,
      y: rect.y,
      lengthMm: o.l - kerfMm,
      widthMm: o.w - kerfMm,
      rotated: o.rotated,
    });
    sheet.usedAreaMm2 += piece.lengthMm * piece.widthMm;

    // Guillotine split of what's left of this free rectangle: one cut along
    // the shorter leftover side, so the larger offcut stays in one piece.
    const leftoverL = rect.l - o.l;
    const leftoverW = rect.w - o.w;
    let right;
    let below;
    if (leftoverL < leftoverW) {
      right = { x: rect.x + o.l, y: rect.y, l: leftoverL, w: o.w };
      below = { x: rect.x, y: rect.y + o.w, l: rect.l, w: leftoverW };
    } else {
      right = { x: rect.x + o.l, y: rect.y, l: leftoverL, w: rect.w };
      below = { x: rect.x, y: rect.y + o.w, l: o.l, w: leftoverW };
    }
    sheet.free.splice(rectIndex, 1, ...[right, below].filter((r) => r.l > kerfMm + 1e-9 && r.w > kerfMm + 1e-9));
  }

  return {
    sheets: sheets.map(({ placements, usedAreaMm2 }) => ({ placements, usedAreaMm2 })),
    sheetAreaMm2: sheetLengthMm * sheetWidthMm,
    usableLengthMm,
    usableWidthMm,
  };
}

/** Splits a cut list (from cabinet.cutList) into one parts list per panel thickness, times the number of cabinets. */
export function partsByThickness(cuts, cabinetCount = 1) {
  const groups = new Map();
  for (const c of cuts) {
    const key = Math.round(c.thicknessMm * 10) / 10;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ part: c.part, count: c.count * cabinetCount, lengthMm: c.lengthMm, widthMm: c.widthMm });
  }
  return [...groups.entries()].sort((a, b) => a[0] - b[0]).map(([thicknessMm, parts]) => ({ thicknessMm, parts }));
}
