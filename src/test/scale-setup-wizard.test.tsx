import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { setupAnswersSchema, type SetupAnswers } from '../lib/scale-setup';
import ScaleSetupFields, { employeeConfigFromCrm, type SetupEmployee } from '../legacy/ScaleSetupFields';
import ScaleSetupWizard, { buildInitialAnswers } from '../legacy/ScaleSetupWizard';
import { loadOnboardingProgress, saveOnboardingProgress, readLatestScaleOnboardingSeed } from '../lib/onboarding/onboarding-modules';

const mockApiFetch = vi.fn();
vi.mock('../legacy/lib/api', () => ({
  apiFetch: (...args: unknown[]) => mockApiFetch(...args),
}));

const companyId = '11111111-1111-4111-8111-111111111111';
const unitId = '22222222-2222-4222-8222-222222222222';
const empId = '33333333-3333-4333-8333-333333333333';
const shift1 = '44444444-4444-4444-8444-444444444444';
const shift2 = '55555555-5555-4555-8555-555555555555';
const shift3 = '66666666-6666-4666-8666-666666666666';

const sampleEmployees: SetupEmployee[] = [
  { id: empId, display_name: 'Carlos Porteiro', job_title: 'Porteiro', active: true, phone: null, sector: 'Portaria' },
];

function buildSampleAnswers(): SetupAnswers {
  return setupAnswersSchema.parse({
    model: '5x2',
    sectors: ['Portaria', 'Recepção'],
    jobs: ['Porteiro'],
    operating_days: [0, 1, 2, 3, 4],
    shifts: [
      { id: shift1, name: 'Portaria Noite', sector: 'Portaria', start: '22:36', end: '05:00', pause: 60 },
      { id: shift2, name: 'Portaria Manhã', sector: 'Portaria', start: '07:00', end: '16:00', pause: 60 },
      { id: shift3, name: 'Recepção Tarde', sector: 'Recepção', start: '13:00', end: '22:00', pause: 60 },
    ],
    coverage: [0, 1, 2, 3, 4].flatMap((day) => [
      { day, shift_id: shift1, minimum: 1, ideal: 1 },
      { day, shift_id: shift2, minimum: 1, ideal: 1 },
      { day, shift_id: shift3, minimum: 1, ideal: 1 },
    ]),
    employee_ids: [empId],
    employee_shifts: { [empId]: [shift1] },
    employees_config: { [empId]: { sector: 'Portaria', regime: '5x2_8h', daily_hours: 8, weekly_hours: 40 } },
  });
}

afterEach(() => {
  cleanup();
  mockApiFetch.mockReset();
});

describe('ScaleSetupFields — night shift CLT display and Step 4 multi-shift assignment', () => {
  it('shows clock duration and CLT Art. 73 §1º reduced night hour for Portaria 22:36–05:00', () => {
    const answers = buildSampleAnswers();
    render(
      <ScaleSetupFields
        step={2}
        answers={answers}
        employees={sampleEmployees}
        onChange={vi.fn()}
        onCrm={vi.fn()}
        onPreference={vi.fn()}
      />,
    );

    expect(screen.getByText(/5h 24min no relógio/)).toBeInTheDocument();
    expect(screen.getByText(/6h 10min equiv\. CLT Art\. 73 §1º \(52m30s\)/)).toBeInTheDocument();
  });

  it('allows choosing primary shift, toggling multi-shift (Não/Sim), adding 2º and 3º shifts, and collapsing back to single shift', () => {
    let latest = buildSampleAnswers();
    function Harness() {
      const [answers, setAnswers] = useState(latest);
      return (
        <ScaleSetupFields
          step={3}
          answers={answers}
          employees={sampleEmployees}
          onChange={(next) => {
            latest = next;
            setAnswers(next);
          }}
          onCrm={vi.fn()}
          onPreference={vi.fn()}
        />
      );
    }

    render(<Harness />);

    const primarySelect = screen.getByLabelText('Turno principal de Carlos Porteiro');
    expect(primarySelect).toHaveValue(shift1);
    expect(screen.getByText('Trabalha em mais de um turno?')).toBeInTheDocument();
    expect(screen.queryByLabelText('2º turno de Carlos Porteiro')).not.toBeInTheDocument();

    // Toggle "Sim" -> opens 2º turno and updates employee_shifts
    fireEvent.click(screen.getByRole('button', { name: 'Sim' }));
    expect(screen.getByLabelText('2º turno de Carlos Porteiro')).toHaveValue(shift2);
    expect(latest.employee_shifts[empId]).toEqual([shift1, shift2]);

    // Click "+ Adicionar outro turno" -> opens 3º turno
    fireEvent.click(screen.getByRole('button', { name: '+ Adicionar outro turno' }));
    expect(screen.getByLabelText('3º turno de Carlos Porteiro')).toHaveValue(shift3);
    expect(latest.employee_shifts[empId]).toEqual([shift1, shift2, shift3]);

    // Change primary shift to shift2 -> swaps with 2º turno without duplicates
    fireEvent.change(primarySelect, { target: { value: shift2 } });
    expect(latest.employee_shifts[empId]).toEqual([shift2, shift1, shift3]);

    // Toggle "Não" -> collapses back to primary shift only
    fireEvent.click(screen.getByRole('button', { name: 'Não' }));
    expect(screen.queryByLabelText('2º turno de Carlos Porteiro')).not.toBeInTheDocument();
    expect(latest.employee_shifts[empId]).toEqual([shift2]);
  });
});

