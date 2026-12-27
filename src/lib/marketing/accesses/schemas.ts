import { z } from "zod";

export const listAccessesSchema = z.object({ brandId: z.string().uuid() });

export const saveAccessSchema = z.object({
  id: z.string().uuid().optional(),
  brandId: z.string().uuid(),
  service: z.string().trim().min(1, "Informe o nome do serviço.").max(80, "O nome é longo demais."),
  login: z.string().trim().max(200, "O login é longo demais.").optional(),
  url: z
    .union([
      z.literal(""),
      z
        .string()
        .trim()
        .url("Informe um link válido.")
        .max(500, "O link é longo demais.")
        .startsWith("https://", "O link precisa começar com https://"),
    ])
    .optional(),
  notes: z.string().trim().max(2000, "As observações são longas demais.").optional(),
  password: z.string().max(500, "A senha é longa demais.").optional(),
  removePassword: z.boolean().optional(),
  expectedVersion: z.number().int().min(1).optional(),
});

export type SaveAccessInput = z.infer<typeof saveAccessSchema>;

export const accessIdSchema = z.object({ id: z.string().uuid() });
