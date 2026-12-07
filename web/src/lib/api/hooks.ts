"use client";

import { useMutation, useQuery, useQueryClient, type UseQueryOptions } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, ApiError, newIdempotencyKey, type RequestOptions } from "./client";

type Query = RequestOptions["query"];

/** useApi reads a GET endpoint. The query key is the path plus its query. */
export function useApi<T>(
  path: string | null,
  query?: Query,
  options?: Omit<UseQueryOptions<T, ApiError>, "queryKey" | "queryFn">,
) {
  return useQuery<T, ApiError>({
    queryKey: [path, query ?? {}],
    queryFn: ({ signal }) => api<T>(path as string, { query, signal }),
    enabled: path !== null && (options?.enabled ?? true),
    ...options,
  });
}

interface MutateOptions<I, O> {
  method?: string;
  /** path or a function building it from the input */
  path: string | ((input: I) => string);
  /** cache prefixes to refresh afterwards, e.g. ["/absences", "/dashboard"] */
  invalidate?: string[];
  success?: string | ((out: O) => string);
  onSuccess?: (out: O, input: I) => void;
  /** do not show a toast on error (the form shows field errors itself) */
  silentFields?: boolean;
}

/** useMutate sends a write with an idempotency key and shows the outcome as a toast. */
export function useMutate<I = unknown, O = unknown>(opts: MutateOptions<I, O>) {
  const qc = useQueryClient();
  return useMutation<O, ApiError, I>({
    mutationFn: (input: I) => {
      const path = typeof opts.path === "function" ? opts.path(input) : opts.path;
      const hasBody = input !== undefined && input !== null && opts.method !== "DELETE";
      return api<O>(path, {
        method: opts.method || "POST",
        body: hasBody ? input : undefined,
        idempotencyKey: newIdempotencyKey(),
      });
    },
    onSuccess: (out, input) => {
      for (const prefix of opts.invalidate ?? []) {
        qc.invalidateQueries({
          predicate: (q) => typeof q.queryKey[0] === "string" && (q.queryKey[0] as string).startsWith(prefix),
        });
      }
      if (opts.success) toast.success(typeof opts.success === "function" ? opts.success(out) : opts.success);
      opts.onSuccess?.(out, input);
    },
    onError: (err) => {
      if (opts.silentFields && Object.keys(err.fields).length > 0) return;
      toast.error(err.message, err.demoReadOnly ? { id: "demo-read-only" } : undefined);
    },
  });
}
