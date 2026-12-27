import { z } from "zod";
import { ConnectionStatus, MetricKey, MetricsCollectionError } from "@/lib/shared/enums";

export const brandIdSchema = z.object({ brandId: z.string().uuid() });

export const startConnectionSchema = z.object({ channelId: z.string().uuid() });

export const completeConnectionSchema = z.object({
  code: z.string().trim().min(1).max(2000),
  state: z.string().trim().min(1).max(1000),
});

export const connectionSettingsSchema = z.object({
  channelId: z.string().uuid(),
  autoPublishDefault: z.boolean(),
  collectMetrics: z.boolean(),
  expectedVersion: z.number().int().min(1),
});

export const testConnectionSchema = z.object({
  brandId: z.string().uuid(),
  channelId: z.string().uuid(),
});

export const disconnectSchema = z.object({ channelId: z.string().uuid() });

export const connectionRowSchema = z.object({
  channel_id: z.string().uuid(),
  brand_id: z.string().uuid(),
  provider: z.string(),
  username: z.string(),
  display_name: z.string().nullable(),
  followers_count: z.number().int().nullable(),
  status: z.nativeEnum(ConnectionStatus),
  scopes: z.array(z.string()),
  token_expires_at: z.string().nullable(),
  auto_publish_default: z.boolean(),
  collect_metrics: z.boolean(),
  connected_at: z.string(),
  last_refreshed_at: z.string().nullable(),
  last_error_code: z.string().nullable(),
  last_metrics_at: z.string().nullable(),
  last_metrics_error: z.string().nullable().default(null),
  version: z.number().int(),
});

export type ChannelConnection = {
  channelId: string;
  username: string;
  displayName: string | null;
  followersCount: number | null;
  status: ConnectionStatus;
  scopes: string[];
  tokenExpiresAt: string | null;
  autoPublishDefault: boolean;
  collectMetrics: boolean;
  connectedAt: string;
  lastRefreshedAt: string | null;
  lastErrorCode: string | null;
  lastMetricsAt: string | null;
  lastMetricsError: string | null;
  version: number;
};

export const toConnection = (row: z.infer<typeof connectionRowSchema>): ChannelConnection => ({
  channelId: row.channel_id,
  username: row.username,
  displayName: row.display_name,
  followersCount: row.followers_count,
  status: row.status,
  scopes: row.scopes,
  tokenExpiresAt: row.token_expires_at,
  autoPublishDefault: row.auto_publish_default,
  collectMetrics: row.collect_metrics,
  connectedAt: row.connected_at,
  lastRefreshedAt: row.last_refreshed_at,
  lastErrorCode: row.last_error_code,
  lastMetricsAt: row.last_metrics_at,
  lastMetricsError: row.last_metrics_error,
  version: row.version,
});

const collectionMetricLabels: Record<MetricKey, string> = {
  [MetricKey.FollowersTotal]: "Seguidores",
  [MetricKey.Follows]: "Novos seguidores",
  [MetricKey.Unfollows]: "Deixaram de seguir",
  [MetricKey.Reach]: "Alcance",
  [MetricKey.Views]: "Visualizações",
  [MetricKey.ProfileViews]: "Visitas ao perfil",
  [MetricKey.AccountsEngaged]: "Contas engajadas",
  [MetricKey.Interactions]: "Interações",
  [MetricKey.Likes]: "Curtidas",
  [MetricKey.Comments]: "Comentários",
  [MetricKey.Saves]: "Salvamentos",
  [MetricKey.Shares]: "Compartilhamentos",
  [MetricKey.ProfileLinkTaps]: "Toques no link do perfil",
  [MetricKey.Replies]: "Respostas",
  [MetricKey.Navigation]: "Navegações",
};

export const collectionProblemText = (error: string | null): string | null => {
  if (error === null) return null;
  if (error === MetricsCollectionError.Unavailable) {
    return "O Instagram não respondeu na última coleta. Vamos tentar de novo.";
  }
  if (error === MetricsCollectionError.Denied) {
    return "Sem permissão para ler parte dos dados. Reconecte o Instagram e aceite todas as permissões.";
  }
  if (error === MetricsCollectionError.Storage) {
    return "Não foi possível salvar parte dos dados da última coleta. Vamos tentar de novo.";
  }
  const [kind, list = ""] = error.split(":");
  if (kind !== MetricsCollectionError.Refused) return null;
  const names = Object.values(MetricKey)
    .filter((key) => list.split(",").includes(key))
    .map((key) => collectionMetricLabels[key]);
  if (names.length === 0) return null;
  return `Métricas que o Instagram não entregou: ${names.join(", ")}.`;
};
