const nouns: Record<string, string> = {
  organisations: "Organization settings", facilities: "Facility", memberships: "Staff access", invitations: "Invitation",
  subscriptions: "Subscription", residents: "Resident record", resident_assignments: "Resident assignment", roles: "Role",
  facility_settings: "Shift and medication times", subscription_payments: "Payment", full_export: "Full download",
};
const verbs: Record<string, string> = { insert: "added", update: "changed", delete: "deleted", view: "viewed", platform: "changed by CareSync" };
export const describe = (action: string, table: string) => `${nouns[table] ?? table} ${verbs[action] ?? action}`;
export const tableNames = nouns;
