export { shifts } from "./clinical";
export const assessmentKinds = { admission: "Admission nursing assessment", falls: "Falls risk", skin: "Skin", pain: "Pain", cognition: "Memory and mood", nutrition: "Nutrition", significant_change: "Significant change" } as const;
export const risks = { low: "Low", moderate: "Moderate", high: "High" } as const;
/** Plain prompts written for CareSync. They don't add up to a score: the assessor decides the risk. */
export const assessmentQuestions: Record<keyof typeof assessmentKinds, string[]> = {
  admission: ["Reason for admission and main health problems", "Breathing, heart and circulation", "Skin, including any wounds", "Eating, drinking and swallowing", "Bladder and bowel", "Moving, transfers and equipment", "Memory, mood and communication", "Pain", "Sleep", "What matters most to the resident"],
  falls: ["Falls in the last 6 months", "Walking and balance", "Dizziness on standing", "Medicines that can cause drowsiness or dizziness", "Eyesight and footwear", "Hazards in the room and bathroom"],
  skin: ["Areas of redness or broken skin", "Time spent in bed or a chair", "Moisture and continence", "Able to change position alone", "Eating and drinking well", "Equipment in use, such as a cushion"],
  pain: ["Where it hurts", "How strong, from 0 to 10", "What it feels like and when", "What makes it better or worse", "How it affects sleep and activity", "Signs of pain if the resident can’t say"],
  cognition: ["Knows the day, place and people", "Short-term memory", "Decision making and safety", "Mood in the last 2 weeks", "Changes in behavior", "Any thoughts of self-harm. If yes, stay with them and call the nurse now"],
  nutrition: ["Appetite and usual intake", "Weight change", "Chewing and swallowing", "Special diet or texture", "Help needed at meals", "Likes, dislikes and customs"],
  significant_change: ["What changed and when", "Vitals and symptoms", "Who was told", "Effect on daily activities", "Changes needed to the care plan"],
};
export const planSections = { bathing: "Bathing", dressing: "Dressing", eating: "Eating", toileting: "Toileting and continence", mobility: "Mobility", transfers: "Transfers", hygiene: "Personal hygiene", medication: "Medication help", nutrition: "Nutrition and fluids", behavior: "Behavior support", cognition: "Memory and thinking", communication: "Communication", sleep: "Sleep", activities: "Activities and preferences", safety: "Safety", other: "Other" } as const;
export const signerRoles = { resident: "Resident", representative: "Representative", provider: "Care provider", case_manager: "Case manager", family: "Family member", staff: "Staff" } as const;
export const weekdays = { "0": "Sun", "1": "Mon", "2": "Tue", "3": "Wed", "4": "Thu", "5": "Fri", "6": "Sat" } as const;
export const woundKinds = { pressure: "Pressure injury", skin_tear: "Skin tear", surgical: "Surgical", diabetic: "Diabetic", venous: "Venous", burn: "Burn", other: "Other" } as const;
export const docCategories = { rights_notice: "Notice of rights and services", physician_orders: "Physician orders", polst: "POLST", advance_directive: "Advance directive", legal_authority: "Power of attorney or guardianship", disclosure_of_services: "Disclosure of services", admission_agreement: "Admission agreement", belongings_inventory: "Belongings inventory", assessment: "Outside assessment", insurance: "Insurance", photo: "Photo", other: "Other" } as const;
export const staffDocCategories = { credential: "Credential", background_check: "Background check", training: "Training certificate", employment: "Employment form", health: "Health record", other: "Other" } as const;
export const helpLevels = { assist: "Caregiver assists, the resident takes it", self: "Resident takes it without help", administer: "Staff give it (needs a nurse, or nurse delegation)" } as const;
export const delegationTasks = { oral: "By mouth", topical: "On the skin", eye_ear_nose: "Eye, ear or nose", inhaled: "Inhaled", insulin: "Insulin injection", other_injection: "Other injection", rectal: "Rectal", other: "Other" } as const;
export const delegationAll = { ...delegationTasks, glucose_check: "Blood glucose check" } as const;
export const doseOutcomes = { given: "Given", refused: "Refused", held: "Held", not_available: "Not available", away: "Resident away", self_given: "Took it alone" } as const;
export const stockKinds = { count: "Count", received: "Received from the pharmacy", destroyed: "Destroyed", returned: "Returned", correction: "Correct the number" } as const;
export const reconcileTriggers = { admission: "Admission", hospital_return: "Return from the hospital", order_change: "Order change", monthly: "Monthly review" } as const;
export const payerTypes = { private: "Private", medicaid: "Medicaid", medicare: "Medicare", ltc_insurance: "Long-term care insurance", va: "Veterans Affairs", other: "Other" } as const;
export const rateBases = { monthly: "Each month", daily: "Each day", once: "Once" } as const;
export const payMethods = { check: "Check", cash: "Cash", card: "Card", ach: "Bank transfer", medicaid: "Medicaid payment" } as const;
export const inquirySources = { phone: "Phone", website: "Website", hospital: "Hospital", case_manager: "Case manager", referral: "Referral", other: "Other" } as const;
export const stages = { new: "New", tour: "Tour", assessment: "Assessment", offer: "Offer", admitted: "Admitted", lost: "Lost" } as const;
export const familyCategories = { updates: "Updates", documents: "Shared documents", invoices: "Invoices and resident funds", messages: "Messages" } as const;
export const credentialKinds = ["Home care aide (HCA)", "Nursing assistant (NAC)", "RN or LPN license", "CPR and first aid", "Food handler card", "TB test", "Background check", "Nurse delegation core training", "Nurse delegation diabetes training", "Dementia specialty training", "Mental health specialty training", "Developmental disabilities specialty training", "Continuing education", "Orientation and safety training"];
export const usd = (cents: number) => (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
/** Today's date where the home is. */
export const today = (timeZone: string) => new Intl.DateTimeFormat("sv-SE", { timeZone, dateStyle: "short" }).format(new Date());
/** A moment as a date-and-time field shows it, where the home is. */
export const forInput = (iso: string, timeZone: string) => new Intl.DateTimeFormat("sv-SE", { timeZone, dateStyle: "short", timeStyle: "short" }).format(new Date(iso)).replace(" ", "T");
export const clockTime = (iso: string, timeZone: string) => new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(new Date(iso));
export const options = (rows: { id: string; name: string }[]) => Object.fromEntries(rows.map((x) => [x.id, x.name]));
export const answerTypes = { text: "Short answer", area: "Long answer", number: "Number", date: "Date", check: "Tick box", select: "List of choices" } as const;
/** The date so many days from now, for "coming up soon" labels. */
export const inDays = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