describe('ScaleSetupWizard — Step 4 to Step 5 navigation, top 5-step bar, and sticky footer', () => {
  function setupApiMocks(initialStep: number) {
    const savedBodies: Array<{ step?: number; confirmed?: boolean }> = [];
    let version = 1;
    mockApiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path.startsWith('/scale/setup') && (!init?.method || init.method === 'GET')) {
        return new Response(
          JSON.stringify({
            data: {
              id: '99999999-9999-4999-8999-999999999999',
              company_id: companyId,
              unit_id: unitId,
              status: 'draft',
              step: initialStep,
              version,
              answers: buildSampleAnswers(),
            },
          }),
          { status: 200 },
        );
      }
      if (path.startsWith('/scale/crm')) {
        return new Response(JSON.stringify({ data: sampleEmployees }), { status: 200 });
      }
      if (path === '/scale/setup' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as { step?: number; confirmed?: boolean };
        savedBodies.push(body);
        version += 1;
        return new Response(JSON.stringify({ data: { version } }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: 'Unexpected path' }), { status: 404 });
    });
    return savedBodies;
  }

  it('saves step=4 when moving from Step 4 to Step 5 via sticky footer button and confirms with step=4', async () => {
    const savedBodies = setupApiMocks(3);
    const onComplete = vi.fn();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={qc}>
        <ScaleSetupWizard
          companyId={companyId}
          unitId={unitId}
          companyName="Condomínio Central"
          onClose={vi.fn()}
          onComplete={onComplete}
        />
      </QueryClientProvider>,
    );

    // Top 5-step clickable bar is visible
    const nav = await screen.findByRole('navigation', { name: 'Etapas da configuração' });
    expect(nav.querySelectorAll('button')).toHaveLength(5);
    expect(screen.getByText('Etapa 4 de 5 — Equipe e Preferências')).toBeInTheDocument();

    // Footer is sticky and shows "Revisar configuração"
    const nextBtn = screen.getByRole('button', { name: 'Revisar configuração' });
    expect(nextBtn.closest('footer')?.className).toContain('sticky');

    fireEvent.click(nextBtn);

    await waitFor(() => {
      expect(screen.getByText('Etapa 5 de 5 — Revisar e Gerar')).toBeInTheDocument();
    });
    expect(savedBodies[0]?.step).toBe(4);
    expect(savedBodies[0]?.confirmed).toBe(false);

    // Step 5 sticky footer button says "Ir para o planejamento"
    const confirmBtn = screen.getByRole('button', { name: 'Ir para o planejamento' });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(onComplete).toHaveBeenCalledTimes(1);
    });
    expect(savedBodies[1]?.step).toBe(4);
    expect(savedBodies[1]?.confirmed).toBe(true);
  });

  it('opens directly on Step 5 when draft has step=4 and lets user jump across steps via top bar', async () => {
    const savedBodies = setupApiMocks(4);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={qc}>
        <ScaleSetupWizard
          companyId={companyId}
          unitId={unitId}
          companyName="Condomínio Central"
          onClose={vi.fn()}
          onComplete={vi.fn()}
        />
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Etapa 5 de 5 — Revisar e Gerar')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ir para o planejamento' })).toBeInTheDocument();

    // Jump directly to Step 3 via top bar
    fireEvent.click(screen.getByRole('button', { name: /Setores, Turnos e Cobertura/ }));
    await waitFor(() => {
      expect(screen.getByText('Etapa 3 de 5 — Setores, Turnos e Cobertura')).toBeInTheDocument();
    });
    expect(savedBodies[0]?.step).toBe(2);
  });

  it('shows feasibility diagnostic on Step 5 when minimum coverage exceeds team capacity', async () => {
    setupApiMocks(4);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={qc}>
        <ScaleSetupWizard
          companyId={companyId}
          unitId={unitId}
          companyName="Condomínio Central"
          onClose={vi.fn()}
          onComplete={vi.fn()}
        />
      </QueryClientProvider>,
    );

    expect(await screen.findByText('O que precisamos ajustar')).toBeInTheDocument();
    expect(screen.getByText(/Turnos necessários: 15\/sem · Capacidade: 5\/sem/)).toBeInTheDocument();
  });
});

