// The two 24-hour pet poison lines shown on the danger list.
//
// RULE: a number goes in here only after it has been read on the service's own website that day.
// Update `checkedOn` every time. Other sites carry old numbers (VCA's xylitol page listed a
// different Pet Poison Helpline number on 2026-12-03), so never copy one from anywhere else.
//
// Checked 2026-12-03:
// - Pet Poison Helpline: number, "available 24/7" and "a $99 USD per incident fee applies" on
//   https://www.petpoisonhelpline.com/ ; its page description says it is "available throughout the
//   U.S., Canada, and the Caribbean". (Hidden data on its FAQ page still said $89 that day.)
// - ASPCA: number, "24 hours a day, 365 days a year" and "A consultation fee may apply." on
//   https://www.aspca.org/pet-care/animal-poison-control ; no dollar amount, no mention of Canada.
// - BC's Drug and Poison Information Centre says it does not handle animal poisonings and refers
//   callers to these two lines (http://www.dpic.org/content/what-do-if-your-pet-has-been-poisoned).

export interface PoisonLine {
  name: string;
  /** As printed for people to read or dial by hand. */
  display: string;
  /** For the tap-to-call link. Must be the same digits as `display`. */
  tel: string;
  note: string;
  source: string;
}

export const POISON_LINES_CHECKED_ON = '2026-12-03';

export const POISON_LINES: PoisonLine[] = [
  {
    name: 'Pet Poison Helpline',
    display: '(855) 764-7661',
    tel: '+18557647661',
    note: 'Takes calls from Canada. US$99 per incident.',
    source: 'https://www.petpoisonhelpline.com/',
  },
  {
    name: 'ASPCA Animal Poison Control',
    display: '(888) 426-4435',
    tel: '+18884264435',
    note: 'A fee may apply.',
    source: 'https://www.aspca.org/pet-care/animal-poison-control',
  },
];
