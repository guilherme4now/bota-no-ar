import { describe, it, expect } from 'vitest';
import { normalizeEmployeePhone, canManageScale, CRM_STAGES } from '../legacy/lib/scaleCrm';
import { handleScaleCrm } from '../server/edge/shared/scale-crm';
import type { SupabaseClient } from '@supabase/supabase-js';
describe('Employee CRM rules', () => {
  it('identifies a Brazilian employee number with DDD', () => { expect(normalizeEmployeePhone('(11) 98888-7777')).toBe('5511988887777'); });
  it('rejects invalid employee numbers', () => { expect(() => normalizeEmployeePhone('123')).toThrow(); });
  it('allows managers to organize the employee CRM', () => { expect(canManageScale('manager')).toBe(true); });
  it('does not let employees manage team records', () => { expect(canManageScale('employee')).toBe(false); });
  it('includes a follow-up stage for employees', () => { expect(CRM_STAGES.attention).toBe('Acompanhar'); });
  it('rejects changes before explicit confirmation', async () => {
    const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => ({ data: { role: 'manager', id: 'unit' } }) };
    const client = { from: () => chain, rpc: (name: string) => { if (name === 'has_company_access') return Promise.resolve({ data: true }); throw new Error('Write must not run'); } } as unknown as SupabaseClient;
    const response = await handleScaleCrm(new Request('https://app.test/scale/crm', { method: 'POST', body: JSON.stringify({ company_id: '8c646931-a7a3-49a0-b102-23b04e2ccbb0', unit_id: '8c646931-a7a3-49a0-b102-23b04e2ccbb0', confirmed: false }) }), client, 'manager');
    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe('Confirme o resumo antes de salvar.');
  });
});