import { z } from "zod";

const integer = (min: number, max: number) =>
  z.preprocess(
    (v) => (typeof v === "string" && v.trim() !== "" ? Number(v) : v),
    z.number().int().min(min).max(max),
  );
export const ruleInputSchema = z
  .object({
    daily_max_minutes: integer(1, 1440),
    weekly_max_minutes: integer(1, 10080),
    min_rest_minutes: integer(0, 10080),
    min_intrajourney_break_minutes: integer(0, 1440),
    weekly_rest_minutes: integer(0, 10080),
    min_coverage: integer(0, 100),
    rest_day: z.enum(["domingo", "segunda", "flexible", "sabado_domingo"]),
    source: z.enum(["lei", "acordo_coletivo", "contrato", "costume"]),
    effective_from: z.string().date(),
    effective_to: z.string().date().nullable().optional(),
    notes: z.string().trim().max(2000).nullable().optional(),
  })
  .refine(
    (r) => !r.effective_to || r.effective_from <= r.effective_to,
    "Confira o período de vigência.",
  )
  .refine(
    (r) => r.daily_max_minutes <= r.weekly_max_minutes,
    "A jornada diária não pode superar a semanal.",
  );
