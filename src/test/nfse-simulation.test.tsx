// @vitest-environment jsdom
import { useReducer } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NfseSimulation } from '../legacy/NfseSimulation';
import { newSimulation, simulationReducer } from '../lib/nfse-simulation';
import { parseNfseWhatsappMessage } from '../lib/nfse-whatsapp-parser';

const message = 'Nota de R$ 150,00 para Cliente Exemplo por limpeza residencial';
function Demo() {
  const [state, dispatch] = useReducer(simulationReducer, undefined, newSimulation);
  return <NfseSimulation state={state} dispatch={dispatch}/>;
}
beforeEach(()=>vi.stubGlobal('ResizeObserver',class { observe(){} unobserve(){} disconnect(){} }));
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
    expect(screen.getByRole('heading',{name:'Histórico de testes (1)'})).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:'Limpar tudo'}));
    expect(screen.getByRole('heading',{name:'Histórico de testes (0)'})).toBeTruthy();
    expect(network).not.toHaveBeenCalled();
  });
  it('edits a pending request, toggles the document preview and clears only after explicit confirmation', () => {
    const network = vi.fn(); vi.stubGlobal('fetch',network);
    vi.stubGlobal('ResizeObserver',class { observe(){} unobserve(){} disconnect(){} });
    render(<Demo/>);
    fireEvent.click(screen.getByRole('button',{name:'Faxina'}));
    expect(screen.getByRole('button',{name:'Reforma'})).toBeDisabled();
    fireEvent.click(screen.getByRole('button',{name:'Editar pedido'}));
    const input=screen.getByRole('textbox',{name:'Mensagem de simulação'});
    expect(input).toHaveValue(message);
    expect(input).toHaveFocus();
    expect(screen.queryByRole('region',{name:'Revisar prévia de teste'})).toBeNull();
    fireEvent.change(input,{target:{value:message.replace('150,00','180,00')}});
    fireEvent.click(screen.getByRole('button',{name:'Enviar'}));
    fireEvent.click(screen.getByRole('button',{name:'Entenda o código sugerido'}));
    expect(screen.getByRole('region',{name:'Código fiscal de teste'})).toHaveTextContent('apenas para treino');
    fireEvent.click(screen.getByRole('button',{name:'Confirmar teste'}));
    expect(screen.getByRole('heading',{name:'Prévia de nota de serviço'})).toBeVisible();
    expect(screen.getByRole('button',{name:'Recolher prévia'})).toHaveAttribute('aria-expanded','true');
    fireEvent.click(screen.getByRole('button',{name:'Recolher prévia'}));
    expect(screen.queryByRole('heading',{name:'Prévia de nota de serviço'})).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:'Visualizar prévia'}));
    expect(screen.getByRole('heading',{name:'Prévia de nota de serviço'})).toBeVisible();
    fireEvent.click(screen.getByRole('button',{name:'Limpar testes'}));
    fireEvent.click(screen.getByRole('button',{name:'Voltar'}));
    expect(screen.getByRole('heading',{name:'Histórico de testes (1)'})).toBeVisible();
    fireEvent.click(screen.getByRole('button',{name:'Limpar testes'}));
    fireEvent.click(screen.getByRole('button',{name:'Limpar tudo'}));
    expect(screen.getByRole('heading',{name:'Histórico de testes (0)'})).toBeVisible();
    expect(screen.getByRole('button',{name:'Limpar testes'})).toBeDisabled();
    expect(network).not.toHaveBeenCalled();
  });
  it('rejects bare numeric tax identifiers without echoing them in the demo',()=>{
    const input='Nota de R$ 150 para Cliente 12345678901 por limpeza residencial';
    const state=simulationReducer(newSimulation(),{type:'message',text:input});
    expect(state.pending).toBeNull();
    expect(JSON.stringify(state.messages)).not.toContain('12345678901');
    expect(state.messages.at(-1)?.text).toContain('Use somente nome fictício');
  });
  it.each(['Faxina','Reforma','Consultoria'])('supports the %s sample, discard and typed confirmation', (example)=>{
    const network = vi.fn(); vi.stubGlobal('fetch',network);
    vi.stubGlobal('ResizeObserver',class { observe(){} unobserve(){} disconnect(){} });
    render(<Demo/>);
    fireEvent.click(screen.getByRole('button',{name:example}));
    fireEvent.click(screen.getByRole('button',{name:'Descartar'}));
    expect(screen.queryByRole('region',{name:'Revisar prévia de teste'})).toBeNull();
    expect(screen.getByRole('heading',{name:'Histórico de testes (0)'})).toBeVisible();
    fireEvent.click(screen.getByRole('button',{name:example}));
    const input=screen.getByRole('textbox',{name:'Mensagem de simulação'});
    fireEvent.change(input,{target:{value:'Confirmar teste'}});
    fireEvent.click(screen.getByRole('button',{name:'Enviar'}));
    expect(screen.getByRole('heading',{name:'Histórico de testes (1)'})).toBeVisible();
    expect(screen.getByRole('heading',{name:'Prévia de nota de serviço'})).toBeVisible();
    expect(screen.getByRole('heading',{name:'Histórico de testes (1)'})).toHaveFocus();
    expect(network).not.toHaveBeenCalled();
  });
  it('opens explanatory help without issuing or transmitting any information',()=>{
    const network=vi.fn();vi.stubGlobal('fetch',network);
    render(<Demo/>);
    fireEvent.click(screen.getByRole('button',{name:'O que muda na emissão real?'}));
    expect(screen.getByRole('region',{name:'Simulação e emissão real'})).toHaveTextContent('não acontece nesta tela');
    fireEvent.click(screen.getByRole('button',{name:'O que muda na emissão real?'}));
    expect(screen.queryByRole('region',{name:'Simulação e emissão real'})).toBeNull();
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
