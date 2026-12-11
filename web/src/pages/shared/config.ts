// Page configuration: the one repository address.
/**
 * REPO_URL is the one place the GitHub address lives (owner ruling RV30): the header GitHub link reads it. It is the public Relate repository.
 */
export const REPO_URL = 'https://github.com/xlr8-source/veil-on-relate';

/**
 * The address when it names a repository (github.com/<owner>/<name>), else null. The private report link in the footer, the Landing's clone
 * point and its repo credit need a real repository (rulings R4, G6: never an invented report address), so they read PUBLIC_REPO and stay
 * hidden while REPO_URL is only an account.
 */
export const repoOf = (url: string): string | null => (/^https:\/\/github\.com\/[^/\s]+\/[^/\s]+\/?$/.test(url) ? url : null);
export const PUBLIC_REPO: string | null = repoOf(REPO_URL);
