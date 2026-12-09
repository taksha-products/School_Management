/** Fixed end of every bus trip when a bus has no explicit route source. */
export const DEFAULT_SCHOOL_LABEL = "School";

const clean = (value: string | null | undefined): string => (value ?? "").trim();

/** Display name of the school end of the route (the bus route source, "School" by default). */
export const resolveSchoolLabel = (routeSource?: string | null): string =>
  clean(routeSource) || DEFAULT_SCHOOL_LABEL;

/**
 * Evening drop stop for a student. The school is a fixed point, so the evening drop is the
 * student's own stop unless a different stop was saved. Older records stored the school
 * (or nothing) as the drop; those resolve to the pickup stop.
 */
export const resolveEveningDrop = (
  pickupStop?: string | null,
  dropStop?: string | null,
  routeSource?: string | null
): string | undefined => {
  const pickup = clean(pickupStop);
  const drop = clean(dropStop);
  const school = resolveSchoolLabel(routeSource).toLowerCase();

  if (!drop || drop.toLowerCase() === school || drop.toLowerCase() === DEFAULT_SCHOOL_LABEL.toLowerCase()) {
    return pickup || undefined;
  }
  return drop;
};
