/** Launch prices, set by the founder on December 22, 2026. The website and calculator both read from here. */
export const plans = {
  essentials: { name: "Essentials", monthly: 49, maxResidents: 6, summary: "For a single home getting off paper." },
  professional: { name: "Professional", monthly: 99, maxResidents: 8, summary: "For homes that bill, delegate and share with families." },
  enterprise: { name: "Enterprise", monthly: null, maxResidents: null, summary: "For larger facilities, agencies and groups." },
} as const;
export type PlanKey = keyof typeof plans;

export const comparison: [feature: string, essentials: boolean, professional: boolean, enterprise: boolean][] = [
  ["Resident records, notes and vitals", true, true, true],
  ["Medication administration (eMAR)", true, true, true],
  ["Care plans and tasks", true, true, true],
  ["Incidents and staff files", true, true, true],
  ["Phone access for caregivers", true, true, true],
  ["Billing and resident funds", false, true, true],
  ["Nurse delegation", false, true, true],
  ["Form builder and e-signature", false, true, true],
  ["Family portal and text alerts", false, true, true],
  ["Custom roles", false, true, true],
  ["Management across many facilities", false, false, true],
  ["Agency scheduling and EVV", false, false, true],
  ["Single sign-on and API", false, false, true],
  ["Named success manager", false, false, true],
];

export interface Quote { plan: PlanKey; monthly: number | null; yearly: number | null }
/** Paying yearly costs ten months. */
export function quote(facilities: number, residentsPerFacility: number, needsProfessional: boolean): Quote {
  const plan: PlanKey = residentsPerFacility > plans.professional.maxResidents ? "enterprise"
    : needsProfessional || residentsPerFacility > plans.essentials.maxResidents ? "professional" : "essentials";
  const each = plans[plan].monthly;
  return { plan, monthly: each && each * facilities, yearly: each && each * facilities * 10 };
}

export const pricingFaq: [string, string][] = [
  ["How does the free trial work?", "You get 30 days with every Professional feature that has been released. We don’t ask for a card."],
  ["What happens when the trial ends?", "Your workspace becomes read-only until you choose a plan. You can still open every record."],
  ["Is there a setup fee?", "No. Help with onboarding and moving your data is included."],
  ["Can we cancel?", "Yes. Monthly plans can be canceled at any time. You keep read-only access, and you can export your records."],
  ["What does yearly billing save?", "You pay for ten months and get twelve."],
];
