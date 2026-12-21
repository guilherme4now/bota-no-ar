/** Shared validation for manual draft creation. A draft is never authorization to publish. */
export function manualShiftIssue(startsAt: string, endsAt: string, pause: number): string | null {
  const duration = (Date.parse(endsAt) - Date.parse(startsAt)) / 60000;
  if (!Number.isFinite(duration) || duration <= 0)
    return "O fim do turno deve ser posterior ao início.";
  if (!Number.isInteger(pause) || pause < 0 || pause > 1440 || pause >= duration)
    return "A pausa deve ser menor que a duração do turno e não pode ser negativa.";
  return null;
}
