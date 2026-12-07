import { Organization } from "../models/Organization";

const SMALL_WORDS = new Set(["the", "of", "and", "for"]);

/**
 * A short school prefix for staff IDs, from the school's name: the initials of its words
 * ("Greenfield Public School" -> GPS, at most 4 letters), or the first three letters of a
 * one-word name ("Riverside" -> RIV). Falls back to SCH.
 */
export const schoolInitials = (name: string): string => {
  const words = name
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter((word) => word && !SMALL_WORDS.has(word.toLowerCase()));
  if (words.length === 0) return "SCH";
  if (words.length === 1) return words[0].slice(0, 3);
  return words
    .map((word) => word[0])
    .join("")
    .slice(0, 4);
};

export const slugifyOrgName = (name: string): string =>
  name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

export const generateUniqueOrgCode = async (name: string): Promise<string> => {
  const year = new Date().getFullYear();
  const base = slugifyOrgName(name) || "org";
  let code = `${base}-${year}`;
  let suffix = 0;

  while (await Organization.exists({ code })) {
    suffix += 1;
    code = `${base}-${year}-${suffix}`;
  }

  return code;
};
