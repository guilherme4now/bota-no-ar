import { describe, expect, it } from 'vitest';
import { isSimpleScaleGreeting, scaleEmployeeIntroduction } from '@/server/edge/shared/scale-conversation';
describe('scale conversation', () => {
  it('identifies only greetings and never intercepts operational requests', () => {
    for(const greeting of ['Oi!','Opa, tudo bem?','Bom dia','Olá']) expect(isSimpleScaleGreeting(greeting)).toBe(true);
    for(const request of ['Oi, preciso trocar sexta','Bom dia, qual meu turno?','CONFIRMO','PARAR','IBS e CBS']) expect(isSimpleScaleGreeting(request)).toBe(false);
  });
  it('does not claim to be human, invent names or apply changes', () => {
    const intro = scaleEmployeeIntroduction(null,null);
    expect(intro).toContain('assistente virtual');
    expect(intro).toContain('O gestor aprova');
    expect(intro).not.toContain('null');
    expect(scaleEmployeeIntroduction('Ana','Bar do Sol',true)).not.toContain('Bar do Sol');
  });
});
