/** UI guard only; server authentication and authorization remain authoritative. */
export function localSyntheticEnabled(options: { dev: boolean; mode?: string; hostname: string; apiBaseUrl: string; browserOrigin: string }): boolean {
  if (!options.dev || options.mode !== '1') return false;
  const loopback = (host: string) => ['localhost', '127.0.0.1', '[::1]'].includes(host);
  try {
    const api = new URL(options.apiBaseUrl || '/', options.browserOrigin);
    return loopback(options.hostname) && loopback(api.hostname) && ['http:', 'https:'].includes(api.protocol);
  } catch {
    return false;
  }
}
