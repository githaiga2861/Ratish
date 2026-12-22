import type { Article } from "./types";
const wac = (s: string, t: string) => ({ title: `WAC ${s}: ${t}`, href: `https://apps.leg.wa.gov/WAC/default.aspx?cite=${s}` });

export const articles: Article[] = [
  { slug: "evacuation-drills-washington", title: "Evacuation drills in Washington adult family homes: what changed in 2026", checked: "2026-12-22",
    summary: "Partial drills are now counted in months, not days. Here is the current rule and what to write down.",
    sections: [
      { heading: "The current rule", body: "Since September 20, 2026, partial evacuation drills are due at least every two months. The earlier rule said every 60 days, which meant counting from each drill. Drills still need to fall on random staffing shifts.", items: ["Partial drill: residents go to the designated emergency exit. Each resident joins at least one per calendar year.", "Full drill: everyone goes to the designated safe location, together, at least once per calendar year.", "No residents yet? Drills are still required, so that staff can practice."] },
      { heading: "If a resident refuses", body: "Residents have the right to say no. Record the refusal in the care plan, keep inviting them, and be ready to show that everyone could still get out in under five minutes." },
      { heading: "What to record each time", items: ["Residents and staff who took part", "Who ran the drill", "Date and time", "Full or partial", "How long it took"] },
      { heading: "A simple routine", body: "Pick six months of the year, such as every even month, and rotate between day, evening and night. Make one of them the full drill, at a time when every resident is home." },
    ],
    sources: [wac("388-76-10895", "Drill frequency and participation"), wac("388-76-10900", "Drill documentation")] },
  { slug: "insulin-delegation-supervision", title: "Insulin delegation: the first four weeks matter most", checked: "2026-12-22",
    summary: "Ninety days is not the only deadline. Delegated insulin injections need closer supervision at the start.",
    sections: [
      { heading: "Two schedules, not one", body: "Washington nurse delegators supervise delegated tasks at least every 90 days. For insulin injections, supervision is also needed at least every two weeks during the first four weeks. The nurse can always choose to visit more often." },
      { heading: "Watch for older forms", body: "The early schedule used to be weekly, and it changed in July 2024. Some state worksheets still show the weekly version. Follow your delegating nurse and the current rule text." },
      { heading: "What a home can do", items: ["Put the first two supervision dates on the calendar the day insulin is delegated", "Keep each caregiver’s delegation separate, because it does not transfer to a coworker", "Tell the nurse about a change in the resident’s condition right away", "Stop the task as soon as a delegation is rescinded"] },
    ],
    sources: [wac("246-840-930", "Criteria for delegation")] },
  { slug: "afh-inspection-checklist", title: "A calm-inspection checklist for adult family homes", checked: "2026-12-22",
    summary: "Records to check each month, so an unannounced visit is an ordinary day.",
    sections: [
      { heading: "Resident records", items: ["Current contacts, providers and representative", "Medical history, assessment and medication list", "Signed notice of rights and services", "Belongings inventory, dated and signed", "Admission, absence and discharge dates", "Financial records"] },
      { heading: "Care plans", items: ["Finished within 30 days of admission", "Signed and dated by the resident and the home", "Reviewed within 12 months, and after any significant change"] },
      { heading: "Medication log", items: ["Every prescribed and over-the-counter medication, with dose, frequency and time", "Initials for each dose", "A reason beside each refusal", "Written verification for each change"] },
      { heading: "Safety", items: ["Partial evacuation drill in the last two months", "Full evacuation this calendar year", "Drill records complete"] },
      { heading: "How to use this list", body: "It covers common record checks, not every licensing requirement. Read chapter 388-76 WAC for the full rules, and ask your licensor when something is unclear." },
    ],
    sources: [wac("388-76-10320", "Resident record content"), wac("388-76-10360", "Care plan timing"), wac("388-76-10375", "Care plan signatures"), wac("388-76-10380", "Care plan reviews"), wac("388-76-10475", "Medication log"), wac("388-76-10895", "Evacuation drills")] },
];
