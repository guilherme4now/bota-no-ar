import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { setupAnswersSchema, type SetupAnswers } from '../lib/scale-setup';
import { analyzePlan, makeAssignment, type CoverageRow, type PlanningContext } from '../lib/scale-planning';
import ScaleCoverageMatrix from '../legacy/ScaleCoverageMatrix';
import ScalePlanPreview from '../legacy/ScalePlanPreview';
import ScaleSetupFields from '../legacy/ScaleSetupFields';

const emp1 = '11111111-1111-4111-8111-111111111111';
const shiftDay = '22222222-2222-4222-8222-222222222222';
const shiftNight = '33333333-3333-4333-8333-333333333333';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Onda 3 — Shift x Weekday coverage matrix & manager-grade schedule grid', () => {
  it('supports per-day edits, Copiar Seg→Sex, and Reforçar Fim de Semana (+1) in ScaleCoverageMatrix', () => {
    const shifts: SetupAnswers['shifts'] = [
      { id: shiftDay, name: 'Manhã', sector: 'Loja', start: '08:00', end: '17:00', pause: 60 },
    ];
    const operatingDays = [0, 1, 2, 3, 4, 5, 6];
    let latest: CoverageRow[] = operatingDays.map((day) => ({ day, shift_id: shiftDay, minimum: 1, ideal: 1 }));

    function Harness() {
      const [cov, setCov] = useState<CoverageRow[]>(latest);
      return (
        <ScaleCoverageMatrix
          shifts={shifts}
          operatingDays={operatingDays}
          coverage={cov}
          onChange={(next) => {
            latest = next;
            setCov(next);
          }}
        />
      );
    }

    render(<Harness />);

    // Change Monday minimum to 2 -> ideal automatically stays >= 2
    fireEvent.change(screen.getByLabelText('Mínimo Manhã Segunda-feira'), { target: { value: '2' } });
    expect(latest.find((r) => r.day === 0)).toMatchObject({ minimum: 2, ideal: 2 });
    expect(latest.find((r) => r.day === 1)).toMatchObject({ minimum: 1, ideal: 1 });

    fireEvent.change(screen.getByLabelText('Ideal Manhã Segunda-feira'), { target: { value: '1' } });
    expect(latest.find((r) => r.day === 0)).toMatchObject({ minimum: 2, ideal: 2 });

    // Copy Monday to all weekdays (Mon–Fri) without altering Sat/Sun
    fireEvent.click(screen.getByRole('button', { name: 'Copiar Seg→Sex' }));
    expect(latest.find((r) => r.day === 4)).toMatchObject({ minimum: 2, ideal: 2 });
    expect(latest.find((r) => r.day === 5)).toMatchObject({ minimum: 1, ideal: 1 });

    // Boost weekend (+1) on Sat & Sun only
    fireEvent.click(screen.getByRole('button', { name: 'Reforçar Fim de Semana (+1)' }));
    expect(latest.find((r) => r.day === 5)).toMatchObject({ minimum: 2, ideal: 2 });
    expect(latest.find((r) => r.day === 6)).toMatchObject({ minimum: 2, ideal: 2 });
    expect(latest.find((r) => r.day === 0)).toMatchObject({ minimum: 2, ideal: 2 });
  });

  it('toggles into per-day coverage matrix directly inside Step 3 of ScaleSetupFields', () => {
    const answers = setupAnswersSchema.parse({
      sectors: ['Portaria'],
      operating_days: [0, 1, 2, 3, 4, 5, 6],
      shifts: [{ id: shiftNight, name: 'Portaria Noite', sector: 'Portaria', start: '22:36', end: '05:00', pause: 60 }],
      coverage: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, shift_id: shiftNight, minimum: 1, ideal: 1 })),
    });

    render(
      <ScaleSetupFields
        step={2}
        answers={answers}
        employees={[]}
        onChange={vi.fn()}
        onCrm={vi.fn()}
        onPreference={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Personalizar por dia (Seg–Dom)' }));
    expect(screen.getByLabelText('Mínimo Portaria Noite Domingo')).toBeInTheDocument();
  });

  it('renders shift color legend, employee T/F/h counters, daily coverage tfoot, print labels, and individual WhatsApp copy in ScalePlanPreview', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    const shifts: SetupAnswers['shifts'] = [
      { id: shiftDay, name: 'Manhã', sector: 'Portaria', start: '08:00', end: '17:00', pause: 60 },
      { id: shiftNight, name: 'Portaria Noite', sector: 'Portaria', start: '22:36', end: '05:00', pause: 60 },
    ];
    const answers = setupAnswersSchema.parse({
      sectors: ['Portaria'],
      operating_days: [0, 1, 2, 3, 4],
      shifts,
      coverage: [0, 1, 2, 3, 4].flatMap((day) => [
        { day, shift_id: shiftDay, minimum: 1, ideal: 1 },
        { day, shift_id: shiftNight, minimum: 1, ideal: 1 },
      ]),
      employee_ids: [emp1],
      employee_shifts: { [emp1]: [shiftDay, shiftNight] },
      employees_config: { [emp1]: { sector: 'Portaria', regime: '5x2_8h', daily_hours: 8, weekly_hours: 40 } },
    });

    const ctx: PlanningContext = {
      answers,
      employees: [{ id: emp1, display_name: 'Carlos Porteiro', active: true }],
      existing: [],
      availability: [],
      absences: [],
      timezone: 'America/Sao_Paulo',
      setup_version: 1,
      rules: { daily: 480, weekly: 2400, rest: 660, pause: 60, weeklyRest: 1440, restDay: 'flexible' },
    };

    const assignments = [
      makeAssignment(emp1, shifts[0]!, '2026-11-23', ctx.timezone),
      makeAssignment(emp1, shifts[0]!, '2026-11-24', ctx.timezone),
      makeAssignment(emp1, shifts[0]!, '2026-11-25', ctx.timezone),
      makeAssignment(emp1, shifts[0]!, '2026-11-26', ctx.timezone),
      makeAssignment(emp1, shifts[1]!, '2026-11-27', ctx.timezone),
    ];
    const summary = analyzePlan(assignments, '2026-11-23', ctx);

    const { rerender } = render(
      <ScalePlanPreview
        summary={summary}
        context={ctx}
        monday="2026-11-23"
        locked={false}
        published={false}
        onChange={vi.fn()}
      />,
    );

    // Legend with day + night shift
    const legend = screen.getByLabelText('Legenda de turnos');
    expect(within(legend).getByText(/Manhã \(08:00–17:00\)/)).toBeInTheDocument();
    expect(within(legend).getByText(/Portaria Noite \(22:36–05:00\)/)).toBeInTheDocument();

    // Employee counter (5T · 2F · 38.2h CLT: 4x8h + 1x6h10m CLT)
    expect(screen.getAllByText(/5T · 2F/).length).toBeGreaterThan(0);

    // Coverage footer shows both met (1/1) and shortfall (0/1)
    const tfoot = screen.getByLabelText('Cobertura por dia e turno');
    const morningRow = within(tfoot).getByRole('rowheader', { name: /Manhã/ }).closest('tr')!;
    const nightRow = within(tfoot).getByRole('rowheader', { name: /Portaria Noite/ }).closest('tr')!;
    expect(within(morningRow).getAllByLabelText(/1 escalado\(s\), mínimo 1/).length).toBe(4);
    expect(within(nightRow).getAllByRole('button', {name:/Sugerir cobertura para Portaria Noite/}).length).toBe(4);
    expect(within(nightRow).getByLabelText(/1 escalado\(s\), mínimo 1/)).toBeInTheDocument();

    // Night shift cell uses indigo night styling
    const fridaySelect = screen.getByLabelText('Carlos Porteiro em 2026-11-27');
    expect(fridaySelect.className).toContain('indigo');

    // Individual WhatsApp copy button copies Carlos's schedule
    const copyBtns = screen.getAllByLabelText('Copiar escala de Carlos Porteiro');
    fireEvent.click(copyBtns[0]!);
    expect(writeText).toHaveBeenCalledTimes(1);
    const copiedText = String(writeText.mock.calls[0]?.[0] ?? '');
    expect(copiedText).toContain('Olá Carlos Porteiro!');
    expect(copiedText).toContain('Portaria Noite (22:36–05:00)');
    expect(copiedText).toContain('Folga');
    expect(copiedText).toContain('PRÉVIA NÃO PUBLICADA');

    const absenceContext = {...ctx, absences: [{
      requester_employee_id: emp1, request_type: 'time_off',
      requested_starts_at: '2026-11-23T03:00:00Z', requested_ends_at: '2026-11-24T03:00:00Z',
    }]};
    const withAbsence = analyzePlan(assignments.slice(1), '2026-11-23', absenceContext);
    rerender(<ScalePlanPreview summary={withAbsence} context={absenceContext} monday="2026-11-23" locked={false} published={false} onChange={vi.fn()} />);
    expect(screen.getAllByText(/4T · 2F · 1 ausência/).length).toBeGreaterThan(0);
    const dayFields = screen.getAllByLabelText('Carlos Porteiro em 2026-11-23');
    expect(dayFields.every(el => (el as HTMLSelectElement).disabled)).toBe(true);
    fireEvent.click(screen.getAllByLabelText('Copiar escala de Carlos Porteiro')[0]!);
    expect(writeText.mock.calls[1]?.[0]).toContain('23/11: Ausência aprovada');

    rerender(<ScalePlanPreview summary={summary} context={ctx} monday="2026-11-23" datesOverride={['2026-11-24', '2026-11-25']} isMonthly monthLabel="Novembro de 2026" locked={true} published={true} onChange={vi.fn()} />);
    expect(screen.getAllByText(/2T · 0F · 16h/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getAllByLabelText('Copiar escala de Carlos Porteiro')[0]!);
    const publishedCopy = String(writeText.mock.calls[2]?.[0] ?? '');
    expect(publishedCopy).toContain('ESCALA PUBLICADA');
    expect(publishedCopy).not.toContain('23/11');

  });
});

