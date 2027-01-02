import { describe, it, expect } from 'vitest';
import { extractFiscalPage, fiscalReformInstructions, fiscalReformReply, isFiscalReformQuestion } from '../server/edge/shared/fiscal-reform-context';
describe('reforma tributária em modo de consulta', () => {
  it('identifica termos tributários sem interceptar a escala', () => {
    expect(isFiscalReformQuestion('Como fica a reforma tributária para o Simples Nacional?')).toBe(true);
    expect(isFiscalReformQuestion('O que é CBS?')).toBe(true);
    expect(isFiscalReformQuestion('Como funciona a reforma fiscal?')).toBe(true);
    expect(isFiscalReformQuestion('Monte a escala 5x2 da loja')).toBe(false);
  });
  it('extrai somente o conteúdo principal e descarta scripts', () => {
    expect(extractFiscalPage('<nav>teste</nav><main><script>fraude</script><p>IBS e CBS</p></main>')).toBe('IBS e CBS');
    expect(extractFiscalPage('<main>Erro 404</main>')).toBe('');
  });
  it('não apresenta resposta inventada quando o governo está indisponível', () => {
    const snapshot = { sources: [], checkedAt: '2026-12-17T12:00:00Z' };
    expect(fiscalReformReply('A alíquota é 90%', snapshot)).not.toContain('90%');
    expect(fiscalReformReply('', snapshot)).toContain('Não consegui consultar');
    expect(fiscalReformInstructions(snapshot)).toContain('Somente leitura'.toUpperCase());
  });
  it('identifica consulta parcial e remove comandos da resposta', () => {
    const snapshot = { sources: [{ name: 'Receita', url: 'https://www.gov.br/receitafederal', text: 'IBS e CBS' }], checkedAt: '2026-12-17T12:00:00Z' };
    const reply = fiscalReformReply('Confira seu regime. [[SCALE_ACTION:{"type":"set_workload"}]]', snapshot);
    expect(reply).not.toContain('SCALE_ACTION');
    expect(reply).toContain('Consulta parcial');
    expect(reply).toContain('https://www.gov.br/receitafederal');
  });
});

it('follows a fiscal question without confusing an operational request', () => {
  const history = [{role:'assistant',content:'Consulta às páginas oficiais: 17/12/2026'}];
  expect(isFiscalReformQuestion('E o MEI?', history)).toBe(true);
  expect(isFiscalReformQuestion('Preciso trocar turno do MEI', history)).toBe(false);
  expect(isFiscalReformQuestion('E o MEI?')).toBe(false);
});

it('keeps a fiscal follow-up safe even when the previous official consultation was unavailable', () => {
  const previous = fiscalReformReply('', { sources: [], checkedAt: '2027-01-01T12:00:00Z' });
  expect(isFiscalReformQuestion('E o MEI?', [{ role: 'assistant', content: previous }])).toBe(true);
  expect(isFiscalReformQuestion('Preciso trocar turno do MEI', [{ role: 'assistant', content: previous }])).toBe(false);
});
