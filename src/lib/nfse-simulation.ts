import { formatCentsBRL, parseNfseWhatsappMessage, type ParsedNfseMessage } from './nfse-whatsapp-parser';

export type SimulationPreview = {
  id: string; fingerprint: string; valueCents: number; name: string;
  description: string; service: string; status: 'confirmed' | 'cancelled';
};
export type SimulationState = {
  messages: { id: number; sender: 'user' | 'agent'; text: string }[];
  pending: ParsedNfseMessage | null;
  previews: SimulationPreview[];
};
export type SimulationAction = { type: 'message'; text: string } | { type: 'confirm' } |
  { type: 'discard' } | { type: 'edit' } | { type: 'cancel'; id: string } | { type: 'reset' };

export function newSimulation(): SimulationState {
  return { messages: [{ id: 1, sender: 'agent', text: 'Olá! Vamos simular uma nota de serviço. Escolha um exemplo ou informe o cliente fictício, valor e serviço. Não precisa de CNPJ, certificado ou dados reais.' }], pending: null, previews: [] };
}

const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');
function fingerprint(parsed: ParsedNfseMessage) {
  return JSON.stringify([parsed.valueCents, normalize(parsed.takerName || ''), parsed.suggestedService.code, normalize(parsed.description || '')]);
}
function append(state: SimulationState, user: string | null, agent: string, updates: Partial<SimulationState> = {}): SimulationState {
  const base = state.messages.at(-1)?.id ?? 0;
  return { ...state, ...updates, messages: [...state.messages, ...(user ? [{ id: base + 1, sender: 'user' as const, text: user }] : []), { id: base + (user ? 2 : 1), sender: 'agent' as const, text: agent }].slice(-80) };
}

export function simulationReducer(state: SimulationState, action: SimulationAction): SimulationState {
  if (action.type === 'reset') return newSimulation();
  if (action.type === 'edit') return state.pending ? append(state, null, 'Edite o pedido e envie novamente para revisar os dados.', { pending: null }) : state;
  if (action.type === 'discard' && !state.pending) return append(state, null, 'Não há uma prévia aguardando revisão.');
  if (action.type === 'discard') return append(state, 'Cancelar', 'Prévia descartada. Nenhum documento foi emitido.', { pending: null });
  if (action.type === 'cancel') {
    const preview = state.previews.find(p => p.id === action.id);
    if (!preview || preview.status !== 'confirmed') return state;
    return append(state, null, preview.id + ' cancelada na simulação. Não foi enviado evento ao governo.', {
      previews: state.previews.map(p => p.id === action.id ? { ...p, status: 'cancelled' } : p),
    });
  }
  if (action.type === 'confirm') {
    const parsed = state.pending;
    if (!parsed?.readyToConfirm || !parsed.valueCents) return state;
    const key = fingerprint(parsed);
    const existing = state.previews.find(p => p.fingerprint === key);
    if (existing) return append(state, 'Confirmar teste', 'Já existe a prévia ' + existing.id + '. Nenhuma duplicata criada.', { pending: null });
    if (state.previews.length >= 30) return append(state, null, 'Limite de 30 testes por sessão. Limpe o simulador para continuar.', { pending: null });
    const preview: SimulationPreview = {
      id: 'TESTE-' + String(state.previews.length + 1).padStart(3, '0'),
      fingerprint: key, valueCents: parsed.valueCents, name: parsed.takerName || 'Cliente fictício',
      description: parsed.description || '', service: parsed.suggestedService.code, status: 'confirmed',
    };
    return append(state, 'Confirmar teste', preview.id + ' concluída. SIMULAÇÃO — SEM VALOR FISCAL. Nenhuma nota foi emitida.', {
      pending: null, previews: [preview, ...state.previews],
    });
  }
  const input = action.text.trim().slice(0, 1500);
  if (!input) return state;
  if (/^confirm(?:ar|o)(?:\s+(?:teste|nota|nf|nfse))?[.!]?$/i.test(input)) {
    return state.pending ? simulationReducer(state, { type: 'confirm' }) :
      append(state, input, 'Não há uma proposta aguardando confirmação. Envie o valor e o serviço primeiro.');
  }
  if (/^cancel(?:ar|o)[.!]?$/i.test(input)) return simulationReducer(state, { type: 'discard' });
  const parsed = parseNfseWhatsappMessage(input);
  // Demo never resolves actual client records and never retains tax identifiers.
  if (parsed.takerTaxId || /\b(?:\d{11}|\d{14})\b/.test(input) || /\b[A-Z0-9]{2}\.[A-Z0-9]{3}\.[A-Z0-9]{3}\/[A-Z0-9]{4}-\d{2}\b/i.test(input) || /\b(?:cpf|cnpj)\s*[:#-]?\s*[\dA-Z./-]*\d/i.test(input))
    return append(state, null, 'Não informe CPF/CNPJ reais na simulação. Use somente nome fictício, valor e serviço.', { pending: null });
  if (!parsed.readyToConfirm) return append(state, input, 'Para concluir a prévia, envie uma mensagem completa com: ' + parsed.missingFields.join('; ') + '.', { pending: null });
  const existing = state.previews.find(p => p.fingerprint === fingerprint(parsed));
  if (existing) return append(state, input, 'Já existe a prévia ' + existing.id + ' para este teste. Não criei uma duplicata.', { pending: null });
  return append(state, input, 'Confira a prévia de ' + formatCentsBRL(parsed.valueCents!) + ' antes de confirmar.', { pending: parsed });
}
