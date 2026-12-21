/** Sales agent email aliases: some advisors' sales arrive under a second
 *  email. Map alias -> the advisor's profile email so Team Sales and the
 *  individual report count them as one advisor (Ismail 2026-12-21). */
export const SALES_EMAIL_ALIASES: Record<string, string> = {
  'tariqul.nafis.10ms@gmail.com': 't.nafis.10ms@gmail.com',
};

export function canonicalSalesEmail(v: string | null | undefined): string {
  const key = String(v || '').trim().toLowerCase();
  return SALES_EMAIL_ALIASES[key] || key;
}

/** All emails that belong to this advisor (profile email + aliases). */
export function salesEmailsFor(email: string): string[] {
  const canonical = canonicalSalesEmail(email);
  const aliases = Object.keys(SALES_EMAIL_ALIASES).filter(
    (a) => SALES_EMAIL_ALIASES[a] === canonical,
  );
  return [canonical, ...aliases];
}
