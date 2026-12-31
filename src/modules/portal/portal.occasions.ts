// The occasions a greeting can be made for. Everything about an occasion is here: to add
// Christmas, Eid or an anniversary, add an entry; no other code changes.

export type Lang = "nl" | "en";

export type Occasion = {
  id: string;
  /** Name in the main dashboard. */
  label: string;
  /** The portal shows the greeting from and until these days (inclusive), unless the team changes the last one. */
  showFrom: string;
  showUntil: string;
  /** What the background shows. The business and its colour are added to it. */
  scene: string;
  text: Record<Lang, {
    /** In large letters on the card, on two lines. */
    headline: [string, string];
    /** One line on the card. */
    wish: string;
    /** Under the image in the email and in the portal; the team can change it per greeting. */
    message: string;
    subject: string;
  }>;
};

/** Newest first: the first one is chosen when the page opens. */
export const OCCASIONS: Occasion[] = [
  {
    id: "new-year-2027",
    label: "Happy New Year 2027",
    showFrom: "2026-12-31",
    showUntil: "2027-01-07",
    scene: "New Year's Eve at night: elegant fireworks and soft golden light in a deep night sky, quiet and celebratory",
    text: {
      nl: {
        headline: ["Gelukkig nieuwjaar", "2027"],
        wish: "Wij wensen u een gezond en succesvol jaar.",
        message: "Bedankt voor het vertrouwen en de fijne samenwerking. Wij wensen u en iedereen om u heen een gezond, gelukkig en succesvol 2027.",
        subject: "Gelukkig nieuwjaar van Team QuasarAISEO",
      },
      en: {
        headline: ["Happy New Year", "2027"],
        wish: "Wishing you a healthy and successful year.",
        message: "Thank you for your trust and for working with us. We wish you and everyone around you a healthy, happy and successful 2027.",
        subject: "Happy New Year from Team QuasarAISEO",
      },
    },
  },
];

export const occasionOf = (id: string) => OCCASIONS.find((o) => o.id === id);
