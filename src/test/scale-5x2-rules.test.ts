import { describe, expect, it } from "vitest";
import {
  auditScale5x2Schedule,
  buildScale5x2ParameterCatalog,
  calculateAuditableShift,
  computeDailyReference,
  createDefaultScale5x2Config,
  evaluateInterjourneyGaps,
  evaluateMonthlySundaysMen,
  scale5x2ConfigSchema,
  validateScale5x2Config,
} from "../lib/scale-5x2-rules";
import {
  detectUnitRuleConflicts,
  sundayRuleFindings,
  unitRuleFindings,
  unitRulesSchema,
} from "../lib/scale-unit-rules";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const empMan = id(1);
const empWoman = id(2);
const empUnspecified = id(3);
const names = new Map([
  [empMan, "Carlos"],
  [empWoman, "Mariana"],
  [empUnspecified, "Alex"],
]);

describe("Escala 5x2 — Configuração centralizada e cálculos auditáveis (requisitos da contadora)", () => {
  it("1. Jornada 5x2: 42h semanais em 5 dias = 8h24 diárias uniformes, totalmente configurável", () => {
    const cfg = createDefaultScale5x2Config();
    const ref = computeDailyReference(cfg);

    expect(ref.workdaysPerWeek).toBe(5);
    expect(ref.offDaysPerWeek).toBe(2);
    expect(ref.weeklyMinutes).toBe(2520); // 42h
    expect(ref.uniformDailyMinutes).toBe(504); // 8h24
    expect(ref.effectiveDailyMinutes).toBe(504);
    expect(ref.formula).toContain("42h ÷ 5 dias = 8h24min/dia");

    // Distribuição personalizada configurável
    const customCfg = scale5x2ConfigSchema.parse({
      journey: {
        workdays_per_week: 5,
        off_days_per_week: 2,
        weekly_reference_minutes: 2520,
        distribution_mode: "personalizada",
        custom_daily_minutes: [540, 540, 540, 540, 360], // 4x9h + 1x6h = 42h
      },
    });
    const customRef = computeDailyReference(customCfg);
    expect(customRef.customTotalMinutes).toBe(2520);
    expect(validateScale5x2Config(customCfg).filter((i) => i.severity === "block")).toHaveLength(0);

    // Validação: soma de trabalho + folga diferente de 7 gera bloqueio
    const invalidCfg = scale5x2ConfigSchema.parse({
      journey: { workdays_per_week: 5, off_days_per_week: 1 },
    });
    expect(
      validateScale5x2Config(invalidCfg).some(
        (i) => i.severity === "block" && i.message.includes("exatamente 7 dias"),
      ),
    ).toBe(true);
  });

  it("2. Adicional noturno: 22h–05h, 20% configurável, hora reduzida 52m30s configurável e DSR pendente", () => {
    const cfg = createDefaultScale5x2Config();
    expect(cfg.night_additional.window_start).toBe("22:00");
    expect(cfg.night_additional.window_end).toBe("05:00");
    expect(cfg.night_additional.percentage).toBe(20);
    expect(cfg.night_additional.reduced_hour_seconds).toBe(3150); // 52m30s
    expect(cfg.night_additional.dsr_reflex_policy).toBe("pendente_confirmacao");

    // Turno 22:00–05:00 com 60 min de intervalo: 6h (360 min) noturnas no relógio
    // 360 * (3600 / 3150) = 411.428... -> 411 min reduzidos; adicional 20% = 82 min equivalentes
    const calc = calculateAuditableShift({ start: "22:00", end: "05:00", breakMinutes: 60 }, cfg);
    expect(calc.crossesMidnight).toBe(true);
    expect(calc.grossMinutes).toBe(420);
    expect(calc.netClockMinutes).toBe(360);
    expect(calc.rawNightMinutes).toBe(360);
    expect(calc.reducedNightMinutes).toBe(411);
    expect(calc.nightAdditionalPercent).toBe(20);
    expect(calc.nightAdditionalEquivalentMinutes).toBe(82);
    expect(calc.dsrReflexPolicy).toBe("pendente_confirmacao");
    expect(calc.pendingDecisions.some((d) => d.includes("DSR") && d.includes("sem repouso"))).toBe(
      true,
    );

    // Percentual e hora reduzida configuráveis (ex.: 25% e 50min = 3000s)
    const customNight = scale5x2ConfigSchema.parse({
      night_additional: {
        percentage: 25,
        reduced_hour_seconds: 3000,
        dsr_reflex_policy: "sem_reflexo_dsr",
      },
    });
    const calcCustom = calculateAuditableShift(
      { start: "22:00", end: "05:00", breakMinutes: 60 },
      customNight,
    );
    // 360 * (3600 / 3000) = 432 min; 25% de 432 = 108 min
    expect(calcCustom.reducedNightMinutes).toBe(432);
    expect(calcCustom.nightAdditionalEquivalentMinutes).toBe(108);
    expect(calcCustom.pendingDecisions.some((d) => d.includes("DSR"))).toBe(false);
  });

  it("3. Trabalho aos domingos: limite de 1 domingo/mês aplicado SOMENTE a homens, com aviso de CCT", () => {
    const cfg = createDefaultScale5x2Config();
    const worked: Record<string, string[]> = {
      [empMan]: ["2026-12-06", "2026-12-13"], // 2 domingos -> excede limite de 1
      [empWoman]: ["2026-12-06", "2026-12-20"], // 2 domingos -> regra de homens NÃO se aplica
      [empUnspecified]: ["2026-12-06", "2026-12-13", "2026-12-20"], // sem sexo -> NÃO se aplica
    };
    const sex: Record<string, "M" | "F"> = {
      [empMan]: "M",
      [empWoman]: "F",
    };

    const audits = evaluateMonthlySundaysMen(worked, sex, "2026-12-01", "2026-12-31", cfg, names);
    // Apenas o colaborador homem é avaliado por esta regra
    expect(audits).toHaveLength(1);
    expect(audits[0]?.employeeId).toBe(empMan);
    expect(audits[0]?.compliant).toBe(false);
    expect(audits[0]?.workedSundays).toEqual(["2026-12-06", "2026-12-13"]);
    expect(audits[0]?.message).toContain("convenção coletiva");

    // Quando trabalha apenas 1 domingo, fica conforme mas mantém aviso de validação na CCT
    const okAudits = evaluateMonthlySundaysMen(
      { [empMan]: ["2026-12-06"] },
      sex,
      "2026-12-01",
      "2026-12-31",
      cfg,
      names,
    );
    expect(okAudits[0]?.compliant).toBe(true);
    expect(okAudits[0]?.message).toContain("convenção coletiva");
  });

  it("4. Intervalo entre jornadas: valor inicial 12h configurável, sem apresentá-lo como regra legal universal", () => {
    const cfg = createDefaultScale5x2Config();
    expect(cfg.interjourney.min_hours).toBe(12);
    expect(cfg.interjourney.source_note).toContain("informado pela contadora");
    expect(cfg.interjourney.source_note).toContain("não representa regra legal universal");

    // Turno 18:00–05:00 (+1) seguido de 15:00–00:00 no dia seguinte -> 10h de intervalo (< 12h)
    const violation = evaluateInterjourneyGaps(
      [
        {
          employee_id: empMan,
          date: "2026-12-16",
          starts_at: "2026-12-16T18:00:00.000Z",
          ends_at: "2026-12-17T05:00:00.000Z",
          break_minutes: 60,
        },
        {
          employee_id: empMan,
          date: "2026-12-17",
          starts_at: "2026-12-17T15:00:00.000Z",
          ends_at: "2026-12-18T00:00:00.000Z",
          break_minutes: 60,
        },
      ],
      cfg,
      names,
    );
    expect(violation).toHaveLength(1);
    expect(violation[0]?.gapMinutes).toBe(600); // 10h
    expect(violation[0]?.compliant).toBe(false);
    expect(violation[0]?.message).toContain("informado pela contadora");

    // Turno 18:00–05:00 seguido de 18:00–05:00 no dia seguinte -> 13h de intervalo (>= 12h)
    const ok = evaluateInterjourneyGaps(
      [
        {
          employee_id: empMan,
          date: "2026-12-16",
          starts_at: "2026-12-16T18:00:00.000Z",
          ends_at: "2026-12-17T05:00:00.000Z",
          break_minutes: 60,
        },
        {
          employee_id: empMan,
          date: "2026-12-17",
          starts_at: "2026-12-17T18:00:00.000Z",
          ends_at: "2026-12-18T05:00:00.000Z",
          break_minutes: 60,
        },
      ],
      cfg,
      names,
    );
    expect(ok[0]?.gapMinutes).toBe(780); // 13h
    expect(ok[0]?.compliant).toBe(true);
  });

  it("5. Turno da portaria 18h–05h: não presume 1h de intervalo; quando informado, apura diferença sobre 8h24 e mantém tratamento pendente", () => {
    const cfg = createDefaultScale5x2Config();

    // Sem intervalo informado -> não presume 60 min
    const withoutBreak = calculateAuditableShift(
      { start: "18:00", end: "05:00", breakMinutes: cfg.portaria_night_shift.break_minutes },
      cfg,
    );
    expect(withoutBreak.grossMinutes).toBe(660); // 11h
    expect(withoutBreak.breakInformed).toBe(false);
    expect(withoutBreak.netClockMinutes).toBeNull();
    expect(withoutBreak.pendingDecisions.some((d) => d.includes("não presume 1h"))).toBe(true);

    // Com 60 min informados -> 10h líquidas (600 min), diferença +1h36min (+96 min) frente a 8h24 (504 min)
    const withBreak = calculateAuditableShift(
      { start: "18:00", end: "05:00", breakMinutes: 60 },
      cfg,
    );
    expect(withBreak.breakInformed).toBe(true);
    expect(withBreak.netClockMinutes).toBe(600); // 10h
    expect(withBreak.dailyReferenceMinutes).toBe(504); // 8h24
    expect(withBreak.differenceClockMinutes).toBe(96); // +1h36min
    expect(withBreak.exceedsDailyReference).toBe(true);
    expect(withBreak.excessTreatment).toBe("pendente_definicao");
    // 18h–05h com pausa centralizada (23:00–00:00): 6h noturnas no relógio (22h–23h + 00h–05h) = 360 min -> 411 min reduzidas
    expect(withBreak.rawNightMinutes).toBe(360);
    expect(withBreak.reducedNightMinutes).toBe(411);
    expect(withBreak.equivalentTotalMinutes).toBe(651); // 10h51min equivalente com hora reduzida
    expect(withBreak.differenceEquivalentMinutes).toBe(147); // +2h27min
    expect(
      withBreak.pendingDecisions.some((d) =>
        d.includes("pagamento de horas extras, compensação ou banco de horas"),
      ),
    ).toBe(true);
    expect(withBreak.auditSteps.length).toBeGreaterThanOrEqual(4);
  });

  it("6 e 7. Cobertura da portaria (15h–18h apoiada, 05h–06h pendente) e vigência 16/12/2026 pendente com proteção retroativa", () => {
    const cfg = createDefaultScale5x2Config();
    expect(cfg.portaria_coverage.daytime_unmanned_enabled).toBe(true);
    expect(cfg.portaria_coverage.daytime_unmanned_start).toBe("15:00");
    expect(cfg.portaria_coverage.daytime_unmanned_end).toBe("18:00");
    expect(cfg.portaria_coverage.dawn_gap_start).toBe("05:00");
    expect(cfg.portaria_coverage.dawn_gap_end).toBe("06:00");
    expect(cfg.portaria_coverage.dawn_gap_status).toBe("pendente_confirmacao");

    expect(cfg.effective_period.start_date).toBe("2026-12-16");
    expect(cfg.effective_period.status).toBe("pendente_confirmacao");
    expect(cfg.effective_period.prevent_retroactive_changes).toBe(true);

    // Proteção contra alteração retroativa em folhas/escalas já fechadas
    const retroCfg = scale5x2ConfigSchema.parse({
      effective_period: {
        start_date: "2026-12-16",
        status: "pendente_confirmacao",
        prevent_retroactive_changes: true,
        closed_until_date: "2026-12-20",
      },
    });
    const issues = validateScale5x2Config(retroCfg);
    expect(
      issues.some((i) => i.severity === "block" && i.message.includes("retroativamente")),
    ).toBe(true);

    const catalog = buildScale5x2ParameterCatalog(cfg);
    expect(catalog.some((c) => c.status === "confirmado_contadora")).toBe(true);
    expect(catalog.some((c) => c.status === "configuravel")).toBe(true);
    expect(catalog.some((c) => c.status === "pendente_confirmacao")).toBe(true);
  });

  it("Integração com unitRuleFindings, sundayRuleFindings e detectUnitRuleConflicts", () => {
    const rules = unitRulesSchema.parse({
      sex: { [empMan]: "M", [empWoman]: "F" },
      scale_5x2: createDefaultScale5x2Config(),
    });

    const dates = [
      "2026-12-14",
      "2026-12-15",
      "2026-12-16",
      "2026-12-17",
      "2026-12-18",
      "2026-12-19",
      "2026-12-20",
    ];
    const findings = unitRuleFindings(
      [
        {
          employee_id: empMan,
          date: "2026-12-16",
          starts_at: "2026-12-16T18:00:00.000Z",
          ends_at: "2026-12-17T05:00:00.000Z",
          break_minutes: 60,
        },
      ],
      dates,
      rules,
      names,
      "UTC",
    );
    expect(findings.some((f) => f.message.includes("Tratamento pendente de definição"))).toBe(true);
    expect(findings.some((f) => f.message.includes("05:00–06:00"))).toBe(true);
    expect(findings.some((f) => f.message.includes("16/12/2026"))).toBe(true);

    const sundayFindings = sundayRuleFindings(
      { [empMan]: ["2026-12-06", "2026-12-13"], [empWoman]: ["2026-12-06", "2026-12-20"] },
      "2026-12-01",
      "2026-12-31",
      rules,
      names,
    );
    expect(
      sundayFindings.some((f) => f.source === "convencao" && f.message.includes("Carlos")),
    ).toBe(true);
    expect(
      sundayFindings.some((f) => f.source === "convencao" && f.message.includes("Mariana")),
    ).toBe(false);

    const shift1 = id(101);
    const shift2 = id(102);
    const conflicts = detectUnitRuleConflicts(
      rules,
      [
        { id: shift1, name: "Portaria Noite", start: "18:00", end: "05:00" },
        { id: shift2, name: "Tarde", start: "15:00", end: "00:00" },
      ],
      { [empMan]: [shift1, shift2] },
      names,
    );
    expect(conflicts.some((c) => c.includes("12 h"))).toBe(true);

    // Fechamento semanal: 6 dias trabalhados na semana 5x2 gera bloqueio
    const sixDays = dates.slice(0, 6).map((d) => ({
      employee_id: empMan,
      date: d,
      starts_at: `${d}T08:00:00.000Z`,
      ends_at: `${d}T17:24:00.000Z`,
      break_minutes: 60,
    }));
    const fullAudit = auditScale5x2Schedule(
      sixDays,
      dates,
      createDefaultScale5x2Config(),
      names,
      "UTC",
      { [empMan]: "M" },
    );
    expect(
      fullAudit.findings.some((f) => f.severity === "block" && f.message.includes("6 dias")),
    ).toBe(true);
  });
});
