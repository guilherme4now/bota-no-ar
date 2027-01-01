// @vitest-environment jsdom
import { useReducer } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NfseSimulation } from '../legacy/NfseSimulation';
import { newSimulation, simulationReducer } from '../lib/nfse-simulation';
import { parseNfseWhatsappMessage } from '../lib/nfse-whatsapp-parser';

const message = 'Nota de R$ 150,00 para Cliente Exemplo por limpeza residencial';
function Demo() {
  const [state, dispatch] = useReducer(simulationReducer, undefined, newSimulation);
  return <NfseSimulation state={state} dispatch={dispatch}/>;
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
describe('Fiscal simulation without CNPJ, A1, external calls or invoice creation', () => {
  it('follows the entire simulated WhatsApp journey, including cancellation and duplicate handling', () => {
    const network = vi.fn(); vi.stubGlobal('fetch', network);
    render(<Demo/>);
    fireEvent.click(screen.getByRole('button', {name:'Faxina'}));
    expect(screen.getByRole('region',{name:'Revisar prévia de teste'})).toBeTruthy();
    fireEvent.click(screen.getByRole('button', {name:'Confirmar teste'}));
    expect(screen.getByRole('heading',{name:'Histórico de testes (1)'})).toBeTruthy();
    expect(screen.getByRole('link',{name:'Compartilhar teste'}).getAttribute('href')).toContain('SEM%20VALOR%20FISCAL');
    fireEvent.click(screen.getByRole('button',{name:'Faxina'}));
    expect(screen.getByRole('log').textContent).toContain('Não criei uma duplicata');
    expect(screen.getByRole('heading',{name:'Histórico de testes (1)'})).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:'Cancelar teste'}));
    expect(screen.getByText('Teste cancelado')).toBeTruthy();
    expect(screen.queryByRole('link',{name:'Compartilhar teste'})).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:'Limpar testes'}));
    expect(screen.getByRole('heading',{name:'Histórico de testes (0)'})).toBeTruthy();
    expect(network).not.toHaveBeenCalled();
  });
  it('does not create duplicate previews on concurrent/repeated confirmations or save a document ID', () => {
    let state=simulationReducer(newSimulation(),{type:'message',text:message});
    state=simulationReducer(state,{type:'confirm'});
    state=simulationReducer(state,{type:'confirm'});
    state=simulationReducer(state,{type:'message',text:message.toUpperCase()});
    expect(state.previews).toHaveLength(1);
    expect(state.previews[0]?.id).toBe('TESTE-001');
    expect(state.pending).toBeNull();
    state=simulationReducer(state,{type:'message',text:'Nota de R$ 100 para Cliente CNPJ 11.222.333/0001-81 por faxina'});
    expect(state.pending).toBeNull(); expect(JSON.stringify(state.messages)).not.toContain('11.222.333');
  });
  it('rejects negative, ambiguous, malformed and out-of-range currency values', () => {
    for (const text of ['R$ -150','-150 reais','R$ 1,234','R$ 1.2.3','R$ 99999999999','R$ 100 ou R$ 200']) {
      expect(parseNfseWhatsappMessage('Nota de '+text+' para Cliente por limpeza residencial').readyToConfirm, text).toBe(false);
    }
    expect(parseNfseWhatsappMessage('Nota de R$ 1.234,56 para Cliente por faxina').valueCents).toBe(123456);
    expect(parseNfseWhatsappMessage('Nota de 150 reais para Cliente por faxina').valueCents).toBe(15000);
  });
});
