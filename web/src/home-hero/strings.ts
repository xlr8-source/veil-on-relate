// Every word the hero shows. The companies and the owner are invented, and nothing here names a real firm or person.

/** The traced chain from the company at the bottom up to the last company, each with what its tag says on the second line. */
export const CHAIN_NAMES = ['Company A Ltd', 'Holding B Ltd', 'Holding C Ltd', 'Holding D Ltd'] as const;
export const CHAIN_ROLES = ['the company', 'owns Company A', 'owns Holding B', 'owns Holding C'] as const;

/** The owner at the top of the chain: a label local to this picture, never a name. */
export const OWNER = 'Person A';
/** What the owner's tag reads (RV42: the label alone; the lock on the capsule and the chevron say the rest). */
export const OWNER_TAG = 'Person A';

export const DRAG_HINT = 'Drag a node';

/** The accessible name of the whole picture. Everything inside it is decoration. */
export const HERO_NAME = `A network of linked companies, with one ownership chain traced to ${OWNER_TAG}`;

export const companyName = (n: number): string => `Company ${n} Ltd`;
export const holdingName = (n: number): string => `Holding ${n} Ltd`;
