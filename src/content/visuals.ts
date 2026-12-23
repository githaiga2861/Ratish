import { Banknote, BarChart3, Bell, BookOpen, Building2, CalendarDays, ClipboardCheck, ClipboardList, DoorOpen, FileSignature, HeartHandshake, HeartPulse, Home, House, Hospital, MapPin, MessageSquare, Network, Pill, ShieldCheck, Stethoscope, UserRound, Users, UsersRound, type LucideIcon } from "lucide-react";
import type { IconTone } from "@/components/site/icon3d";
import type { PhotoName } from "./photos";
type Look = [icon: LucideIcon, tone: IconTone, photo: PhotoName];
/** The icon, color and photo for each part of the product. */
export const moduleLook: Record<string, Look> = {
  "clinical-management": [HeartPulse, "teal", "pressure"], "resident-management": [UserRound, "blue", "cat"], "patient-management": [HeartHandshake, "teal", "groceries"], "care-plans": [ClipboardList, "blue", "exercise"],
  "medication-management": [Pill, "teal", "meds"], "nurse-delegation": [Stethoscope, "blue", "checkup"], "staff-management": [Users, "navy", "team"], scheduling: [CalendarDays, "blue", "wheelchair"],
  evv: [MapPin, "teal", "groceries"], "documentation-forms": [FileSignature, "navy", "notes"], "billing-payroll": [Banknote, "gold", "team"], compliance: [ShieldCheck, "navy", "house"],
  "reporting-analytics": [BarChart3, "gold", "team"], communication: [MessageSquare, "blue", "wheelchair"], "family-portal": [UsersRound, "gold", "table"], "intake-admissions": [DoorOpen, "gold", "house"],
};
export const industryLook: Record<string, Look> = {
  "adult-family-homes": [House, "blue", "house"], "assisted-living": [Building2, "teal", "wheelchair"], "home-healthcare-agencies": [HeartHandshake, "gold", "groceries"],
  "nursing-homes": [Hospital, "navy", "tea"], "residential-care": [Home, "teal", "bedside"], "long-term-care": [Network, "blue", "team"],
};
export const generic: [LucideIcon, IconTone][] = [[ClipboardCheck, "blue"], [HeartPulse, "teal"], [Bell, "gold"], [BookOpen, "navy"]];
