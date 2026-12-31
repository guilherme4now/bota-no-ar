import { describe, it, expect, afterEach } from 'vitest';
import { plannedShiftTimes } from '../lib/scale/shift-times';
import { getSegmentJobSuggestions, getSegmentSectorSuggestions } from '../lib/scale-segments';
import { scaleDraftKey, writeScaleDraft, readScaleDraft, clearScaleDraft, type LocalScaleDraft } from '../lib/scale/draft-recovery';

afterEach(() => localStorage.clear());

describe('Planilha e recuperação de proposta', () => {
  it('exibe os quatro horários em minutos, incluindo jornada de 8h24', () => {
    expect(plannedShiftTimes({
      starts_at: '2026-12-16T11:00:00Z', ends_at: '2026-12-16T20:24:00Z', break_minutes: 60,
    }, 'America/Sao_Paulo')).toEqual({entry:'08:00', mealOut:'12:12', mealReturn:'13:12', exit:'17:24', estimated:true});
  });
  it('identifica mudanças de dia e não inventa intervalo de duração zero', () => {
    const shift = {starts_at:'2026-12-17T01:00:00Z', ends_at:'2026-12-17T10:24:00Z', break_minutes:60};
    expect(plannedShiftTimes(shift,'America/Sao_Paulo')).toEqual({entry:'22:00',mealOut:'02:12 (+1d)',mealReturn:'03:12 (+1d)',exit:'07:24 (+1d)',estimated:true});
    expect(plannedShiftTimes({...shift,break_minutes:0},'America/Sao_Paulo')).toMatchObject({mealOut:'—',mealReturn:'—',estimated:false});
  });
  it('sugere cargos e setores específicos sem eliminar cargos personalizados', () => {
    expect(getSegmentJobSuggestions('geral','Clube esportivo',['Auxiliar de patrimônio'])).toEqual(expect.arrayContaining(['Saunista','Salva-vidas','Auxiliar de patrimônio','Motorista']));
    expect(getSegmentSectorSuggestions('geral','Condomínio residencial')).toContain('Zeladoria');
    expect(getSegmentJobSuggestions('restaurante')).toContain('Garçom');
    expect(getSegmentJobSuggestions('geral','Comércio')).toContain('Vendedor');
    expect(getSegmentJobSuggestions('geral','Outra empresa')).toEqual(expect.arrayContaining(['Financeiro','Serviços gerais','Motorista']));
  });
  it('isola cópias por gestor, empresa e unidade e não apaga uma alteração mais recente', () => {
    const key=scaleDraftKey('gestor-a','empresa-a','unidade-a');
    const row:LocalScaleDraft={schema:1,mode:'week',month:'2026-12',monday:'2026-12-14',setupVersion:2,baseline:{'2026-12-14':null},assignments:[],savedAt:100};
    expect(writeScaleDraft(key,row)).toBe(true);
    expect(readScaleDraft(key)).toEqual(row);
    expect(readScaleDraft(scaleDraftKey('gestor-b','empresa-a','unidade-a'))).toBeNull();
    expect(readScaleDraft(scaleDraftKey('gestor-a','empresa-b','unidade-a'))).toBeNull();
    expect(readScaleDraft(scaleDraftKey('gestor-a','empresa-a','unidade-b'))).toBeNull();
    expect(scaleDraftKey(undefined,'empresa-a','unidade-a')).toBeNull();
    writeScaleDraft(key,{...row,savedAt:101});
    clearScaleDraft(key,100);
    expect(readScaleDraft(key)?.savedAt).toBe(101);
    clearScaleDraft(key,101);
    expect(readScaleDraft(key)).toBeNull();
  });
});
