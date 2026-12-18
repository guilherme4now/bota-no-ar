import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { formatInTimeZone } from 'date-fns-tz';
import { createScaleDemoContext } from '../lib/scale-demo';
import { generateMonthlyPlan } from '../lib/scale-monthly';
import ScalePlanningTab from '../legacy/ScalePlanningTab';

vi.mock('../legacy/lib/api', () => ({ apiFetch: vi.fn(() => { throw new Error('A prévia não deve chamar a API'); }) }));
vi.mock('../legacy/ScaleCctImporter', () => ({ ScaleCctImporter: () => null }));
vi.mock('../lib/scale-monthly-client', () => ({
  calculateMonthlyInWorker: vi.fn(async (month: string, context: ReturnType<typeof createScaleDemoContext>, variation: number, _signal: AbortSignal, progress: (week: number, total: number) => void) =>
    generateMonthlyPlan(month, context, variation, progress)),
}));

afterEach(cleanup);
describe('Geração mensal e teste sem publicação', () => {
  it('gera dezembro com os dois horários, intervalos, 5 dias de trabalho e 2 folgas por semana', () => {
    const context = createScaleDemoContext();
    const progress = vi.fn();
    const result = generateMonthlyPlan('2026-12', context, 0, progress);
    expect(result.dates).toHaveLength(31);
    expect(result.overallCoveragePercent).toBe(100);
    expect(result.issues).toEqual([]);
    expect(progress).toHaveBeenCalledTimes(result.mondays.length);
    for (const week of Object.values(result.weeklySummaries)) {
      for (const employee of context.employees) {
        const rows = week.assignments.filter(a => a.employee_id === employee.id);
        expect(new Set(rows.map(a => a.date)).size).toBe(5);
        expect(rows.every(a => a.break_minutes === 60)).toBe(true);
        const shift = context.answers.shifts.find(sh => sh.id === rows[0]?.shift_id)!;
        expect(rows.every(a => formatInTimeZone(a.starts_at, context.timezone, 'HH:mm') === shift.start &&
          formatInTimeZone(a.ends_at, context.timezone, 'HH:mm') === shift.end)).toBe(true);
      }
    }
  });
  it('aciona o botão verde e exibe a proposta da equipe sem confirmar publicação', async () => {
    const context = createScaleDemoContext();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    client.setQueryData(['scale-planning', 'company-test', 'unit-test'], { context, plans: [] });
    const published = vi.fn();
    render(<QueryClientProvider client={client}><ScalePlanningTab companyId="company-test" unitId="unit-test" onPublished={published} /></QueryClientProvider>);
    fireEvent.click(screen.getByRole('button', { name: /Gerar Escala 5x2 de/ }));
    expect(await screen.findByRole('button', { name: 'Salvar Proposta' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Publicar Escala' })).toBeTruthy();
    expect(published).not.toHaveBeenCalled();
    client.clear();
  });
  it('permite testar pelo botão com dados fictícios sem mostrar controles de publicação', async () => {
    const context = createScaleDemoContext();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    client.setQueryData(['scale-planning', 'company-test', 'unit-test'], { context, plans: [] });
    const published = vi.fn();
    render(<QueryClientProvider client={client}><ScalePlanningTab companyId="company-test" unitId="unit-test" onPublished={published} /></QueryClientProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Testar com equipe fictícia' }));
    expect(await screen.findByRole('region', { name: 'Escala de teste' })).toBeTruthy();
    expect(screen.getAllByText('08:00–17:24 · 60 min intervalo').length).toBeGreaterThan(0);
    expect(screen.getAllByText('12:00–21:24 · 60 min intervalo').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Folga').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Publicar Escala' })).toBeNull();
    expect(published).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Fechar teste' }));
    expect(screen.queryByRole('region', { name: 'Escala de teste' })).toBeNull();
    client.clear();
  });
});
