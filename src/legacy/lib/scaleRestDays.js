export const REST_DAY_OPTIONS = [
  { value: 'sabado_domingo', label: 'Sábado e domingo (5x2)' },
  { value: 'domingo', label: 'Domingo' },
  { value: 'segunda', label: 'Segunda-feira' },
  { value: 'flexible', label: 'Flexível' },
];

export function restDayLabel(value) {
  return REST_DAY_OPTIONS.find((option) => option.value === value)?.label ?? 'Flexível';
}

export function weeklyRestMinutesFor(restDay) {
  return restDay === 'sabado_domingo' ? 2880 : 1440;
}
