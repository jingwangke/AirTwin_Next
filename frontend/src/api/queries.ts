import { defineComponent, shallowRef, computed, reactive, defineAsyncComponent, Suspense, Teleport, h, useId, type VNodeChild } from 'vue';
import { watchLifecycle } from '../composables/lifecycle';
import { useQuery } from "@tanstack/vue-query";
import { fetchCoverage, fetchEvents, fetchLinks, fetchLogs, fetchEvidence } from './client';
export const keys = {
    console: (project: string, run: string) => ['console', project, run] as const,
    history: (project: string) => ['history', project] as const,
    result: (run: string, kind: string) => ['results', run, kind] as const,
    evidence: (id: string) => ['evidence', id] as const,
};
export function useResults(runId: string) {
    const options = { staleTime: Infinity, retry: false } as const;
    const coverage = reactive(useQuery(computed(() => ({ ...options, queryKey: keys.result(runId, 'coverage'), queryFn: ({ signal }: {
            signal: AbortSignal;
        }) => fetchCoverage(runId, signal) }))));
    const links = reactive(useQuery(computed(() => ({ ...options, queryKey: keys.result(runId, 'links'), queryFn: ({ signal }: {
            signal: AbortSignal;
        }) => fetchLinks(runId, signal) }))));
    const events = reactive(useQuery(computed(() => ({ ...options, queryKey: keys.result(runId, 'events'), queryFn: ({ signal }: {
            signal: AbortSignal;
        }) => fetchEvents(runId, signal) }))));
    const logs = reactive(useQuery(computed(() => ({ ...options, queryKey: keys.result(runId, 'logs'), queryFn: ({ signal }: {
            signal: AbortSignal;
        }) => fetchLogs(runId, signal) }))));
    return { coverage, links, events, logs };
}
export function useEvidence(suggestionId: string | undefined, enabled: boolean) {
    return reactive(useQuery(computed(() => ({ queryKey: keys.evidence(suggestionId ?? ''), queryFn: ({ signal }: {
            signal: AbortSignal;
        }) => fetchEvidence(suggestionId!, signal), enabled: Boolean(suggestionId) && enabled, staleTime: Infinity, retry: false }))));
}
