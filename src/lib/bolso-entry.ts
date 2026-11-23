export function expenseCents(value: string): number {
  const clean = value.trim().replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(clean))
    throw new Error("Informe um valor válido, com até duas casas decimais.");
  const cents = Math.round(Number(clean) * 100);
  if (!Number.isSafeInteger(cents) || cents <= 0)
    throw new Error("Informe um valor maior que zero.");
  return cents;
}
