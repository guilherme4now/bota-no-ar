export const CRM_STAGES = { onboarding: 'Integração', active: 'Em atividade', attention: 'Acompanhar', inactive: 'Inativo' } as const;
export const ARCHIVED_MARKER = '[Arquivado]';
export const SCALE_REGIME_HOURS: Record<string, { daily_hours: number; weekly_hours: number }> = {
  '5x2_8h48': { daily_hours: 8.8, weekly_hours: 44 },
  '5x2_8h24': { daily_hours: 8.4, weekly_hours: 42 },
  '5x2_8h': { daily_hours: 8, weekly_hours: 40 },
  '5x2_36h': { daily_hours: 7.2, weekly_hours: 36 },
  'scale_6x1': { daily_hours: 8, weekly_hours: 44 },
  'alternating_6x1_4x3': { daily_hours: 8.4, weekly_hours: 42 },
  'scale_6h': { daily_hours: 6, weekly_hours: 30 },
  'part_time_26h': { daily_hours: 5.2, weekly_hours: 26 },
  'part_time_30h': { daily_hours: 6, weekly_hours: 30 },
  'scale_4x3_36h': { daily_hours: 9, weekly_hours: 36 },
  'scale_12x36': { daily_hours: 12, weekly_hours: 42 },
  'custom': { daily_hours: 8.4, weekly_hours: 42 },
};

export interface CustomContractHours { weekly_hours: number; daily_hours: number }

/** The same input range as the guided setup. These are contract inputs,
 * not authorization to exceed applicable labour rules. */
export function customContractHours(weekly: unknown, daily: unknown): CustomContractHours | null {
  return typeof weekly === 'number' && Number.isFinite(weekly) && weekly >= 4 && weekly <= 60 &&
    typeof daily === 'number' && Number.isFinite(daily) && daily >= 1 && daily <= 24 && daily <= weekly
    ? { weekly_hours: weekly, daily_hours: daily }
    : null;
}

export function customContractNotes(hours: CustomContractHours): string {
  return `[Horas semanais: ${hours.weekly_hours}] [Limite diário: ${hours.daily_hours}]`;
}

export function isArchivedCrmRecord(record?: { notes?: string | null; deleted_at?: string | null } | null): boolean {
  if (!record) return false;
  return Boolean(record.deleted_at) || /\[Arquivado\]/i.test(record.notes || '');
}

export function extractCrmMeta(notes: string) {
  const sectorMatch = notes.match(/\[Setor:\s*([^\]]+)\]/i);
  const regimeMatch = notes.match(/\[Escala:\s*([^\]]+)\]/i);
  const sexMatch = notes.match(/\[Sexo:\s*([FMN])\]/i);
  const weeklyMatch = notes.match(/\[Horas semanais:\s*(\d+(?:[.,]\d+)?)\]/i);
  const dailyMatch = notes.match(/\[Limite di[áa]rio:\s*(\d+(?:[.,]\d+)?)\]/i);
  const customHours = customContractHours(
    weeklyMatch ? Number(weeklyMatch[1]?.replace(',', '.')) : null,
    dailyMatch ? Number(dailyMatch[1]?.replace(',', '.')) : null,
  );
  const archived = /\[Arquivado\]/i.test(notes);
  const clean = notes
    .replace(/\[Setor:\s*[^\]]+\]\s*/gi, '')
    .replace(/\[Escala:\s*[^\]]+\]\s*/gi, '')
    .replace(/\[Sexo:\s*[FMN]\]\s*/gi, '')
    .replace(/\[Horas semanais:[^\]]*\]\s*/gi, '')
    .replace(/\[Limite di[áa]rio:[^\]]*\]\s*/gi, '')
    .replace(/\[Arquivado\]\s*/gi, '')
    .trim();
  return {
    sector: sectorMatch ? sectorMatch[1]?.trim() || '' : '',
    regime: regimeMatch ? regimeMatch[1]?.trim() || '' : '',
    sex: sexMatch && sexMatch[1]?.toUpperCase() !== 'N' ? (sexMatch[1]?.toUpperCase() as 'F' | 'M') : '',
    sexRecorded: Boolean(sexMatch),
    customHours,
    archived,
    cleanNotes: clean,
  };
}

export type EmployeeLifecycleStatus = 'active' | 'inactive' | 'archived';

export function getEmployeeLifecycleStatus(contact: {
  active: boolean;
  scale_crm_records?: { stage?: string; notes?: string | null; deleted_at?: string | null }[];
}): EmployeeLifecycleStatus {
  const record = contact.scale_crm_records?.[0];
  if (isArchivedCrmRecord(record)) return 'archived';
  const stage = record?.stage || (contact.active ? 'active' : 'inactive');
  if (stage === 'inactive' || !contact.active) return 'inactive';
  return 'active';
}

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