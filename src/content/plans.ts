/** Launch prices, set by the founder on December 22, 2026. The website and calculator both read from here. */
export const plans = {
  essentials: { name: "Essentials", monthly: 49, maxResidents: 6, summary: "For a single home getting off paper." },
  professional: { name: "Professional", monthly: 99, maxResidents: 8, summary: "For homes that bill, delegate and share with families." },
  enterprise: { name: "Enterprise", monthly: null, maxResidents: null, summary: "For larger facilities, agencies and groups." },
} as const;
export type PlanKey = keyof typeof plans;

/** The last value marks something that isn't built yet. It is always labelled as planned. */
export const comparison: [feature: string, essentials: boolean, professional: boolean, enterprise: boolean, planned?: true][] = [
  ["Resident records, notes and vitals", true, true, true],
  ["Medication record (eMAR)", true, true, true],
  ["Care plans and daily tasks", true, true, true],
  ["Incident reports and staff files", true, true, true],
  ["Works on caregivers’ phones", true, true, true],
  ["Resident billing and funds", false, true, true],
  ["Nurse delegation", false, true, true],
  ["Form builder and signatures", false, true, true],
  ["Family portal", false, true, true],
  ["Text alerts", false, true, true, true],
  ["Custom roles", false, true, true, true],
  ["Many facilities in one place", false, false, true],
  ["Home visits and visit verification", false, false, true],
  ["Named success manager", false, false, true],
  ["Single sign-on and API", false, false, true, true],
];

export const payMethods = [["Visa", "card"], ["Mastercard", "card"], ["American Express", "card"], ["Discover", "card"], ["Apple Pay", "phone"], ["Google Pay", "phone"], ["PayPal", "wallet"]] as const;
/** One wording for the trial, used everywhere. US law asks for clear terms before someone gives a payment method. */
export const trialTerms = {
  short: "30 days free. A payment method is required to start. You won’t be charged until your trial ends, and you can cancel anytime before then.",
  renewal: "After the trial, your plan renews automatically at the price shown, plus any tax, until you cancel.",
};

export interface Quote { plan: PlanKey; monthly: number | null; yearly: number | null }
/** Paying yearly costs ten months. */
export function quote(facilities: number, residentsPerFacility: number, needsProfessional: boolean): Quote {
  const plan: PlanKey = residentsPerFacility > plans.professional.maxResidents ? "enterprise"
    : needsProfessional || residentsPerFacility > plans.essentials.maxResidents ? "professional" : "essentials";
  const each = plans[plan].monthly;
  return { plan, monthly: each && each * facilities, yearly: each && each * facilities * 10 };
}

export const pricingFaq: [string, string][] = [
  ["How does the free trial work?", "You add a payment method and get 30 days free. You aren’t charged during the trial. If you cancel before it ends, you pay nothing."],
  ["What happens when the trial ends?", "Your plan starts and your payment method is charged. We email you at least 7 days before. If you canceled, your workspace becomes read-only and you can still open every record."],
  ["Which payment methods do you accept?", "Visa, Mastercard, American Express, Discover, Apple Pay, Google Pay and PayPal. Paddle, our payment partner, handles every payment."],
  ["Is there a setup fee?", "No. Help with onboarding and moving your data is included."],
  ["Can we cancel?", "Yes. Monthly plans can be canceled at any time. You keep read-only access, and you can export your records."],
  ["What does yearly billing save?", "You pay for ten months and get twelve."],
];
