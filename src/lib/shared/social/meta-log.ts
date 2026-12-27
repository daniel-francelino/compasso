const MESSAGE_LIMIT = 200;
const SECRET_MIN_LENGTH = 4;
const REDACTED = "[redacted]";
const URL_PATTERN = /[a-z][a-z0-9+.-]*:\/\/\S+/gi;
const PARAM_PATTERN =
  /\b(access_token|client_secret|appsecret_proof|fb_exchange_token|input_token|code)=[^&\s"']+/gi;
const BEARER_PATTERN = /\bbearer\s+\S+/gi;
const TOKEN_LIKE_PATTERN = /[A-Za-z0-9_\-|.%+/=]{32,}/g;

export const sanitizeMetaMessage = (message: string, secrets: string[] = []): string =>
  secrets
    .filter((secret) => secret.length >= SECRET_MIN_LENGTH)
    .reduce((text, secret) => text.replaceAll(secret, REDACTED), message)
    .replace(URL_PATTERN, "[url]")
    .replace(PARAM_PATTERN, `$1=${REDACTED}`)
    .replace(BEARER_PATTERN, `bearer ${REDACTED}`)
    .replace(TOKEN_LIKE_PATTERN, REDACTED)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MESSAGE_LIMIT);
