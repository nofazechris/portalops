// The delivery settings a person can change on a webhook: how often to retry, how long to wait in between, and how long to wait for an answer.
// People edit seconds; the API stores milliseconds. The limits are the API's own (apps/api/app.ts), checked here first so the message appears
// next to the right box. src/retryPolicy.test.js fails if the two ever disagree.
import { DEFAULT_RETRY_POLICY } from "../packages/shared-types/index.ts";

export const RETRY_FIELDS = [
  { key: "maxAttempts", label: "Attempts", min: 1, max: 10, scale: 1, hint: "How many times to try, including the first. 1 to 10." },
  { key: "timeoutMs", label: "Timeout (seconds)", min: 1, max: 30, scale: 1000, hint: "How long to wait for your server to answer. 1 to 30." },
  { key: "baseDelayMs", label: "First retry delay (seconds)", min: 1, max: 3600, scale: 1000, hint: "The wait doubles after each failure. 1 to 3600." },
  { key: "maxDelayMs", label: "Longest delay (seconds)", min: 1, max: 86400, scale: 1000, hint: "The wait never grows past this. 1 to 86400." },
];

/** A stored policy as the text shown in the form. */
export const policyToForm = (policy = DEFAULT_RETRY_POLICY) => Object.fromEntries(RETRY_FIELDS.map((f) => [f.key, String(policy[f.key] / f.scale)]));

/**
 * The form's text as the API's retryPolicy.
 * @returns {{ policy: Record<string, number> | null, errors: Record<string, string> }} `policy` is null when something needs fixing.
 */
export function formToPolicy(form) {
  const policy = {}, errors = {};
  for (const f of RETRY_FIELDS) {
    const text = String(form[f.key] ?? "").trim();
    const n = text === "" ? NaN : Number(text);
    if (!Number.isFinite(n) || n < f.min || n > f.max) errors[f.key] = `Enter a number from ${f.min} to ${f.max}.`;
    else if (f.scale === 1 && !Number.isInteger(n)) errors[f.key] = "Enter a whole number.";
    else policy[f.key] = Math.round(n * f.scale);
  }
  if (!errors.baseDelayMs && !errors.maxDelayMs && policy.maxDelayMs < policy.baseDelayMs) errors.maxDelayMs = "Must be at least the first retry delay.";
  return { policy: Object.keys(errors).length ? null : policy, errors };
}

/** 90000 → "1m 30s", 3600000 → "1h". */
export function duration(ms) {
  if (ms < 60_000) return `${ms / 1000}s`;
  const s = Math.round(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return [h && `${h}h`, m && `${m}m`, s % 60 && `${s % 60}s`].filter(Boolean).join(" ");
}
