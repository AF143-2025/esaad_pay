/** Privacy-friendly display names for counterparties: first name + initial of the last name. */
export function maskName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1].charAt(0)}.`;
}

export function counterpartyLabels(profile: { nameAr: string; nameEn: string }): { ar: string; en: string } {
  return { ar: maskName(profile.nameAr), en: maskName(profile.nameEn) };
}
