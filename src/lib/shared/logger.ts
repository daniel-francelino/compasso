export function logError(...details: unknown[]) {
  // eslint-disable-next-line no-console -- the single place that writes errors to the console
  console.error(...details);
}

export function logInfo(...details: unknown[]) {
  // eslint-disable-next-line no-console -- the single place that writes information to the console
  console.info(...details);
}