describe('Onda 1 UX guards in ScaleSetupFields', () => {
  it('asks for confirmation before overwriting existing sectors/shifts when picking another segment in Step 1', () => {
    const onChange = vi.fn();
    render(
      <ScaleSetupFields
        step={0}
        answers={buildSampleAnswers()}
        employees={sampleEmployees}
        onChange={onChange}
        onCrm={vi.fn()}
        onPreference={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Padaria/ }));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByText(/substituirá os 2 setor\(es\) e 3 turno\(s\) configurados atualmente/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Manter minha configuração atual' }));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByText(/substituirá os 2 setor/i)).not.toBeInTheDocument();
  });

  it('shows immediate CLT Art. 71 warning in Step 3 when draft shift >6h has break <60min', () => {
    render(
      <ScaleSetupFields
        step={2}
        answers={buildSampleAnswers()}
        employees={sampleEmployees}
        onChange={vi.fn()}
        onCrm={vi.fn()}
        onPreference={vi.fn()}
      />,
    );

    const pauseInput = screen.getByPlaceholderText('60');
    fireEvent.change(pauseInput, { target: { value: '30' } });
    expect(screen.getByText(/Atenção \(CLT Art\. 71\): jornadas acima de 6h líquidas exigem no mínimo 60 min/i)).toBeInTheDocument();
  });

  it('allows setting approved fixed rest days directly in Step 4 when rest_mode is fixed', () => {
    let latest: SetupAnswers = { ...buildSampleAnswers(), rest_mode: 'fixed' };
    function Harness() {
      const [answers, setAnswers] = useState<SetupAnswers>(latest);
      return (
        <ScaleSetupFields
          step={3}
          answers={answers}
          employees={sampleEmployees}
          onChange={(next) => {
            latest = next;
            setAnswers(next);
          }}
          onCrm={vi.fn()}
          onPreference={vi.fn()}
        />
      );
    }

    render(<Harness />);

    expect(screen.getByText('Folgas fixas aprovadas (escolha 2 dias):')).toBeInTheDocument();
    expect(screen.getByText('0/2 pendente')).toBeInTheDocument();

    const group = screen.getByRole('group', { name: 'Folgas fixas de Carlos Porteiro' });
    fireEvent.click(group.querySelectorAll('button')[5]!); // Sáb
    fireEvent.click(group.querySelectorAll('button')[6]!); // Dom

    expect(screen.getByText('2/2 definida(s)')).toBeInTheDocument();
    expect(latest.fixed_rest_days[empId]).toEqual([5, 6]);
  });

  it('opens inline shift editor directly inside the clicked shift card and saves changes', () => {
    let latest: SetupAnswers = buildSampleAnswers();
    function Harness() {
      const [answers, setAnswers] = useState<SetupAnswers>(latest);
      return (
        <ScaleSetupFields
          step={2}
          answers={answers}
          employees={sampleEmployees}
          onChange={(next) => {
            latest = next;
            setAnswers(next);
          }}
          onCrm={vi.fn()}
          onPreference={vi.fn()}
        />
      );
    }

    render(<Harness />);

    const editBtn = screen.getByRole('button', { name: 'Editar turno Portaria Manhã' });
    fireEvent.click(editBtn);

    const inlineEditor = screen.getByLabelText('Editando turno Portaria Manhã');
    const nameInput = inlineEditor.querySelector('input[maxlength="80"]') as HTMLInputElement;
    const timeInputs = inlineEditor.querySelectorAll('input[type="time"]');
    expect(nameInput.value).toBe('Portaria Manhã');
    fireEvent.change(nameInput, { target: { value: 'Portaria Dia' } });
    fireEvent.change(timeInputs[0]!, { target: { value: '07:00' } });
    fireEvent.change(timeInputs[1]!, { target: { value: '19:00' } });

    fireEvent.click(screen.getByRole('button', { name: /Salvar alterações do turno/i }));

    expect(screen.queryByLabelText('Editando turno Portaria Manhã')).not.toBeInTheDocument();
    const updated = latest.shifts.find((s) => s.id === shift2);
    expect(updated).toMatchObject({ name: 'Portaria Dia', start: '07:00', end: '19:00' });
  });
});

