import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ScaleSetupFields, { type SetupEmployee } from '@/legacy/ScaleSetupFields';
import { setupAnswersSchema, type SetupAnswers } from '@/lib/scale-setup';

describe('UI Escala 5x2 — inativados fora de novas escalas e toggle 24h por setor', () => {
  it('oculta funcionários inativados na etapa de equipe/preferências e seleciona apenas ativos', () => {
    const onChange = vi.fn();
    const answers: SetupAnswers = setupAnswersSchema.parse({
      sectors: ['Operacional'],
      shifts: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          name: 'Operacional 08h–17h',
          sector: 'Operacional',
          start: '08:00',
          end: '17:00',
          pause: 60,
        },
      ],
      employee_ids: [],
    });

    const employees: SetupEmployee[] = [
      { id: '22222222-2222-4222-8222-222222222221', display_name: 'Maria Ativa', phone: '', job_title: 'Operadora', active: true },
      { id: '22222222-2222-4222-8222-222222222222', display_name: 'Carlos Inativo', phone: '', job_title: 'Operador', active: false },
    ];

    render(
      <ScaleSetupFields
        step={3}
        answers={answers}
        employees={employees}
        onChange={onChange}
        onCrm={vi.fn()}
        onPreference={vi.fn()}
      />,
    );

    expect(screen.getByText('Maria Ativa')).toBeTruthy();
    expect(screen.queryByText('Carlos Inativo')).toBeNull();
    expect(screen.getByText(/1 colaborador\(es\) inativado\(s\) preservado\(s\) no histórico/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Todos ativos' }));
    expect(onChange).toHaveBeenCalledTimes(1);
    const updated = onChange.mock.calls[0]?.[0] as SetupAnswers;
    expect(updated.employee_ids).toEqual(['22222222-2222-4222-8222-222222222221']);
  });

  it('permite ativar/desativar modo 24h apenas no setor selecionado sem afetar outro setor', () => {
    const onChange = vi.fn();
    const answers: SetupAnswers = setupAnswersSchema.parse({
      operating_days: [0, 1, 2, 3, 4, 5, 6],
      opening_time: '08:00',
      closing_time: '17:00',
      sectors: ['Operacional', 'Portaria'],
      shifts: [],
      coverage: [],
    });

    render(
      <ScaleSetupFields
        step={2}
        answers={answers}
        employees={[]}
        onChange={onChange}
        onCrm={vi.fn()}
        onPreference={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByText('Horários diferentes por setor (opcional)'));
    const portaria24h = screen.getByLabelText('Setor Portaria funciona 24 horas') as HTMLInputElement;
    const operacional24h = screen.getByLabelText('Setor Operacional funciona 24 horas') as HTMLInputElement;

    expect(portaria24h.checked).toBe(false);
    expect(operacional24h.checked).toBe(false);

    fireEvent.click(portaria24h);
    expect(onChange).toHaveBeenCalledTimes(1);
    const updated = onChange.mock.calls[0]?.[0] as SetupAnswers;
    const portariaRows = updated.sector_schedules['Portaria'] || [];
    expect(portariaRows.length).toBe(7);
    expect(portariaRows.every((d) => d.enabled && d.intervals[0]?.start === '00:00' && d.intervals[0]?.end === '24:00')).toBe(
      true,
    );
    // Operacional não foi alterado para 24h
    expect(updated.sector_schedules['Operacional']).toBeUndefined();
  });
});
