const SECRET_PATTERNS = [
  /(Bearer\s+)[A-Za-z0-9\-._~+/]+=*/gi,
  /((?:refresh_token|access_token|client_secret|api_key|apiKey|code|password|secret)=?)([^\s&"']+)/gi,
  /AIza[0-9A-Za-z\-_]{20,}/g,
  /ya29\.[0-9A-Za-z\-_]+/g,
];

/**
 * Sanitizes log messages and error strings so credentials, OAuth codes, and
 * tokens are never written to server logs.
 * @param {unknown} input
 * @returns {string}
 */
export function redactSensitiveText(input) {
  let text = typeof input === 'string' ? input : input instanceof Error ? input.message : String(input ?? '');

  text = text.replace(SECRET_PATTERNS[0], '$1[REDACTED]');
  text = text.replace(SECRET_PATTERNS[1], '$1[REDACTED]');
  text = text.replace(SECRET_PATTERNS[2], '[REDACTED_API_KEY]');
  text = text.replace(SECRET_PATTERNS[3], '[REDACTED_OAUTH_TOKEN]');

  return text;
}

/**
 * Logs structured, secret-free server diagnostics for troubleshooting failures cleanly.
 */
export function logSafeDiagnostic({
  route,
  stage,
  category,
  status = null,
  error = null,
}) {
  const safeMessage = redactSensitiveText(error || '');
  console.error(
    JSON.stringify({
      level: 'error',
      route,
      stage,
      category,
      status,
      message: safeMessage,
      timestamp: new Date().toISOString(),
    })
  );
}
