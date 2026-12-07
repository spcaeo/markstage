// Links with a meaning on this site, for the editor (markstage.config.mjs editor.links): the contact page offered
// first in the link search, and the links the site opens in its booking dialog instead of leaving the page.
// POPUP is the selector of components/cta/client.ts as it applies to article text.
import site from '../src/content/settings/site.json';

export const POPUP = ['[data-cta]', '.callout-action a'];

// the contact page is wherever the settings say (booking.contactPath), not a fixed address
const contact = site.booking?.contactPath || '/contact/';

export default {
  special: [{ href: contact, label: 'Contact page (a call to action opens the booking dialog)' }],
  popup: { selector: POPUP.join(', '), note: 'Opens the booking dialog on the site' },
};
