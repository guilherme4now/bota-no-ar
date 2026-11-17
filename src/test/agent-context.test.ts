import { describe, expect, it } from 'vitest';
import { relationRows } from '../lib/agent-context';
describe('Scale context relations', () => {
  it('accepts a single member unit without crashing the agent', () => {
    expect(relationRows({ name: 'Principal' }).map(unit => unit.name)).toEqual(['Principal']);
  });
  it('accepts multiple units and missing relations', () => {
    expect(relationRows([{ name: 'A' }, { name: 'B' }])).toHaveLength(2);
    expect(relationRows(null)).toEqual([]);
  });
});