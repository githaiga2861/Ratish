/** Choices shown in forms. Kept apart from schemas.ts so that browsers don't download the validator. */
export const orgTypes = {
  adult_family_home: "Adult Family Home",
  assisted_living: "Assisted Living Facility",
  home_care_agency: "Home Healthcare Agency",
  nursing_home: "Nursing Home",
  residential_care: "Residential Care Facility",
  long_term_care: "Long-Term Care Organization",
} as const;

export const timezones = {
  "America/Los_Angeles": "Pacific", "America/Denver": "Mountain", "America/Phoenix": "Arizona",
  "America/Chicago": "Central", "America/New_York": "Eastern", "America/Anchorage": "Alaska", "Pacific/Honolulu": "Hawaii",
} as const;

export const topics = { sales: "Plans and pricing", product: "A product question", security: "Security or a BAA", support: "Help with my account", other: "Something else" } as const;

/** Roles an administrator can invite. Family access arrives with the Family Portal. */
export const inviteRoles = {
  caregiver: "Caregiver", med_tech: "LPN / Med Tech", registered_nurse: "Registered Nurse", facility_manager: "Facility Manager",
  billing_admin: "Billing Administrator", org_admin: "Organization Administrator", licensor: "Licensor / Inspector",
} as const;

export const documents = {
  care_plan: "Care plan", rights_notice: "Notice of rights and services", physician_orders: "Physician orders", code_status: "Code status or POLST",
  disclosure_of_services: "Disclosure of services", belongings_inventory: "Belongings inventory", admission_agreement: "Admission agreement",
} as const;
