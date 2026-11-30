/**
 * Pure rules of the fiscal data catalogs (legacy `@chupaprecios/billing-module`
 * `InformationBillingForm` and `CardInformation`).
 */

export const PERSON_TYPES = ['moral', 'fisica'] as const;
export type PersonType = (typeof PERSON_TYPES)[number];

/** What a catalog entry needs for filtering: its flags per person type. */
interface PersonTypeFlags {
  readonly fisica: boolean;
  readonly moral: boolean;
}

interface CatalogEntry {
  readonly code: string;
  readonly label: string;
}

/** Catalog entries for a person type; none until one is chosen (legacy `ele[selectedPerson]`). */
function forPersonType<T extends PersonTypeFlags>(
  entries: readonly T[],
  personType: PersonType | '',
): T[] {
  if (personType === '') return [];
  return entries.filter((entry) => entry[personType]);
}

export const regimenesFor = forPersonType;
/** The legacy filters the usos de CFDI by person type only, not by the chosen regimen. */
export const usosCfdiFor = forPersonType;

/** Card text of a catalog code: "601 - General de Ley…", or the code when the catalog lacks it. */
export function catalogDisplay(code: string, entries: readonly CatalogEntry[]): string {
  if (code === '') return '';
  const label = entries.find((entry) => entry.code === code)?.label;
  return label ? `${code} - ${label}` : code;
}

/** The legacy card writes "Física" with the accent (the form option is "Fisica"). */
export function personTypeLabel(personType: PersonType | ''): string {
  return personType === 'moral' ? 'Moral' : 'Física';
}
