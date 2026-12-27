import { formatCountry } from "@/lib/shared/format";
import type { AudienceRow } from "@/lib/shared/metrics/dto";

export const TOP_AUDIENCE = 5;

const genderLabels: Record<string, string> = {
  F: "Mulheres",
  M: "Homens",
  U: "Não informado",
};

const ageLabel = (key: string): string => {
  const [from, to] = key.split("-");
  if (to !== undefined) return `${from} a ${to} anos`;
  return key.endsWith("+") ? `${key.slice(0, -1)} anos ou mais` : key;
};

export type AudienceShare = { key: string; label: string; share: number };

export type AudienceSection = { title: string; items: AudienceShare[] };

const sharesOf = (
  record: Record<string, number> | number | undefined,
  labelOf: (key: string) => string,
): AudienceShare[] => {
  if (typeof record !== "object") return [];
  const entries = Object.entries(record);
  const total = entries.reduce((sum, [, value]) => sum + value, 0);
  if (total <= 0) return [];
  return entries
    .sort(([, left], [, right]) => right - left)
    .slice(0, TOP_AUDIENCE)
    .map(([key, value]) => ({ key, label: labelOf(key), share: value / total }));
};

const numbersOf = (
  breakdown: AudienceRow["breakdown"] | undefined,
): Record<string, number> | undefined =>
  breakdown === undefined
    ? undefined
    : Object.fromEntries(
        Object.entries(breakdown).flatMap(([key, value]) =>
          typeof value === "number" ? [[key, value]] : [],
        ),
      );

export const audienceSections = (rows: AudienceRow[]): AudienceSection[] => {
  const latest = new Map(
    [...rows]
      .sort((left, right) => left.captured_on.localeCompare(right.captured_on))
      .map((row) => [row.dimension, row.breakdown]),
  );
  const ageGender = latest.get("age_gender");
  return [
    { title: "Países", items: sharesOf(numbersOf(latest.get("country")), formatCountry) },
    { title: "Cidades", items: sharesOf(numbersOf(latest.get("city")), (key) => key) },
    { title: "Idade", items: sharesOf(ageGender?.["age"], ageLabel) },
    { title: "Gênero", items: sharesOf(ageGender?.["gender"], (key) => genderLabels[key] ?? key) },
  ].filter((section) => section.items.length > 0);
};
