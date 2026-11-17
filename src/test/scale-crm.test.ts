import { describe, it, expect } from 'vitest';
import { normalizeEmployeePhone, canManageScale, CRM_STAGES } from '../legacy/lib/scaleCrm';
describe('Employee CRM rules', () => {
  it('identifies a Brazilian employee number with DDD', () => { expect(normalizeEmployeePhone('(11) 98888-7777')).toBe('5511988887777'); });
  it('rejects invalid employee numbers', () => { expect(() => normalizeEmployeePhone('123')).toThrow(); });
  it('allows managers to organize the employee CRM', () => { expect(canManageScale('manager')).toBe(true); });
  it('does not let employees manage team records', () => { expect(canManageScale('employee')).toBe(false); });
  it('includes a follow-up stage for employees', () => { expect(CRM_STAGES.attention).toBe('Acompanhar'); });
});