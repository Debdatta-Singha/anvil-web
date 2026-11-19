/** `value` times `scale` to `digits` places, without the `-0` a reading a hair below zero rounds to; `—` with none. */
export function fixed(value: number | undefined, digits: number, scale = 1): string {
  if (value === undefined) return '—'
  const text = (value * scale).toFixed(digits)
  return Number(text) === 0 ? (0).toFixed(digits) : text
}

/** A reading in radians as degrees, `—` with none. */
export function degrees(rad: number | undefined): string {
  return rad === undefined ? '—' : `${fixed(rad, 1, 180 / Math.PI)}°`
}

/** A length in meters as millimeters. */
export function millimeters(length_m: number): string {
  return `${fixed(length_m, 1, 1000)} mm`
}

export function newtonMeters(tau: number | undefined): string {
  return tau === undefined ? '—' : `${fixed(tau, 2)} N·m`
}

export function celsius(temp_c: number | undefined): string {
  return temp_c === undefined ? '—' : `${temp_c} °C`
}
