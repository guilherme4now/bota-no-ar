import { describe, expect, it } from 'vitest';
import { normalizeAgentText } from '../lib/agent-text';

describe('Agent plain-text answers', () => {
  it('removes remaining asterisks from answers in both channels', () => {
    expect(normalizeAgentText('**Reserva** de *emergência*: R$ 500,00.')).toBe('Reserva de emergência: R$ 500,00.');
  });
  it('removes links, quote and list formatting without losing the text', () => {
    expect(normalizeAgentText('> ## Orientação\n+ [Tesouro](https://example.com/a_b)\n~~garantido~~')).toBe('Orientação\nTesouro (https://example.com/a_b)\ngarantido');
  });
  it('preserves ordinary punctuation, amounts and a URL with underscores', () => {
    expect(normalizeAgentText('R$ 1.234,56; 08h–17h. https://example.com/a_b?q=1')).toBe('R$ 1.234,56; 08h–17h. https://example.com/a_b?q=1');
  });
});