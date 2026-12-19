import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { setupAnswersSchema } from "../lib/scale-setup";
import {
  analyzePlan,
  makeAssignment,
  weekDates,
  type PlanningContext,
} from "../lib/scale-planning";
import { findEligibleSubstitutes, applySubstitute } from "../lib/scale-substitutes";
import ScaleModule from "../legacy/ScaleModule";
const api = vi.hoisted(() => vi.fn());
vi.mock("../legacy/lib/api", () => ({ apiFetch: api }));
vi.mock("../legacy/ScaleSetupEntry", () => ({ default: () => null }));
vi.mock("@/components/WhatsAppPhoneSimulator", () => ({ WhatsAppPhoneSimulator: () => null }));
const emp = "11111111-1111-4111-8111-111111111111",
  other = "33333333-3333-4333-8333-333333333333",
  sh = "22222222-2222-4222-8222-222222222222",
  monday = "2026-12-21";
function fixture(): PlanningContext {
  return {
    answers: setupAnswersSchema.parse({
      sectors: ["Operação"],
      operating_days: [0, 1, 2, 3, 4, 5, 6],
      shifts: [
        { id: sh, name: "Comercial", sector: "Operação", start: "08:00", end: "17:00", pause: 60 },
      ],
      employee_ids: [emp, other],
      employee_shifts: { [emp]: [sh], [other]: [sh] },
      coverage: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, shift_id: sh, minimum: 0, ideal: 1 })),
    }),
    employees: [
      { id: emp, display_name: "Aline", active: true },
      { id: other, display_name: "Bruno", active: true },
    ],
    existing: [],
    availability: [],
    absences: [],
    timezone: "America/Sao_Paulo",
    setup_version: 1,
    rules: {
      daily: 480,
      weekly: 2400,
      rest: 660,
      pause: 60,
      weeklyRest: 1440,
      restDay: "flexible",
    },
  };
}
function rows(c: PlanningContext, id: string, days: number[]) {
  return days.map((d) =>
    makeAssignment(id, c.answers.shifts[0]!, weekDates(monday)[d]!, c.timezone),
  );
}
describe("Auditoria independente: invariantes adicionais", () => {
  it("o teto semanal mais restritivo da unidade deve prevalecer sobre o cadastro individual", () => {
    const c = fixture();
    c.rules.weekly = 2400;
    c.rules.daily = 528;
    c.answers.employees_config[emp] = {
      regime: "5x2_8h24",
      sector: "Operação",
      daily_hours: 8.4,
      weekly_hours: 42,
    };
    c.answers.shifts[0]!.end = "17:24";
    c.answers.employees_config[other] = {
      regime: "5x2_8h24",
      sector: "Operação",
      daily_hours: 8.4,
      weekly_hours: 42,
    };
    expect(
      analyzePlan(
        [...rows(c, emp, [0, 1, 2, 3, 4]), ...rows(c, other, [0, 1, 2, 3, 4])],
        monday,
        c,
      ).issues.some((x) => x.includes("carga semanal excedida")),
    ).toBe(true);
  });
  it("revisão deve rejeitar sequência de 6 dias que cruza a semana seguinte", () => {
    const c = fixture();
    const first = rows(c, emp, [2, 3, 4, 5, 6]);
    const future = makeAssignment(emp, c.answers.shifts[0]!, "2026-12-28", c.timezone);
    c.existing = [{ ...future, status: "published" }];
    expect(
      analyzePlan([...first, ...rows(c, other, [0, 1, 2, 3, 4])], monday, c).issues.some((x) =>
        x.includes("sequência"),
      ),
    ).toBe(true);
  });
  it("uma ausência aprovada deve permitir reduzir dias exigidos sem escalar o ausente", () => {
    const c = fixture();
    c.answers.operating_days = [0, 1, 2, 3, 4];
    c.answers.coverage = c.answers.coverage.filter((r) => r.day < 5);
    c.absences = [
      {
        requester_employee_id: emp,
        request_type: "time_off",
        requested_starts_at: "2026-12-21T03:00:00Z",
        requested_ends_at: "2026-12-22T03:00:00Z",
      },
    ];
    expect(
      analyzePlan([...rows(c, emp, [1, 2, 3, 4]), ...rows(c, other, [0, 1, 2, 3, 4])], monday, c)
        .issues,
    ).toEqual([]);
  });
  it("cobertura direta recomendada deve respeitar a validação final da escala", () => {
    const c = fixture();
    c.answers.employees_config[other] = {
      regime: "custom",
      sector: "Operação",
      daily_hours: 8,
      weekly_hours: 40,
    };
    const a = rows(c, emp, [0, 1, 2, 3, 4]),
      b = rows(c, other, [1, 2, 3, 5]);
    expect(analyzePlan([...a, ...b], monday, c).issues).toEqual([]);
    c.absences = [
      {
        requester_employee_id: emp,
        request_type: "time_off",
        requested_starts_at: "2026-12-21T03:00:00Z",
        requested_ends_at: "2026-12-22T03:00:00Z",
      },
    ];
    const target = a[0]!;
    const all = [...a, ...b];
    const candidate = findEligibleSubstitutes(target, all, c, true).find(
      (x) => x.employeeId === other,
    );
    expect(candidate?.eligible).toBe(true);
    expect(analyzePlan(applySubstitute(all, target, other, c), monday, c).issues).toEqual([]);
  });
});
const activeOrg = {
  company_id: "company",
  role: "owner",
  companies: { id: "company", name: "Demo" },
};
afterEach(() => {
  cleanup();
  api.mockReset();
});
function mock() {
  api.mockImplementation(async (path: string) => ({
    ok: true,
    json: async () => ({
      data: path.startsWith("/org/units")
        ? [{ id: "unit", name: "Matriz", timezone: "America/Sao_Paulo" }]
        : path.startsWith("/scale/employees")
          ? [
              { id: "on", display_name: "Ativo", active: true },
              { id: "off", display_name: "Inativo", active: false },
            ]
          : [],
    }),
  }));
}
describe("Auditoria independente: interação real com componentes", () => {
  it("turno com pausa maior que duração não deve ser enviado ao servidor", async () => {
    mock();
    render(<ScaleModule activeOrg={activeOrg} initialSection="shifts" />);
    fireEvent.click(await screen.findByRole("button", { name: "+ Novo turno" }));
    await screen.findByRole("option", { name: "Ativo" });
    fireEvent.change(screen.getByLabelText("Funcionário"), { target: { value: "on" } });
    fireEvent.change(screen.getByLabelText("Início"), { target: { value: "2026-12-21T08:00" } });
    fireEvent.change(screen.getByLabelText("Fim"), { target: { value: "2026-12-21T09:00" } });
    fireEvent.change(screen.getByLabelText("Pausa (minutos)"), { target: { value: "120" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(
      api.mock.calls.some(([path, init]) => path === "/scale/shifts" && init?.method === "POST"),
    ).toBe(false);
  });
  it("cadastro manual do turno não deve oferecer colaborador inativo", async () => {
    mock();
    render(<ScaleModule activeOrg={activeOrg} initialSection="shifts" />);
    fireEvent.click(await screen.findByRole("button", { name: "+ Novo turno" }));
    await screen.findByRole("option", { name: "Ativo" });
    expect(screen.queryByRole("option", { name: "Inativo" })).toBeNull();
  });
  it("falha HTTP na lista de turnos deve mostrar erro em vez de tela vazia", async () => {
    mock();
    api.mockImplementation(async (path: string) =>
      path.startsWith("/scale/shifts")
        ? { ok: false, status: 503, json: async () => ({ error: "offline" }) }
        : {
            ok: true,
            json: async () => ({
              data: path.startsWith("/org/units") ? [{ id: "unit", name: "Matriz" }] : [],
            }),
          },
    );
    render(<ScaleModule activeOrg={activeOrg} initialSection="shifts" />);
    await screen.findByRole("button", { name: "+ Novo turno" });
    expect(await screen.findByRole("alert")).toBeTruthy();
  });
});

describe("Ausência e revisão de substituição", () => {
  it("não considera uma indisponibilidade ou uma ausência parcial como dia integral de folga", async () => {
    const { employeeEffectiveLimits } = await import("../lib/scale-planning");
    const c = fixture();
    c.absences = [
      {
        requester_employee_id: emp,
        request_type: "unavailability",
        requested_starts_at: "2026-12-21T03:00:00Z",
        requested_ends_at: "2026-12-22T03:00:00Z",
      },
      {
        requester_employee_id: emp,
        request_type: "time_off",
        requested_starts_at: "2026-12-22T14:00:00Z",
        requested_ends_at: "2026-12-22T16:00:00Z",
      },
    ];
    expect(employeeEffectiveLimits(emp, weekDates(monday), c).requiredWorkdays).toBe(5);
  });
  it("não recomenda cobertura se retirar um dia obrigatório sem afastamento aprovado", () => {
    const c = fixture();
    c.answers.employees_config[other] = {
      regime: "custom",
      sector: "Operação",
      daily_hours: 8,
      weekly_hours: 40,
    };
    const a = rows(c, emp, [0, 1, 2, 3, 4]),
      b = rows(c, other, [1, 2, 3, 5]);
    expect(
      findEligibleSubstitutes(a[0]!, [...a, ...b], c, true).find((x) => x.employeeId === other)
        ?.eligible,
    ).toBe(false);
  });
  it("protege publicação da ausência integral até atualizar o contrato do banco", async () => {
    const { publicationCompatibilityIssues } = await import("../lib/scale-publication");
    const c = fixture();
    c.absences = [
      {
        requester_employee_id: emp,
        request_type: "time_off",
        requested_starts_at: "2026-12-21T03:00:00Z",
        requested_ends_at: "2026-12-22T03:00:00Z",
      },
    ];
    const assignments = [...rows(c, emp, [1, 2, 3, 4]), ...rows(c, other, [0, 1, 2, 3, 4])];
    expect(analyzePlan(assignments, monday, c).issues).toEqual([]);
    expect(
      publicationCompatibilityIssues(assignments, monday, c).some((x) =>
        x.includes("aceita 5 dia(s)"),
      ),
    ).toBe(true);
  });
});

describe("Auditoria de turnos existentes e descanso", () => {
  it.each(["draft", "published"])("não aceita sexto dia avulso (%s) fora da contagem da proposta", (status) => {
    const c = fixture();
    const proposed = [...rows(c, emp, [0, 2, 3, 4, 5]), ...rows(c, other, [0, 1, 2, 3, 4])];
    c.existing = [{ ...rows(c, emp, [6])[0]!, status }];
    const result = analyzePlan(proposed, monday, c);
    expect(result.issues.some(i => i.includes("turno existente"))).toBe(true);
    expect(result.issues.some(i => i.includes("carga semanal excedida"))).toBe(true);
  });
  it("ignora turno avulso cancelado", () => {
    const c = fixture();
    c.existing = [{ ...rows(c, emp, [6])[0]!, status: "cancelled" }];
    expect(analyzePlan([...rows(c, emp, [0, 2, 3, 4, 5]), ...rows(c, other, [0, 1, 2, 3, 4])], monday, c).issues).toEqual([]);
  });
  it("rejeita edição com folga intermediária de apenas 32 horas", () => {
    const c = fixture();
    const late = { ...c.answers.shifts[0]!, id: "44444444-4444-4444-8444-444444444444", start: "15:00", end: "00:00" };
    c.answers.shifts.push(late);
    c.answers.employee_shifts[emp]!.push(late.id);
    c.answers.coverage.push(...weekDates(monday).map((_, day) => ({ day, shift_id: late.id, minimum: 0, ideal: 0 })));
    const proposed = [makeAssignment(emp, late, monday, c.timezone), ...rows(c, emp, [2, 3, 4, 5]), ...rows(c, other, [0, 1, 2, 3, 4])];
    expect(analyzePlan(proposed, monday, c).issues.some(i => i.includes("35h"))).toBe(true);
  });
  it("rejeita descanso inferior a 35h na virada para semana seguinte", () => {
    const c = fixture();
    const late = { ...c.answers.shifts[0]!, id: "44444444-4444-4444-8444-444444444444", start: "15:00", end: "00:00" };
    c.answers.shifts.push(late);
    c.answers.employee_shifts[emp]!.push(late.id);
    c.answers.coverage.push(...weekDates(monday).map((_, day) => ({ day, shift_id: late.id, minimum: 0, ideal: 0 })));
    const proposed = [...rows(c, emp, [0, 1, 2, 3]), makeAssignment(emp, late, weekDates(monday)[5]!, c.timezone), ...rows(c, other, [0, 1, 2, 3, 4])];
    c.existing = [{ ...makeAssignment(emp, c.answers.shifts[0]!, "2026-12-28", c.timezone), status: "published" }];
    expect(analyzePlan(proposed, monday, c).issues.some(i => i.includes("35h"))).toBe(true);
  });
});
