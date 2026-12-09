import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { assetSchema, emptyState, stateSchema } from "@/lib/protege/schema";
import { diagnoseScaleFeasibility } from "@/lib/scale-feasibility";
import { generatePlan } from "@/lib/scale-generator";
import { analyzePlan, makeAssignment, type PlanningContext } from "@/lib/scale-planning";
import { setupAnswersSchema } from "@/lib/scale-setup";
import { normalizeAgentText } from "@/lib/agent-text";
import ScalePlanPreview from "@/legacy/ScalePlanPreview";

const shift1 = "22222222-2222-4222-8222-222222222222";
const empIds = [
  "11111111-1111-4111-8111-111111111101",
  "11111111-1111-4111-8111-111111111102",
  "11111111-1111-4111-8111-111111111103",
  "11111111-1111-4111-8111-111111111104",
  "11111111-1111-4111-8111-111111111105",
  "11111111-1111-4111-8111-111111111106",
];

function buildContext(): PlanningContext {
  const answers = setupAnswersSchema.parse({
    operating_days: [0, 1, 2, 3, 4, 5],
    shifts: [{ id: shift1, name: "Comercial", sector: "Atendimento", start: "08:00", end: "17:48", pause: 60 }],
    coverage: [0, 1, 2, 3, 4, 5].map((day) => ({ day, shift_id: shift1, minimum: 4, ideal: 4 })),
    employee_ids: empIds,
    employee_shifts: Object.fromEntries(empIds.map((id) => [id, [shift1]])),
    employees_config: Object.fromEntries(
      empIds.map((id) => [id, { sector: "Atendimento", regime: "5x2_8h48", daily_hours: 8.8, weekly_hours: 44 }]),
    ),
  });
  return {
    answers,
    employees: empIds.map((id, i) => ({ id, display_name: `Colaborador ${i + 1}`, active: true })),
    existing: [],
    availability: [],
    absences: [],
    timezone: "America/Sao_Paulo",
    setup_version: 1,
    rules: { daily: 528, weekly: 2640, rest: 660, pause: 60, weeklyRest: 1440, restDay: "flexible" },
  };
}

describe("QA Suite — Forms, Validations, Uploads, Performance & Accessibility", () => {
  describe("1. Forms & Schema Validation (New User, Empty Data, Invalid Data)", () => {
    it("initializes clean state for a new user via emptyState()", () => {
      const state = emptyState();
      expect(state.diagnosticCompleted).toBe(false);
      expect(state.answers).toEqual({});
      expect(state.mockMessages).toEqual([]);
      expect(state.consent).toBeNull();
    });

    it("rejects invalid asset form inputs, oversized file lists, and extra unknown keys", () => {
      expect(assetSchema.safeParse({ name: "A", category: "Celular", value: 1000 }).success).toBe(false);
      expect(assetSchema.safeParse({ name: "Notebook", category: "Notebook", value: -50 }).success).toBe(false);
      expect(assetSchema.safeParse({ name: "Notebook", category: "Criptomoeda", value: 1000 }).success).toBe(false);
      expect(
        assetSchema.safeParse({ name: "Notebook", category: "Notebook", value: 1000, isAdmin: true }).success,
      ).toBe(false);
      const tooManyFiles = Array.from({ length: 13 }, (_, i) => ({
        path: `u/a/${i}`,
        name: `doc-${i}.pdf`,
        kind: "receipt" as const,
      }));
      expect(
        assetSchema.safeParse({ name: "Casa", category: "Imóvel", value: 500000, files: tooManyFiles }).success,
      ).toBe(false);
    });

    it("rejects invalid mockPhone format and unapproved extra keys in Protege state", () => {
      expect(stateSchema.safeParse({ mockPhone: "123" }).success).toBe(false);
      expect(stateSchema.safeParse({ mockPhone: "5511999998888" }).success).toBe(true);
      expect(stateSchema.safeParse({ injectedField: "xss" }).success).toBe(false);
    });
  });

  describe("2. Performance & Concurrency SLA", () => {
    it("solves a realistic 5x2 weekly schedule within 2000ms and handles 20 concurrent diagnoses < 150ms", async () => {
      const ctx = buildContext();
      const t0 = performance.now();
      const result = generatePlan("2026-05-04", ctx);
      const solverMs = performance.now() - t0;

      expect(result.assignments.length).toBeGreaterThan(0);
      expect(solverMs).toBeLessThan(2000);

      const tDiag = performance.now();
      const results = await Promise.all(
        Array.from({ length: 20 }, () => Promise.resolve(diagnoseScaleFeasibility(ctx.answers, ctx.employees))),
      );
      const diagMs = performance.now() - tDiag;
      expect(results).toHaveLength(20);
      expect(diagMs).toBeLessThan(150);
    });

    it("normalizes 500 agent payloads under 100ms without crashing on empty/malformed text", () => {
      const t0 = performance.now();
      for (let i = 0; i < 500; i++) {
        const out = normalizeAgentText(i % 2 === 0 ? "**Olá** _equipe_ — `escala` ok!\n\n- Item 1" : "");
        expect(typeof out).toBe("string");
      }
      expect(performance.now() - t0).toBeLessThan(100);
    });
  });

  describe("3. Accessibility & Responsiveness (ScalePlanPreview)", () => {
    it("renders accessible buttons, ARIA legend, and responsive horizontal scroll container", () => {
      const ctx = buildContext();
      const shift = ctx.answers.shifts[0]!;
      const assignments = [
        makeAssignment(empIds[0]!, shift, "2026-05-04", ctx.timezone),
        makeAssignment(empIds[0]!, shift, "2026-05-05", ctx.timezone),
        makeAssignment(empIds[0]!, shift, "2026-05-06", ctx.timezone),
        makeAssignment(empIds[0]!, shift, "2026-05-07", ctx.timezone),
        makeAssignment(empIds[0]!, shift, "2026-05-08", ctx.timezone),
      ];
      const summary = analyzePlan(assignments, "2026-05-04", ctx);

      const { container } = render(
        <ScalePlanPreview
          summary={summary}
          context={ctx}
          monday="2026-05-04"
          locked={false}
          published={false}
          onChange={vi.fn()}
        />,
      );

      expect(screen.getByLabelText("Legenda de turnos")).toBeInTheDocument();

      const buttons = screen.queryAllByRole("button");
      expect(buttons.length).toBeGreaterThan(0);
      for (const btn of buttons) {
        const name = (btn.textContent || btn.getAttribute("aria-label") || btn.getAttribute("title") || "").trim();
        expect(name.length).toBeGreaterThan(0);
      }

      expect(container.innerHTML.includes("overflow-x-auto") || container.innerHTML.includes("overflow-auto")).toBe(
        true,
      );
    });
  });
});
