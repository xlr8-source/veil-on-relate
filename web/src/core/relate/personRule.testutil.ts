// Test-only: the nationality rule of the tab pack (owner call on #624, D-56). The tab keeps each Person's nationality and
// country_of_residence so the Insights People cards can read them live. The 36 protected persons of the demo (OWNER-998B) have neither (their rows hold null,
// and the store drops a null property); every other person has both. The demo data is fictional and this rule is why nothing new is exposed.
export interface PersonLike { id?: unknown; kind?: unknown; nationality?: unknown; country_of_residence?: unknown }

export interface RuleReport {
  protectedCount: number;
  otherCount: number;
  /** Protected persons that carry a nationality or a residence. */
  protectedWithValue: string[];
  /** Other persons that lack a nationality or a residence. */
  othersMissing: string[];
}

const has = (v: unknown): boolean => typeof v === 'string' && v.length > 0;

/** Sort the persons by the rule and name every id that breaks it. */
export function nationalityRule(persons: readonly PersonLike[]): RuleReport {
  const report: RuleReport = { protectedCount: 0, otherCount: 0, protectedWithValue: [], othersMissing: [] };
  for (const p of persons) {
    if (p.kind === 'protected') {
      report.protectedCount++;
      if (p.nationality != null || p.country_of_residence != null) report.protectedWithValue.push(String(p.id));
    } else {
      report.otherCount++;
      if (!has(p.nationality) || !has(p.country_of_residence)) report.othersMissing.push(String(p.id));
    }
  }
  return report;
}
