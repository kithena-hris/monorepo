/**
 * A bank account as somebody typed it (PRD §4): an IBAN checked by its own
 * checksum, or a local account number taken as given.
 */

export const tidy = (text: string): string => text.replaceAll(/\s+/gu, '').toUpperCase();

const looksLikeIban = (account: string): boolean => /^[A-Z]{2}\d{2}/u.test(account);

/** ISO 13616: move the first four characters to the end, letters as numbers, mod 97 is 1. */
function ibanHolds(iban: string): boolean {
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/u.test(iban)) return false;
  const digits = `${iban.slice(4)}${iban.slice(0, 4)}`.replaceAll(/[A-Z]/gu, (c) =>
    String(c.charCodeAt(0) - 55),
  );
  let rest = 0;
  for (const d of digits) rest = (rest * 10 + Number(d)) % 97;
  return rest === 1;
}

/**
 * ponytail: anything not shaped like an IBAN is a local account number, 4 to
 * 34 letters and digits, unchecked; a country's own check when a payment file
 * for it exists.
 */
export const validAccount = (account: string): boolean =>
  looksLikeIban(account) ? ibanHolds(account) : /^[A-Z0-9]{4,34}$/u.test(account);

export const validBic = (bic: string): boolean => /^[A-Z0-9]{6,11}$/u.test(bic);

/** An account for a screen: its last four characters. */
export const masked = (account: string): string => `•••• ${account.slice(-4)}`;
