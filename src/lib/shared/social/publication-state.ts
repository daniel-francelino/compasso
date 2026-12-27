import { dbErrorMessage } from "@/lib/shared/auth/errors";
import {
  AutoPublishState,
  PublicationStatus,
  PublishMode,
  type PublishedVia,
} from "@/lib/shared/enums";
import { PublishErrorCode } from "@/lib/shared/social/publish-codes";
import type { ValueOf } from "@/lib/shared/utils";

export const PublicationState = {
  AwaitingApproval: "awaiting_approval",
  Waiting: "waiting",
  Publishing: "publishing",
  Published: "published",
  PublishedManually: "published_manually",
  Failed: "failed",
  NeedsAttention: "needs_attention",
  Cancelled: "cancelled",
} as const;
export type PublicationState = ValueOf<typeof PublicationState>;

export const PublicationAction = {
  PublishNow: "publish_now",
  Retry: "retry",
  Connect: "connect",
  Reconnect: "reconnect",
  View: "view",
  PublishManually: "publish_manually",
  CheckInstagram: "check_instagram",
  ReplaceFile: "replace_file",
  ChooseTime: "choose_time",
  Reapprove: "reapprove",
} as const;
export type PublicationAction = ValueOf<typeof PublicationAction>;

export const publicationStateLabels: Record<PublicationState, string> = {
  [PublicationState.AwaitingApproval]: "Aguardando aprovação",
  [PublicationState.Waiting]: "Aguardando horário",
  [PublicationState.Publishing]: "Publicando",
  [PublicationState.Published]: "Publicado",
  [PublicationState.PublishedManually]: "Publicado manualmente",
  [PublicationState.Failed]: "Falhou",
  [PublicationState.NeedsAttention]: "Precisa de atenção",
  [PublicationState.Cancelled]: "Cancelado",
};

export type PublicationInput = {
  publicationStatus: PublicationStatus;
  publishedVia: PublishedVia | null;
  mode: PublishMode;
  state: AutoPublishState | null;
  lastErrorCode: string | null;
  connected: boolean;
  hasConnection?: boolean;
  approved: boolean;
};

export type PublicationView = {
  state: PublicationState | null;
  message: string | null;
  action: PublicationAction | null;
};

const view = (
  state: PublicationState | null,
  message: string | null = null,
  action: PublicationAction | null = null,
): PublicationView => ({ state, message, action });

const reconnectMessage = (): string =>
  dbErrorMessage({ message: PublishErrorCode.ConnectionExpired });

const NEVER_CONNECTED_MESSAGE =
  "O Instagram deste canal não está conectado. Conecte para publicar automaticamente.";

const offlineView = (input: PublicationInput, state: PublicationState | null): PublicationView =>
  input.hasConnection === false
    ? view(state, NEVER_CONNECTED_MESSAGE, PublicationAction.Connect)
    : view(state, reconnectMessage(), PublicationAction.Reconnect);

const failureActions: Record<PublishErrorCode, PublicationAction> = {
  [PublishErrorCode.ConnectionExpired]: PublicationAction.Retry,
  [PublishErrorCode.ConnectionMissing]: PublicationAction.Retry,
  [PublishErrorCode.FormatNotSupported]: PublicationAction.PublishManually,
  [PublishErrorCode.MediaNotReady]: PublicationAction.ReplaceFile,
  [PublishErrorCode.LimitReached]: PublicationAction.Retry,
  [PublishErrorCode.Rejected]: PublicationAction.PublishManually,
  [PublishErrorCode.Unavailable]: PublicationAction.Retry,
  [PublishErrorCode.Uncertain]: PublicationAction.CheckInstagram,
  [PublishErrorCode.Stuck]: PublicationAction.CheckInstagram,
  [PublishErrorCode.TooLate]: PublicationAction.ChooseTime,
  [PublishErrorCode.VersionMismatch]: PublicationAction.Reapprove,
  [PublishErrorCode.CaptionTooLong]: PublicationAction.Reapprove,
  [PublishErrorCode.TooManyHashtags]: PublicationAction.Reapprove,
};

const isPublishErrorCode = (code: string | null): code is PublishErrorCode =>
  Object.values<string>(PublishErrorCode).includes(code ?? "");

export const mayHaveBeenPublished = (code: string | null): boolean =>
  code === PublishErrorCode.Uncertain || code === PublishErrorCode.Stuck;

const failedView = (input: PublicationInput): PublicationView => {
  const state = mayHaveBeenPublished(input.lastErrorCode)
    ? PublicationState.NeedsAttention
    : PublicationState.Failed;
  if (!isPublishErrorCode(input.lastErrorCode)) {
    return view(state, dbErrorMessage({ message: "unknown" }), PublicationAction.Retry);
  }
  const lostConnection =
    input.lastErrorCode === PublishErrorCode.ConnectionExpired ||
    input.lastErrorCode === PublishErrorCode.ConnectionMissing;
  if (lostConnection && !input.connected) return offlineView(input, state);
  const code = lostConnection ? PublishErrorCode.ConnectionExpired : input.lastErrorCode;
  return view(state, dbErrorMessage({ message: code }), failureActions[input.lastErrorCode]);
};

export const publicationStateOf = (input: PublicationInput): PublicationView => {
  if (input.publicationStatus === PublicationStatus.Cancelled) {
    return view(PublicationState.Cancelled);
  }
  if (input.publicationStatus === PublicationStatus.PublishedManually) {
    return input.publishedVia === null
      ? view(PublicationState.PublishedManually)
      : view(PublicationState.Published, null, PublicationAction.View);
  }
  if (input.state === AutoPublishState.Publishing) {
    return view(PublicationState.Publishing, "Aguarde a publicação.");
  }
  if (input.state === AutoPublishState.Failed) return failedView(input);
  if (!input.connected) return offlineView(input, null);
  if (input.mode !== PublishMode.Automatic) return view(null);
  if (!input.approved) {
    return view(
      PublicationState.AwaitingApproval,
      "Só sai depois que o conteúdo estiver aprovado.",
    );
  }
  if (input.lastErrorCode === PublishErrorCode.LimitReached) {
    return view(
      PublicationState.Waiting,
      `${dbErrorMessage({ message: PublishErrorCode.LimitReached })} Será publicado automaticamente.`,
    );
  }
  return view(PublicationState.Waiting, null, PublicationAction.PublishNow);
};
