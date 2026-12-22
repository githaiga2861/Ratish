export const kinds = {
  hours: { label: "Approved staff hours", need: "staff.manage" }, visits: { label: "Approved home visits", need: "visit.manage" }, invoices: { label: "Invoices", need: "billing.manage" }, payments: { label: "Payments", need: "billing.manage" }, incidents: { label: "Incidents", need: "incident.read" }, doses: { label: "Doses charted", need: "report.read" },
} as const;
