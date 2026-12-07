import { useMutation, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { toast } from 'sonner';
import { t } from '@ai1panel/shared';
import { errorMessage } from './api';

/** Current node id from the `/nodes/:nodeId/...` route. */
export function useNodeId(): number {
  const { nodeId } = useParams();
  return Number(nodeId);
}

interface ActionOptions<TVars, TResult> {
  /** toast text on success; `false` disables it */
  success?: string | false | ((vars: TVars, result: TResult) => string);
  /** query keys (prefix match) to invalidate after success */
  invalidate?: QueryKey[];
  onSuccess?: (result: TResult, vars: TVars) => void;
}

/**
 * Mutation with the console's standard UX: error toast with a translated
 * message, optional success toast, and query invalidation.
 */
export function useAction<TVars = void, TResult = unknown>(fn: (vars: TVars) => Promise<TResult>, opts: ActionOptions<TVars, TResult> = {}) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async (result, vars) => {
      if (opts.success !== false) {
        const msg = typeof opts.success === 'function' ? opts.success(vars, result) : (opts.success ?? t('common.operationDone'));
        toast.success(msg);
      }
      opts.onSuccess?.(result, vars);
      await Promise.all((opts.invalidate ?? []).map((key) => qc.invalidateQueries({ queryKey: key })));
    },
    onError: (err) => {
      toast.error(errorMessage(err));
    },
  });
}

/** Standard query keys, always prefixed with the node id for node data. */
export const qk = {
  authStatus: ['auth', 'status'] as const,
  fleet: ['fleet'] as const,
  servers: ['servers'] as const,
  groups: ['groups'] as const,
  audit: (page: number) => ['audit', page] as const,
  node: (nodeId: number, ...rest: unknown[]) => ['node', nodeId, ...rest] as const,
};
