// The organisation's node, built from the site's own settings (src/content/settings/site.json). One per site: every
// copy and every page names it by the same @id, so search engines see one company.
import { SITE } from '../../site/site.mjs';

export const ORG_ID = `${SITE}/#organization`;

/**
 * @param {{ name: string, legalName?: string, tagline?: string, organization?: { email?: string, phone?: string,
 *   address?: string, country?: string, foundingYear?: number, sameAs?: string[] }, social?: { href: string }[] }} settings
 * @param {{ logo?: string }} [extra] the logo's full address
 */
export function organizationNode(settings, extra = {}) {
  const o = settings.organization ?? {};
  const sameAs = [...new Set([...(o.sameAs ?? []), ...(settings.social ?? []).map((s) => s.href).filter((h) => /^https?:\/\//.test(h))])];
  return {
    '@type': 'Organization',
    '@id': ORG_ID,
    name: settings.name,
    ...(settings.legalName && settings.legalName !== settings.name ? { legalName: settings.legalName } : {}),
    url: `${SITE}/`,
    ...(extra.logo ? { logo: { '@type': 'ImageObject', url: extra.logo } } : {}),
    ...(settings.tagline ? { description: settings.tagline } : {}),
    ...(o.email ? { email: o.email } : {}),
    ...(o.phone ? { telephone: o.phone } : {}),
    ...(o.foundingYear ? { foundingDate: String(o.foundingYear) } : {}),
    ...(o.address || o.country
      ? { address: { '@type': 'PostalAddress', ...(o.address ? { streetAddress: o.address } : {}), ...(o.country ? { addressCountry: o.country } : {}) } }
      : {}),
    ...(o.email || o.phone
      ? { contactPoint: [{ '@type': 'ContactPoint', contactType: 'customer support', ...(o.email ? { email: o.email } : {}), ...(o.phone ? { telephone: o.phone } : {}) }] }
      : {}),
    ...(sameAs.length ? { sameAs } : {}),
  };
}
