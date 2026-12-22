import { Pop, Row } from "@/components/app/kit";
import { Status, type Tone } from "@/components/ui";
import { clockTime, doseOutcomes } from "@/lib/labels";

export interface Dose { order_id: string; resident_id: string; resident_name: string; room: string | null; resident_status: string; facility_id: string; facility_name: string; timezone: string; drug: string; strength: string; dose: string; route: string; instructions: string | null; help_level: string; controlled: boolean; vital_key: string | null; scheduled_at: string; state: string; record_id: string | null; reason: string | null; charted_at: string | null; charted_by: string | null }
export const doseTone: Record<string, [Tone, string]> = { upcoming: ["neutral", "Later"], due: ["info", "Due now"], late: ["critical", "Late"], given: ["success", "Given"], refused: ["warning", "Refused"], held: ["warning", "Held"], not_available: ["critical", "Not available"], away: ["neutral", "Resident away"], self_given: ["success", "Took it alone"] };

/** One dose. "Given" always goes through the five checks, with the resident and drug written out again. */
export function DoseRow({ d, chart }: { d: Dose; chart: boolean }) {
  const [tone, label] = doseTone[d.state]!, open = ["upcoming", "due", "late"].includes(d.state), at = clockTime(d.scheduled_at, d.timezone);
  const hidden = { id: d.order_id, facility_id: d.facility_id, scheduled_at: d.scheduled_at };
  const off = d.state !== "due" ? [{ name: "reason", label: d.state === "late" ? "Why is it late?" : "Why is it early?", required: true }] : [];
  return <Row title={`${d.drug} ${d.strength}`} tags={<><Status tone={tone}>{label}</Status>{d.controlled && <Status tone="info">Controlled</Status>}</>}
    detail={<><p>{d.dose}, {d.route}, {at}</p>{d.instructions && <p>{d.instructions}</p>}{d.help_level === "administer" && <p>Staff give this: nurse or delegated caregiver only.</p>}{d.record_id && <p>{d.reason && `${d.reason}. `}{d.charted_by}, {clockTime(d.charted_at!, d.timezone)}</p>}</>}
    actions={chart && open && <>
      <Pop open={d.help_level === "self" ? "Took it" : "Give"} look="primary" title={d.resident_name} op="dose.chart" submit="Chart as given" hidden={{ ...hidden, outcome: d.help_level === "self" ? "self_given" : "given" }} fields={[{ name: "checked", label: "I checked the right resident, drug, dose, route and time", type: "check" }, ...off]}><p className="text-lg font-semibold text-navy-900">{d.drug} {d.strength}</p><p>{d.dose}, {d.route}, due {at}{d.room && `. Room ${d.room}`}</p>{d.instructions && <p className="mt-1">{d.instructions}</p>}</Pop>
      <Pop open="Not given" title={`${d.resident_name}: ${d.drug}`} op="dose.chart" submit="Save" hidden={hidden} fields={[{ name: "outcome", label: "What happened?", type: "choice", options: { refused: doseOutcomes.refused, held: doseOutcomes.held, not_available: doseOutcomes.not_available, away: doseOutcomes.away } }, { name: "reason", label: "Reason", required: true }]} /></>} />;
}
