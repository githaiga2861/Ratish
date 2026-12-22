import type { Tone } from "@/components/ui";

export const flags = { routine: "Routine", concern: "Concern", critical: "Critical" } as const;
export const flagTone: Record<string, Tone> = { routine: "neutral", concern: "warning", critical: "critical" };
export const shifts = { day: "Day", evening: "Evening", night: "Night" } as const;
export const codeStatuses = { unknown: "Not recorded", full_code: "Full code", dnr: "DNR", dnr_dni: "DNR and DNI", comfort_care: "Comfort care" } as const;
export const residentStatuses: Record<string, [Tone, string]> = {
  pre_admission: ["info", "Pre-admission"], active: ["success", "Active"], hospital: ["warning", "In hospital"],
  leave_of_absence: ["warning", "On leave"], discharged: ["neutral", "Discharged"], deceased: ["neutral", "Deceased"],
};
export const authorities = { none: "No legal authority", health_poa: "Health care power of attorney", financial_poa: "Financial power of attorney", full_poa: "Full power of attorney", guardian: "Guardian" } as const;
export const providerKinds = { primary_care: "Primary care", specialist: "Specialist", pharmacy: "Pharmacy", case_manager: "Case manager", home_health: "Home health", hospice: "Hospice", dentist: "Dentist", other: "Other" } as const;
export const allergyKinds = { drug: "Drug", food: "Food", environmental: "Environmental", other: "Other" } as const;
export const severities = { unknown: "Severity unknown", mild: "Mild", moderate: "Moderate", severe: "Severe" } as const;

export const incidentKinds = {
  fall: "Fall", injury: "Injury", medication_error: "Medication error", behavior: "Behavior", condition_change: "Significant change in condition",
  missing_resident: "Missing resident", abuse_or_neglect: "Suspected abuse, neglect or abandonment", financial_exploitation: "Suspected financial exploitation",
  physical_assault: "Physical assault", sexual_assault: "Sexual assault", death: "Death", evacuation: "Evacuation or threat to care", outbreak: "Outbreak or food poisoning", property: "Property damage", other: "Other",
} as const;
export const injuries = { none: "No injury", apparent: "Injury that can be seen", possible: "Possible injury, not visible" } as const;
export const parties = {
  family: "Family or representative", provider: "Health care provider", case_manager: "Case manager", dshs: "DSHS", law_enforcement: "Law enforcement",
  coroner: "Medical examiner or coroner", public_health: "Local public health", nurse: "Nurse", administrator: "Administrator", other: "Someone else",
} as const;
export const methods = { phone: "Phone", in_person: "In person", email: "Email", fax: "Fax", online: "Online form" } as const;
/** Kinds that Washington expects to be reported straight away. RCW 74.34.035 and WAC 388-76-10225, read December 22, 2026. */
export const urgentKinds = ["abuse_or_neglect", "financial_exploitation", "physical_assault", "sexual_assault", "missing_resident", "death", "evacuation", "outbreak"];
export const DSHS_PHONE = "1-800-562-6078";
export const DSHS_ONLINE = "https://www.dshs.wa.gov/altsa/reportadultabuse";
