/** Never use the device zone for a shift associated with another unit. */
export function resolveShiftTimezone(timezone: unknown): { timeZone: string; label: string } {
  if (typeof timezone === "string" && timezone.trim()) {
    try {
      new Intl.DateTimeFormat("pt-BR", { timeZone: timezone }).format(0);
      return { timeZone: timezone, label: `Horário da unidade · ${timezone}` };
    } catch { /* Missing or invalid unit zone: show explicit UTC instead. */ }
  }
  return { timeZone: "UTC", label: "UTC · fuso da unidade indisponível" };
}
export function formatUnitShift(value: string, timezone: unknown): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Horário indisponível";
  const { timeZone } = resolveShiftTimezone(timezone);
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(date);
}
