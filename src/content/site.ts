export const integrations: { name: string; what: string; status: "Available" | "In development" | "Planned" }[] = [
  { name: "Spreadsheet import and export", what: "Bring in residents and staff, and take your data out", status: "Available" },
  { name: "Paddle", what: "Subscription payments and invoices for your CareSync plan", status: "In development" },
  { name: "Text messages", what: "Alerts that contain no resident details", status: "Planned" },
  { name: "HIPAA fax", what: "Send and receive faxes from a resident record", status: "Planned" },
  { name: "Pharmacies", what: "Send refill requests and receive order updates", status: "Planned" },
  { name: "State EVV systems", what: "Send approved visits to a state system. A spreadsheet download works today", status: "Planned" },
  { name: "Payroll services", what: "Approved hours as a spreadsheet for your payroll service", status: "Available" },
  { name: "Single sign-on", what: "Sign in with your organization’s own accounts", status: "Planned" },
];
export const vendors: [name: string, purpose: string, phi: string][] = [
  ["Supabase", "Database, sign-in and file storage", "Yes, after a signed BAA"],
  ["Vercel", "Runs the website and application", "Passes through, after a signed BAA"],
  ["Paddle", "Subscription payments", "No"],
];
export const homeFaq: [string, string][] = [
  ["Can we use CareSync today?", "Not for real residents yet. You can start a free trial now to set up your home and team and try every part with invented residents. Real records come after our hosting agreements and a nurse’s review are done."],
  ["Is CareSync HIPAA compliant?", "It is designed around HIPAA’s safeguards. We will call it compliant only when agreements with our hosting providers and customers are signed."],
  ["We use paper now. Is that a problem?", "No. Most homes start there. You can run CareSync next to paper for a shift or two before switching."],
  ["Does it work on a phone?", "Yes. Caregiver screens are designed for a phone first. If the signal drops, a progress note you are writing waits safely on the phone and is sent later. Everything else needs a connection."],
  ["Which states do you support?", "Washington adult family homes come first, with detailed rules built in. General templates cover other settings."],
];