describe('Configuração simplificada da escala', () => {
  it('não reduz a cobertura mínima quando o ideal é diminuído', () => {
    const answers = buildSampleAnswers();
    answers.coverage = answers.coverage.map(c => ({...c, minimum: 2, ideal: 3}));
    const onChange = vi.fn();
    render(<ScaleSetupFields step={2} answers={answers} employees={sampleEmployees} onChange={onChange} onCrm={vi.fn()} onPreference={vi.fn()} />);
    fireEvent.change(screen.getAllByLabelText('Ideal/dia')[0]!, {target: {value: '1'}});
    expect(onChange).toHaveBeenCalled();
    const next = onChange.mock.calls.at(-1)?.[0] as SetupAnswers;
    expect(next.coverage.filter(c => c.shift_id === shift1).every(c => c.minimum === 2 && c.ideal >= 2)).toBe(true);
  });
});


it('preserva o contrato individual de 40h e não amplia um turno automaticamente ao mudar a unidade para 42h',()=>{
  const answers=buildSampleAnswers();
  answers.daily_minutes=480;answers.weekly_minutes=2400;
  const onChange=vi.fn();
  render(<ScaleSetupFields step={1} answers={answers} employees={sampleEmployees} onChange={onChange} onCrm={vi.fn()} onPreference={vi.fn()}/>);
  fireEvent.click(screen.getByRole('button',{name:/42h\/sem.*8h 24min\/dia/}));
  expect(onChange).toHaveBeenCalledWith(expect.objectContaining({daily_minutes:504,weekly_minutes:2520,employees_config:answers.employees_config,shifts:answers.shifts}));
});


describe('Isolamento dos modelos por unidade', () => {
  it('não importa o exemplo de padaria do onboarding da empresa para uma nova unidade', () => {
    const user = 'gestor';
    const progress = loadOnboardingProgress(user, 'scale', { companyId });
    progress.completed = true;
    progress.answers.segmentId = 'padaria';
    saveOnboardingProgress(user, progress, companyId);
    try {
      expect(readLatestScaleOnboardingSeed(companyId, user)?.segmentId).toBe('padaria');
      const initial = buildInitialAnswers(null);
      expect(initial.sectors).toEqual([]);
      expect(initial.shifts).toEqual([]);
      expect(initial.weekly_minutes).toBe(2520);
      const saved = buildSampleAnswers();
      expect(buildInitialAnswers({ id: 'config', company_id: companyId, unit_id: unitId, status: 'draft', step: 2, version: 1, answers: saved })).toEqual(saved);
    } finally { localStorage.clear(); }
  });

  it('preserva turnos mesmo antes de vincular colaboradores ao mudar o segmento', () => {
    const answers = { ...buildSampleAnswers(), employee_ids: [], employee_shifts: {}, employees_config: {} };
    const onChange = vi.fn();
    render(<ScaleSetupFields step={0} answers={answers} employees={[]} onChange={onChange} onCrm={vi.fn()} onPreference={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Padaria/ }));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Alterar apenas o segmento' }));
    expect(onChange).toHaveBeenCalledWith({ ...answers, segment: 'padaria', segment_custom: '' });
  });
});

