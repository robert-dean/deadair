import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { sdk } from './client';
import { queryKeys } from './query.keys';

/**
 * The devices the signed-in account is signed in on, and ending them.
 *
 * Every mutation is `retry: false`: ending a session is done or it is not, and a retry behind the
 * person's back after an answer that went missing would only be refused as a session that is gone.
 * Each one answers in terms of the whole list again, so it invalidates rather than patches.
 */

export const mySessionsOptions = queryOptions({
    queryKey: queryKeys.auth.sessions(),
    queryFn: () => sdk.authentication.sessions.listMySessions(),
});

/** Every device this account is signed in on, newest first, with this one marked `isCurrent`. */
export function useMySessions() {
    return useQuery(mySessionsOptions);
}

/** Signs one of this account's other devices out. */
export function useEndMySession() {
    const queryClient = useQueryClient();
    return useMutation({
        retry: false,
        mutationFn: (sessionToken: string) => sdk.authentication.sessions.endMySession(sessionToken),
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: queryKeys.auth.sessions() });
        },
    });
}

/** Signs out every device but this one. Answers how many were ended. */
export function useSignOutMyOtherSessions() {
    const queryClient = useQueryClient();
    return useMutation({
        retry: false,
        mutationFn: () => sdk.authentication.sessions.signOutMyOtherSessions(),
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: queryKeys.auth.sessions() });
        },
    });
}
