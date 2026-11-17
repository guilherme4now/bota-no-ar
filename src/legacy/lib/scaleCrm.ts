export const CRM_STAGES = { onboarding: 'Integração', active: 'Em atividade', attention: 'Acompanhar', inactive: 'Inativo' } as const;
export function normalizeEmployeePhone(value: string): string | null {
  const digits = value.replace(/\D/g, '');
  if (!digits) return null;
  const phone = digits.length === 10 || digits.length === 11 ? `55${digits}` : digits;
  if (!/^[1-9][0-9]{9,14}$/.test(phone)) throw new Error('Informe um WhatsApp válido com DDD e código do país.');
  return phone;
}
export function canManageScale(role: string | undefined): boolean {
  return role === 'owner' || role === 'admin' || role === 'manager';
}
export const SCALE_AGENT_PRESENTATION: Record<string, { name: string; description: string }> = {
  'customer-service': { name: 'Atendimento à Equipe', description: 'Dúvidas dos funcionários sobre turnos, folgas e rotina da empresa.' },
  'support-support-responder': { name: 'Gestor de Solicitações', description: 'Organiza pedidos de troca, ausência e ajustes para análise do gestor.' },
  'specialized-whatsapp-assistant': { name: 'Assistente WhatsApp da Equipe', description: 'Comunicação interna pelo número conectado ao Escala e acompanhamento de funcionários.' },
};