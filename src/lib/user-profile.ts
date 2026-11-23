import { z } from "zod";

export const userProfileSchema = z.object({
  display_name: z.string().trim().min(1, "Informe seu nome.").max(120, "Use até 120 caracteres."),
  phone: z
    .string()
    .trim()
    .transform((value) => value.replace(/[\s().-]/g, ""))
    .refine(
      (value) => value === "" || /^\+?[0-9]{10,15}$/.test(value),
      "Informe o telefone com DDD e código do país, por exemplo +5511999999999.",
    )
    .transform((value) => value || null),
});
export type UserProfileInput = z.input<typeof userProfileSchema>;
