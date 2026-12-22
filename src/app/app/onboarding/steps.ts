export interface OnboardingState { organisation: boolean; facility: boolean; staff: boolean; residents: boolean; settings: boolean; skipped: string[]; dismissed: boolean }
export const steps = [
  { key: "organisation", label: "Organization details" }, { key: "facility", label: "First facility" }, { key: "staff", label: "Invite your team" },
  { key: "residents", label: "Add residents" }, { key: "settings", label: "Shifts and rules" },
] as const;
export type StepKey = (typeof steps)[number]["key"];
export const finished = (s: OnboardingState, k: StepKey) => s[k] || s.skipped.includes(k);
export const nextStep = (s: OnboardingState) => steps.find((x) => !finished(s, x.key))?.key ?? null;
