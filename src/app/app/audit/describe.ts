const nouns: Record<string, string> = {
  organisations: "Organization settings", facilities: "Facility", memberships: "Staff access", invitations: "Invitation",
  subscriptions: "Subscription", residents: "Resident record", resident_assignments: "Resident assignment", roles: "Role",
  facility_settings: "Shift and medication times", subscription_payments: "Payment",
  resident_contacts: "Resident contact", resident_providers: "Resident provider", diagnoses: "Diagnosis", allergies: "Allergy", progress_notes: "Progress note",
  vital_sets: "Vitals", vital_readings: "Vital reading", vital_limits: "Vital limit", incidents: "Incident report", incident_notices: "Incident notification", clinical_alerts: "Alert", full_export: "Full download",
  assessments: "Assessment", care_plans: "Care plan", care_plan_items: "Care plan need", signatures: "Signature", tasks: "Task", task_completions: "Task result", documents: "Document", wounds: "Wound", wound_checks: "Wound check", behavior_logs: "Behavior record",
  delegations: "Nurse delegation", delegation_visits: "Delegation visit", medication_orders: "Medication order", dose_records: "Dose", stock_moves: "Medication count", refill_requests: "Refill request", med_reconciliations: "Medication review",
  family_access: "Family access", credentials: "Credential", policies: "Policy", policy_acks: "Policy signature", shifts: "Shift", time_off: "Time off", time_entries: "Hours", handovers: "Handover", rates: "Rate", invoices: "Invoice", invoice_lines: "Invoice line", payments: "Resident payment", fund_entries: "Resident funds",
  drills: "Evacuation drill", action_plans: "Corrective plan", inquiries: "Inquiry", family_updates: "Family update", messages: "Message", message_reads: "Message receipt", visits: "Home visit", form_templates: "Form", form_entries: "Completed form",
  download_hours: "Hours download", download_visits: "Visits download", download_payments: "Payments download", download_invoices: "Invoices download", download_incidents: "Incidents download", download_doses: "Doses download",
};
const verbs: Record<string, string> = { insert: "added", update: "changed", delete: "deleted", view: "viewed", platform: "changed by CareSync" };
export const describe = (action: string, table: string) => `${nouns[table] ?? table} ${verbs[action] ?? action}`;
export const tableNames = nouns;
