/** Route parameter parsing of the fiscal data pages. */

/** Positive integer ids only; anything else is 0, which no record has. */
export function parseEntityId(raw: string): number {
  return /^[1-9]\d{0,9}$/.test(raw) ? Number(raw) : 0;
}

/** The first value of a query parameter (Next answers repeated keys as a list). */
export function firstQueryValue(value: string | readonly string[] | undefined): string | null {
  const first = Array.isArray(value) ? value[0] : value;
  return typeof first === 'string' ? first : null;
}
