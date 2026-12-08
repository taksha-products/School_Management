"use client";

import { useQuery } from "@tanstack/react-query";

import { ORG_CONFIG_QUERY_KEY } from "@/hooks/useOrgConfig";
import { api } from "@/lib/api";
import type { OrgGradeConfig } from "@/types/orgConfig";

/**
 * The modules switched on for the school. Read from the org config, which every signed-in
 * user of the school may load (staff included), and shared with useOrgConfig's request.
 */
export const useOrgFeatures = (): {
  enabledFeatures: string[];
  isLoading: boolean;
} => {
  const query = useQuery({
    queryKey: ORG_CONFIG_QUERY_KEY,
    queryFn: async () =>
      (await api.get<{ data: OrgGradeConfig }>("/api/organizations/config")).data.data,
    staleTime: 5 * 60 * 1000
  });

  return {
    enabledFeatures: query.data?.enabledFeatures ?? [],
    isLoading: query.isLoading
  };
};

export const useFeatureEnabled = (feature: string): boolean => {
  const { enabledFeatures, isLoading } = useOrgFeatures();
  if (isLoading) {
    return false;
  }
  return enabledFeatures.includes(feature);
};
