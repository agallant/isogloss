/** Converts OKLCH (lightness 0–1, chroma, hue in radians) to a CSS colour, clipped to sRGB. */
export function oklch(l: number, c: number, h: number, alpha = 1): string {
  const a = c * Math.cos(h);
  const b = c * Math.sin(h);
  const l3 = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m3 = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s3 = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const channel = (x: number) => {
    const v = x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055;
    return Math.round(255 * Math.min(1, Math.max(0, v)));
  };
  const r = channel(4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3);
  const g = channel(-1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3);
  const bl = channel(-0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3);
  return `rgba(${r}, ${g}, ${bl}, ${alpha})`;
}

/** The colour of a way of speaking, from its position among all the others. */
export function speechColour(p: [number, number, number], dark: boolean): string {
  const r = Math.hypot(p[0], p[1]);
  const chroma = Math.min(1, r / 1.5) * (dark ? 0.1 : 0.115);
  const tilt = Math.max(-1, Math.min(1, p[2] / 2)) * (dark ? 0.05 : 0.055);
  return oklch((dark ? 0.46 : 0.81) + tilt, chroma, Math.atan2(p[1], p[0]) + 0.6);
}

/** Distinct colours for a handful of kinds, most common first; the last ones repeat paler. */
export function kindColour(index: number, dark: boolean): string {
  const hues = [1.45, 3.9, 0.45, 2.7, 5.4, 2.1, 4.7, 0.95];
  const paler = index >= hues.length ? 0.55 : 1;
  return oklch(dark ? 0.47 : 0.83, (dark ? 0.095 : 0.1) * paler, hues[index % hues.length]!);
}
