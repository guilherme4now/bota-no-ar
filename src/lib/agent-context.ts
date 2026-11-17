/** PostgREST relations may be singular, plural or absent. */
export function relationRows<T>(value: T | T[] | null | undefined): T[] {
  if (value == null) return [];
  return Array.isArray(value) ? value : [value];
}