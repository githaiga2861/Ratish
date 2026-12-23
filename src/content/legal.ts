import type { LegalPage } from "./types";
/** Working drafts for an attorney to review. Bracketed text must be completed before launch. */
export const legal: LegalPage[] = [
  { slug: "terms", name: "Terms of Service", summary: "The agreement between CareSync and the organizations that use it.", sections: [
    ["Who this covers", "These terms apply between [legal entity name] and the organization that opens a CareSync workspace. The person who accepts them confirms they can do so for that organization."],
    ["Your records", "Your organization owns the records it puts into CareSync. We use them only to provide the service, as our agreements allow and as the law requires."],
    ["Your responsibilities", "You decide who has access, keep sign-in details private, and check that what your team records is accurate. CareSync supports clinical work but does not replace professional judgment."],
    ["Plans and payment", "Prices, billing periods and limits are shown before you pay. A free trial turns into the paid plan you chose when it ends, unless you cancel first. Plans renew automatically until canceled. Our payment partner handles cards and tax, and its terms apply to the payment itself."],
    ["If payment stops", "After a grace period your workspace becomes read-only. We don’t delete clinical records because of a missed payment, and you can export them."],
    ["Ending the agreement", "You can cancel at any time. We may suspend an account that puts others at risk, and will tell you why unless the law prevents it."],
    ["Liability and disputes", "[Attorney to complete: warranty, limits of liability, governing law and dispute process.]"]] },
  { slug: "privacy", name: "Privacy Policy", summary: "What we collect through this website and the service, and why.", sections: [
    ["On this website", "When you send a form we keep what you typed, the time, and a scrambled form of your network address that helps us stop abuse. We don’t use advertising trackers."],
    ["In the service", "Care organizations store resident and staff information in CareSync. We process it for them under a business associate agreement. Questions about a resident record should go to the care organization."],
    ["How we use website information", "To reply to you, set up trials and demos, and send the newsletter if you ask for it. We don’t sell personal information."],
    ["Who helps us", "The security page lists the companies we plan to use to run the service and what each one does."],
    ["How long we keep it", "[Set retention periods for website requests and account information.]"],
    ["Your choices", "You can ask to see, correct or delete what you sent through this website. Use the contact form."]] },
  { slug: "baa", name: "Business Associate Agreement", summary: "The HIPAA agreement needed before any resident information is stored.", sections: [
    ["Why it matters", "HIPAA requires a written agreement between a covered organization and a vendor that handles protected health information for it."],
    ["When we sign", "We sign one with each customer before real resident information goes into CareSync. We must also have agreements in place with our own hosting providers first."],
    ["What it covers", "Permitted uses, safeguards, reporting of incidents, subcontractors, access to records, and return or destruction of information at the end."],
    ["Request a copy", "Use the contact form and choose security as your topic. [Attorney to supply the agreement text.]"]] },
  { slug: "refunds", name: "Refund Policy", summary: "How cancellations and refunds work.", sections: [
    ["Free trial", "A payment method is required to start the 30-day trial. Nothing is charged if you cancel before the trial ends. If you don’t cancel, the plan you chose starts and renews until you cancel."],
    ["Monthly plans", "Cancel at any time. The plan stays active until the end of the month you paid for."],
    ["Yearly plans", "[Decide the refund window for yearly plans, for example 30 days.]"],
    ["Billing mistakes", "If we charged you by mistake, we return the full amount."],
    ["How to ask", "Use the contact form and include your organization name and invoice number. Please leave out resident information."]] },
  { slug: "acceptable-use", name: "Acceptable Use Policy", summary: "What CareSync may and may not be used for.", sections: [
    ["Use CareSync for care", "Record information you are allowed to hold, about people your organization serves or employs."],
    ["Don’t", "Share sign-ins, open records without a work reason, falsify care records, upload harmful files, or try to reach another organization’s information."],
    ["Security testing", "Contact us before testing. The security page explains how to report a weakness."],
    ["What happens", "We may limit or suspend access while we look into a serious problem. We keep the records available to the organization that owns them."]] },
  { slug: "accessibility", name: "Accessibility Statement", summary: "Our aim, and how to tell us when something doesn’t work for you.", sections: [
    ["Our aim", "We are building CareSync to meet WCAG 2.2 level AA. That means working by keyboard, clear contrast, and never relying on color alone."],
    ["Where we are", "We run automated checks and keyboard tests. An independent audit is planned before launch, and we have not yet claimed full conformance."],
    ["Tell us", "Use the contact form to describe the page and what went wrong. Accessibility problems are treated as defects."]] },
];
