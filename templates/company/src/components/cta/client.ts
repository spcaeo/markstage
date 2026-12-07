// Starts the calls to action: the booking dialog, the sticky bar and the exit popup. Safe on a page that has none of
// them. It also keeps, for this visit, where the visitor came from and the last call to action they clicked (the
// dialog writes that one), so the contact form can send them along.
import { initDialog } from './dialog';
import { initSticky } from './sticky';
import { initExit } from './exit';
import { LANDING_KEY, REFERRER_KEY, readStore, writeStore } from './keys';

export function initCta(): void {
  if (!readStore('session', LANDING_KEY)) {
    writeStore('session', LANDING_KEY, location.href);
    writeStore('session', REFERRER_KEY, document.referrer);
  }
  initDialog();
  initSticky();
  initExit();
}
