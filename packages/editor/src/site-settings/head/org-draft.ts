// The Organization part's draft: the file's `organization` as flat text fields (the profile links as lines of text),
// and back to only what is set (no DOM: tested alone).
import type { HeadDoc, Raw } from './doc';

export interface OrgDraft {
  name: string;
  legalName: string;
  logo: string;
  description: string;
  email: string;
  phone: string;
  address: string;
  country: string;
  foundingYear: string;
  /** one address per line */
  sameAs: string;
}

export const orgDraftOf = (doc: HeadDoc): OrgDraft => {
  const o = doc.head!.organization;
  return { name: o.name, legalName: o.legalName, logo: o.logo, description: o.description, email: o.email, phone: o.phone, address: o.address, country: o.country, foundingYear: o.foundingYear ? String(o.foundingYear) : '', sameAs: o.sameAs.join('\n') };
};

const TEXT = ['name', 'legalName', 'logo', 'description', 'email', 'phone', 'address', 'country'] as const;

/** The file's `organization` for a draft: only what is set (the year as a number when it is four digits); null when nothing is. */
export function orgRaw(d: OrgDraft): Raw | null {
  const out: Raw = {};
  for (const k of TEXT) if (d[k].trim()) out[k] = d[k].trim();
  const year = d.foundingYear.trim();
  if (year) out.foundingYear = /^\d{4}$/.test(year) ? Number(year) : year;
  const links = d.sameAs.split('\n').map((l) => l.trim()).filter(Boolean);
  if (links.length) out.sameAs = links;
  return Object.keys(out).length ? out : null;
}
