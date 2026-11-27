// Provider-wide cooldown shared by Intake and Fulfillment within this process.
const cooldowns = new Map();
export class RateLimitError extends Error {
  constructor(retryAt) { super('LLM rate limit reached; offline rules are active temporarily.'); this.name = 'RateLimitError'; this.retryAt = retryAt; }
}
export function retryTime(headers, now = Date.now()) {
  const value = headers.get('retry-after');
  const seconds = value && /^\d+(?:\.\d+)?$/.test(value.trim()) ? Number(value) : NaN;
  const parsed = Number.isFinite(seconds) ? now + seconds * 1000 : Date.parse(value || '');
  return Number.isFinite(parsed) && parsed > now ? parsed : now + 60000;
}
export function checkCooldown(provider) {
  const until = cooldowns.get(provider) || 0;
  if (until > Date.now()) throw new RateLimitError(until);
  cooldowns.delete(provider);
}
export function recordLimit(provider, headers) {
  const until = Math.max(cooldowns.get(provider) || 0, retryTime(headers));
  cooldowns.set(provider, until);
  return new RateLimitError(until);
}
export function providerStatus() {
  const retryAt = Math.max(0, ...cooldowns.values());
  return { active: retryAt > Date.now(), retryAt: retryAt > Date.now() ? new Date(retryAt).toISOString() : null };
}
