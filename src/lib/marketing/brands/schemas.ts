import { RICH_TEXT_MAX_STORED_LENGTH } from "@/lib/shared/rich-text/types";
import { z } from "zod";
import { BrandMemberStatus, Platform, ProfileKind } from "@/lib/shared/enums";
import { visualIdentitySchema } from "@/lib/shared/brands/visual-identity";
import { listRequestSchema } from "@/lib/shared/list-search";

export const BrandStatusFilter = { Active: "active", Archived: "archived" } as const;

export const listBrandsSchema = listRequestSchema.extend({
  clientId: z.string().uuid().optional(),
  platform: z.nativeEnum(Platform).optional(),
});

export const saveBrandSchema = z.object({
  id: z.string().uuid().optional(),
  clientId: z.string().uuid("Escolha o cliente."),
  name: z
    .string()
    .trim()
    .min(2, "O nome precisa ter ao menos 2 letras.")
    .max(120, "O nome é longo demais."),
  description: z
    .string()
    .trim()
    .max(RICH_TEXT_MAX_STORED_LENGTH, "O texto é longo demais.")
    .optional(),
  targetAudience: z
    .string()
    .trim()
    .max(RICH_TEXT_MAX_STORED_LENGTH, "O texto é longo demais.")
    .optional(),
  toneOfVoice: z
    .string()
    .trim()
    .max(RICH_TEXT_MAX_STORED_LENGTH, "O texto é longo demais.")
    .optional(),
  objectives: z
    .string()
    .trim()
    .max(RICH_TEXT_MAX_STORED_LENGTH, "O texto é longo demais.")
    .optional(),
  referencesNotes: z
    .string()
    .trim()
    .max(RICH_TEXT_MAX_STORED_LENGTH, "O texto é longo demais.")
    .optional(),
  visualIdentity: visualIdentitySchema.optional(),
  timezone: z.string().trim().min(1, "Escolha o fuso horário.").max(60),
  expectedVersion: z.number().int().min(1).optional(),
});

export type SaveBrandInput = z.infer<typeof saveBrandSchema>;

export const brandIdSchema = z.object({ id: z.string().uuid() });

export const setBrandLogoSchema = z.object({
  brandId: z.string().uuid(),
  versionId: z.string().uuid().nullable(),
});

export const archiveBrandSchema = z.object({ id: z.string().uuid(), archived: z.boolean() });

export const setMemberSchema = z.object({
  brandId: z.string().uuid(),
  userId: z.string().uuid(),
  kind: z.nativeEnum(ProfileKind),
  canDecide: z.boolean(),
  status: z.nativeEnum(BrandMemberStatus),
});

export const memberCandidatesSchema = z.object({
  brandId: z.string().uuid(),
  search: z.string().max(100).default(""),
});
