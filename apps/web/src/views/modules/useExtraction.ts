import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { api } from "@/lib/api.ts";

/**
 * Concept extraction of one module: its status (polled while it runs) and how to start it. While
 * proposals arrive and once the run is over, the module, its concepts and cards are reloaded.
 */
export function useExtraction(moduleId: string | undefined) {
  const queryClient = useQueryClient();
  const status = useQuery({
    queryKey: ["extraction", moduleId],
    queryFn: () => api.extraction(moduleId ?? ""),
    enabled: Boolean(moduleId),
    refetchInterval: (query) => (query.state.data?.state === "running" ? 1500 : false),
  });
  const start = useMutation({
    mutationFn: () => api.startExtraction(moduleId ?? ""),
    onSuccess: (data) => queryClient.setQueryData(["extraction", moduleId], data),
  });

  const s = status.data;
  const seen = useRef("");
  useEffect(() => {
    const mark = s ? `${s.state}:${s.chaptersDone}` : "";
    if (s && mark !== seen.current && (s.state === "running" || seen.current.startsWith("running"))) {
      for (const key of ["module", "modules", "concepts", "concept", "cards"]) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
    }
    seen.current = mark;
  }, [s, queryClient]);

  return { status: s, start, running: s?.state === "running" };
}
