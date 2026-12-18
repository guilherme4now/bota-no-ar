import { describe, expect, it } from 'vitest';
import { formatEmployeeDailyScale, isEmployeeDailyScaleQuestion } from '../server/edge/shared/scale-daily-whatsapp';
import { isEmployeePersonalSwapRequest, formatEmployeeScaleWhatsAppMessage } from '../server/edge/shared/scale-notifications';
describe('WhatsApp daily scale', () => {
  it('recognizes only read-only daily questions', () => {
    for (const q of ['Trabalho amanhã?', 'Estou de folga hoje?', 'Oi, qual meu turno sexta?']) expect(isEmployeeDailyScaleQuestion(q)).toBe(true);
    for (const q of ['Quero trocar amanhã', 'Estou de folga hoje', 'Tenho folga ou trabalho amanhã?', 'Trabalho amanhã? Quero trocar', 'Qual meu turno e amanhã?']) expect(isEmployeeDailyScaleQuestion(q)).toBe(false);
  });
  it('never equates a missing shift with a confirmed day off', () => {
    expect(formatEmployeeDailyScale('2026-12-18','America/Sao_Paulo',[],false,false)).toContain('não consegui confirmar uma folga');
    expect(formatEmployeeDailyScale('2026-12-18','America/Sao_Paulo',[],false,true)).toContain('indica folga');
    expect(formatEmployeeDailyScale('2026-12-18','America/Sao_Paulo',[],true,true)).toContain('férias aprovadas');
  });
  it('shows an overnight turn using both calendar dates, even if vacation overlaps', () => {
    const shifts = [{starts_at:'2026-12-18T01:00:00Z',ends_at:'2026-12-18T09:00:00Z',break_minutes:60}];
    const reply = formatEmployeeDailyScale('2026-12-18','America/Sao_Paulo',shifts,true,true);
    expect(reply).toContain('17/12 22:00 até 18/12 06:00');
    expect(reply).toContain('divergência');
    expect(formatEmployeeScaleWhatsAppMessage({employeeName:'Ana',unitName:'Matriz',timezone:'America/Sao_Paulo',shifts})).toContain('06:00 (18/12)');
  });
  it('recognizes unambiguous absence reports for manager review only', () => {
    expect(isEmployeePersonalSwapRequest('Não vou conseguir trabalhar amanhã')).toBe(true);
    expect(isEmployeePersonalSwapRequest('Não consigo trabalhar hoje')).toBe(true);
    expect(isEmployeePersonalSwapRequest('Não consigo trabalhar amanhã?')).toBe(false);
    expect(isEmployeePersonalSwapRequest('Se não conseguir trabalhar amanhã')).toBe(false);
    expect(isEmployeePersonalSwapRequest('Não preciso trocar meu turno amanhã')).toBe(false);
  });
});
