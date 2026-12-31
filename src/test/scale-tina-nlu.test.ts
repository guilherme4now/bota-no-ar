import { describe, expect, it } from 'vitest';
import { interpretTinaMessage, matchTinaFaq } from '../lib/scale-tina-nlu';

describe('Tina zero-token NLU engine (Escala 5x2 · EC 141/2026)', () => {
  it('interprets a complete 1-message setup with custom segment, closed sector days, 42h and female CLT Art. 386 employee', () => {
    const res = interpretTinaMessage(
      'Sou um condomínio, abro todos os dias das 6h às 22h, sauna fecha segunda e sexta, jornada 42h, mês inteiro, equipe: Maria (mulher), João e Carlos',
      'segment',
    );
    expect(res.segmentId).toBe('geral');
    expect(res.segmentCustom).toBe('Condomínio');
    expect(res.operatingDays).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(res.openingTime).toBe('06:00');
    expect(res.closingTime).toBe('22:00');
    expect(res.closedSectorDays).toEqual([{ sector: 'Sauna', closedDays: [0, 4] }]);
    expect(res.weeklyHours).toBe(42);
    expect(res.dailyMinutes).toBe(504);
    expect(res.planningMode).toBe('month');
    expect(res.employees).toEqual([
      { name: 'Maria', sex: 'F', sector: null },
      { name: 'João', sex: null, sector: null },
      { name: 'Carlos', sex: null, sector: null },
    ]);
    expect(res.summaryItems.length).toBeGreaterThanOrEqual(5);
  });

  it('extracts lunch break separately from main opening/closing hours', () => {
    const res = interpretTinaMessage(
      'Tenho uma oficina mecânica, seg a sex das 8h às 18h, fecha pro almoço das 12h às 13h, nova regra',
      'segment',
    );
    expect(res.segmentId).toBe('mecanica');
    expect(res.operatingDays).toEqual([0, 1, 2, 3, 4]);
    expect(res.openingTime).toBe('08:00');
    expect(res.closingTime).toBe('18:00');
    expect(res.lunchBreak).toEqual({ enabled: true, start: '12:00', end: '13:00' });
    expect(res.weeklyHours).toBe(42);
    expect(res.dailyMinutes).toBe(504);
  });

  it('answers common EC 141/2026, eSocial and CLT Art. 386 questions locally with zero tokens', () => {
    expect(matchTinaFaq('Mulher tem quantos domingos de folga por lei?')).toContain('CLT Art. 386');
    expect(matchTinaFaq('Preciso enviar pro eSocial até quando?')).toContain('15/01/2027');
    expect(matchTinaFaq('O que muda na regra nova de 16/12?')).toContain('42h');
    expect(matchTinaFaq('Qual o intervalo mínimo de almoço?')).toContain('11h');
  });
});

describe('Primeiro acesso de um bar com dois turnos',()=>{
 it('não reduz dois horários a um só nem altera o cadastro sem esclarecer',()=>{
   const result=interpretTinaMessage('Tenho um bar, primeiro turno das 12h às 20h e segundo das 20h às 02h','segment');
   expect(result.clarification).toContain('dois ou mais horários');
   expect(result.openingTime).toBeUndefined();
 });
 it('não redefine o segmento quando o gestor fala do bar já configurado',()=>{
   const result=interpretTinaMessage('Meu bar funciona todos os dias das 12h às 02h','schedule');
   expect(result.segmentId).toBeNull();
   expect(result.openingTime).toBe('12:00');
   expect(result.closingTime).toBe('02:00');
 });
});

it('asks whether the stated interval closes the office or is an individual meal break', () => {
  const result = interpretTinaMessage('Escritório fictício de QA. Funcionamento de segunda a sexta, das 08:00 às 17:24, com intervalo de 12:00 às 13:00. Jornada de 42 horas por semana, 8h24 por dia.', 'segment');
  expect(result.clarification).toContain('fechamento da unidade inteira');
  expect(result.clarification).toContain('pausa de refeição dos colaboradores');
  expect(result.openingTime).toBeUndefined();
});
