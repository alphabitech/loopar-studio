/** Keys and passwords out of the text the model gets (log lines, error messages). */
const REDACTED = "[redacted]";

// Secrets embedded in free text (log lines, error messages, URLs).
const TEXT_SECRETS: [RegExp, string][] = [
  // ?token=…&code=… in URLs and query strings
  [/([?&;](?:[\w.-]*(?:token|secret|password|passwd|pwd|api_?key|signature|hmac|code|state|otp|jwt)[\w.-]*)=)[^&\s"'#<>]+/gi, '$1[redacted]'],
  // "password": "…" in JSON / logged objects
  [/("(?:[\w.-]*(?:token|secret|password|passwd|pwd|api_?key|private_?key|signature|hmac|jwt|credential)[\w.-]*)"\s*:\s*")[^"]*/gi, '$1[redacted]'],
  // password=… / token: … in free text (log lines); `code`/`state` stay out — ordinary words here
  [/((?:^|[\s,;(])(?:[\w.-]*(?:token|secret|password|passwd|pwd|api_?key|private_?key|signature|hmac|jwt|credential)[\w.-]*)\s*[=:]\s*)(?!\[redacted\])[^\s"',;)]+/gi, '$1[redacted]'],
  // JWTs, debug tokens, password hashes, common provider keys
  [/eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]*/g, REDACTED],
  [/ldbg_[0-9a-f]{12}_[\w-]{43}/g, REDACTED],
  [/\$argon2[a-z]*\$[^\s'"]+/g, REDACTED],
  [/\$2[aby]\$\d{2}\$[./\w]{53}/g, REDACTED],
  [/\b(?:sk|rk)_(?:live|test)_[\w]{8,}/g, REDACTED],
  [/\b(?:sk|xai|gsk|key)-[\w-]{20,}/g, REDACTED],
  [/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b|\bAIza[\w-]{30,}|\bxox[abposr]-[\w-]{10,}|\bwhsec_\w{16,}/g, REDACTED],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, REDACTED],
  // Of an address with who enters: mysql://root:…@host
  [/(\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@"']*:)[^\s@/"']+(?=@)/gi, '$1[redacted]'],
  [/\b(?:ghp|gho|ghu|ghs)_[\w]{20,}|\bgithub_pat_[\w]{20,}/g, REDACTED],
];

/** Mask secret-looking substrings in free text. */
export function scrubText(text: unknown) {
  let out = String(text ?? '');
  for (const [re, rep] of TEXT_SECRETS) out = out.replace(re, rep);
  return out;
}
