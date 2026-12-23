/** Free stock photos from Pexels (license allows commercial use). The people are models, so never present them as customers or staff. */
export const photos = {
  checkup: [7345465, "A nurse listens to an older man’s heart in his living room"],
  meds: [7551649, "A caregiver and an older man look over his pill organizer together"],
  notes: [7345460, "A nurse writes notes while talking with an older man on a sofa"],
  groceries: [7345443, "A caregiver hands groceries to a smiling older woman"],
  bedside: [7551681, "A smiling caregiver settles an older man in bed"],
  table: [7446778, "A family member helps a woman in a wheelchair with her medication at a kitchen table"],
  wheelchair: [18429371, "Two caregivers talk with an older woman in a wheelchair"],
  team: [3862094, "A team looks at a laptop together at a long table"],
  house: [40292012, "A blue American home with a front porch and rocking chairs"],
  pressure: [7345456, "A caregiver takes an older woman’s blood pressure on a sofa"],
  exercise: [7551627, "A therapist guides an older man through an arm exercise"],
  pills: [7551633, "A caregiver places pills in an older person’s hand"],
  tea: [18429571, "A caregiver pours a warm drink beside an older woman’s bed"],
  cat: [18459247, "A caregiver holds a cat for a laughing older woman in bed"],
} as const satisfies Record<string, readonly [id: number, alt: string]>;
export type PhotoName = keyof typeof photos;
export const photoUrl = (name: PhotoName) => { const id = photos[name][0]; return `https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&w=1600`; };