describe('Guided setup version regression', () => {
  it.each([['5x2_8h24',42,8.4], ['custom',24,8]] as const)('adds a %s employee and reaches review without a self-inflicted version conflict', async (regime, weekly, daily) => {
    const newId = '77777777-7777-4777-8777-777777777777';
    let version = 4;
    let answers = buildSampleAnswers();
    let employees = [...sampleEmployees];
    let step = 3;
    let createdWithDefer = false;
    mockApiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path.startsWith('/scale/setup?')) return Response.json({ data: {
        id: '99999999-9999-4999-8999-999999999999', company_id: companyId, unit_id: unitId,
        status: 'draft', step, version, answers,
      } });
      if (path.startsWith('/scale/crm?')) return Response.json({ data: employees });
      if (path === '/scale/crm' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        createdWithDefer = body.defer_setup_sync === true;
        if (!createdWithDefer) version++; // The CRM would otherwise independently change the draft.
        employees = [...employees, { id: newId, display_name: body.display_name, job_title: 'Porteira', active: true, phone: null, sector: 'Portaria' }];
        return Response.json({ data: newId });
      }
      if (path === '/scale/setup' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        if (body.version !== version) return Response.json({ error: 'Esta configuração mudou em outra janela.' }, { status: 409 });
        version++;
        answers = body.answers;
        step = body.step;
        return Response.json({ data: { version } });
      }
      throw new Error('Unexpected path: ' + path);
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><ScaleSetupWizard companyId={companyId} unitId={unitId} companyName="QA" onClose={vi.fn()} onComplete={vi.fn()} /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Novo colaborador' }));
    fireEvent.change(screen.getByPlaceholderText('Ex: Aline Silva'), { target: { value: 'Ana QA' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continuar para jornada' }));
    fireEvent.change(screen.getByLabelText(/Tipo de Escala/), { target: { value: regime } });
    if (regime === 'custom') {
      fireEvent.change(screen.getByLabelText('Jornada semanal (h)'), {target:{value:String(weekly)}});
      fireEvent.change(screen.getByLabelText('Limite diário (h)'), {target:{value:String(daily)}});
    }
    fireEvent.change(screen.getByLabelText(/Sexo \(regras/), { target: { value: 'F' } });
    fireEvent.click(screen.getByRole('button', { name: 'Revisar alterações' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar e salvar' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Novo funcionário' })).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Revisar configuração' }));
    await screen.findByText('Etapa 5 de 5 — Revisar e Gerar');
    expect(createdWithDefer).toBe(true);
    expect(answers.employee_ids).toContain(newId);
    expect(answers.employees_config[newId]).toMatchObject({ regime, weekly_hours: weekly, daily_hours: daily, sunday_rotation_1x1: true });
    expect(screen.queryByText(/mudou em outra janela/)).not.toBeInTheDocument();
  });

  it('refreshes a cached draft before mounting the wizard, using the latest version when saving', async () => {
    const record = { id: '99999999-9999-4999-8999-999999999999', company_id: companyId, unit_id: unitId, status: 'draft', step: 3, version: 5, answers: buildSampleAnswers() };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(['scale-setup', companyId, unitId], { ...record, version: 4 });
    qc.setQueryData(['scale-setup-team', companyId, unitId], sampleEmployees);
    let savedVersion: number | undefined;
    mockApiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path.startsWith('/scale/setup?')) return Response.json({ data: record });
      if (path.startsWith('/scale/crm?')) return Response.json({ data: sampleEmployees });
      if (path === '/scale/setup' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        savedVersion = body.version;
        return body.version === 5 ? Response.json({ data: { version: 6 } }) : Response.json({ error: 'Conflito' }, { status: 409 });
      }
      throw new Error('Unexpected path: ' + path);
    });
    render(<QueryClientProvider client={qc}><ScaleSetupWizard companyId={companyId} unitId={unitId} companyName="QA" onClose={vi.fn()} onComplete={vi.fn()} /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Revisar configuração' }));
    await screen.findByText('Etapa 5 de 5 — Revisar e Gerar');
    expect(savedVersion).toBe(5);
  });
});

describe('CRM and guided setup share employee settings', () => {
  it('materializes custom 24h/8h from CRM notes when selecting an employee with no saved unit config', () => {
    const e: SetupEmployee = { id: empId, display_name:'Pessoa QA', job_title:'Porteiro', active:true, phone:null,
      scale_crm_records:[{stage:'active',notes:'[Setor: Portaria] [Escala: custom] [Sexo: F] [Horas semanais: 24] [Limite diário: 8]',follow_up_at:null}] };
    const a = {...buildSampleAnswers(), employee_ids:[], employee_shifts:{}, employees_config:{}};
    const onChange = vi.fn<(a:SetupAnswers)=>void>();
    render(<ScaleSetupFields step={3} answers={a} employees={[e]} onChange={onChange} onCrm={vi.fn()} onPreference={vi.fn()}/>);
    fireEvent.click(screen.getByRole('checkbox',{name:/Pessoa QA/}));
    expect(onChange.mock.calls[0]?.[0].employees_config[empId]).toMatchObject({regime:'custom',weekly_hours:24,daily_hours:8,sunday_rotation_1x1:true});
    expect(employeeConfigFromCrm({...a, employees_config:{[empId]:{regime:'custom',sector:'Portaria',weekly_hours:20,daily_hours:5}}},e)).toMatchObject({weekly_hours:20,daily_hours:5});
  });

  it('offers generic segment suggestions without automatically changing existing sectors or roles', () => {
    const a = {...buildSampleAnswers(),segment:'geral'};
    const onChange = vi.fn<(a:SetupAnswers)=>void>();
    render(<ScaleSetupFields step={2} answers={a} employees={sampleEmployees} onChange={onChange} onCrm={vi.fn()} onPreference={vi.fn()}/>);
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('button',{name:'Motorista'})).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Motorista'}));
    expect(onChange.mock.calls[0]?.[0].jobs).toEqual(['Porteiro','Motorista']);
    expect(onChange.mock.calls[0]?.[0].sectors).toEqual(a.sectors);
  });
});
