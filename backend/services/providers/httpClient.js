/**
 * Shared HTTP client for external verification providers with timeout,
 * transient retry (5xx / network / 429), and safe error normalization.
 */
async function requestJson(url, options = {}) {
  const {
    method = 'GET',
    headers = {},
    body = undefined,
    timeoutMs = parseInt(process.env.VERIFICATION_TIMEOUT_MS || '10000', 10),
    maxRetries = 1,
    retryDelayMs = 800,
    fetchImpl = fetch
  } = options;

  let attempt = 0;
  let lastError = null;

  while (attempt <= maxRetries) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetchImpl(url, {
        method,
        headers,
        body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
        signal: controller.signal
      });
      clearTimeout(timer);

      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      let parsedBody = null;
      const rawText = await response.text();
      if (rawText) {
        if (contentType.includes('json') || rawText.trim().startsWith('{') || rawText.trim().startsWith('[')) {
          try {
            parsedBody = JSON.parse(rawText);
          } catch {
            parsedBody = { raw: rawText };
          }
        } else {
          parsedBody = { raw: rawText };
        }
      }

      // Retry only on transient rate-limit or 5xx responses
      if ((response.status === 429 || response.status >= 500) && attempt < maxRetries) {
        attempt++;
        await new Promise(resolve => setTimeout(resolve, retryDelayMs * attempt));
        continue;
      }

      return {
        ok: response.ok,
        status: response.status,
        data: parsedBody,
        retryCount: attempt
      };
    } catch (err) {
      clearTimeout(timer);
      const isTimeout = err.name === 'AbortError';
      lastError = new Error(isTimeout ? `Request timed out after ${timeoutMs}ms` : err.message);
      lastError.isTimeout = isTimeout;
      lastError.isNetwork = true;

      if (attempt < maxRetries) {
        attempt++;
        await new Promise(resolve => setTimeout(resolve, retryDelayMs * attempt));
        continue;
      }
      throw lastError;
    }
  }

  throw lastError || new Error('Request failed');
}

module.exports = { requestJson };
