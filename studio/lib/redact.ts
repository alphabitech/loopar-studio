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

export const HIDDEN = "[hidden]";
const A_KEY = /pass|pwd|secret|token|key|salt|hash|credential|auth(?!or)|private|signature|cookie|jwt|dsn|cert|webhook|licen[sc]e|connection_?string/i;
/** Long, with letters and digits and without a space: nobody writes that by hand. */
const LOOKS = /^(?=.*[A-Za-z])(?=.*\d)[\w+/=.~-]{24,}$/;

/** A settings file without the values of its keys: where they are is seen, what they are isn't. */
export function withoutKeys(text: string) {
  return scrubText(text
    // "name": "value", also in what isn't quite JSON
    .replace(/((["']?)([\w.-]+)\2\s*[:=]\s*)("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|\d{6,})/g, (all, before, _q, name, value) => {
      const quoted = /^["']/.test(value), inside = quoted ? value.slice(1, -1) : value;
      if (!inside || /^(commit|version|sha)$/i.test(name) || !(A_KEY.test(name) || (quoted && LOOKS.test(inside) && !/^\d{4}-\d\d-\d\d/.test(inside)))) return all;
      return `${before}${quoted ? `${value[0]}${HIDDEN}${value[0]}` : `"${HIDDEN}"`}`;
    })
    // the same in a list
    .replace(/"((?=[^"]*[A-Za-z])(?=[^"]*\d)[\w+/=~-]{32,})"(?!\s*:)/g, `"${HIDDEN}"`))
    .replaceAll("[redacted]", HIDDEN);
}

/** Of an .env, which names it has and if they have something. */
export const namesOf = (text: string) => text.split("\n").flatMap((l) => { const m = /^\s*(?:export\s+)?([A-Za-z_][\w.]*)\s*=\s*(.*)$/.exec(l); return m ? [`${m[1]}=${m[2]!.replace(/^["']|["']$/g, "").trim() ? "[set]" : ""}`] : []; }).join("\n");
