import { useMutation, useQuery } from '@tanstack/react-query';
import type { ArtistListInput, ArtistLists } from '@deadair/sdk';

import { sdk } from './client';
import { useListWrite } from './mutation.kit';
import { queryKeys } from './query.keys';

/** Every artist list on the station, by name, each saying which shows play from it and who the library lacks. */
export function useArtistLists() {
    return useQuery({
        queryKey: queryKeys.schedule.artistLists(),
        queryFn: () => sdk.schedule.listArtistLists(),
    });
}

/** Every write answers all the lists, which are written straight into the cache. */
function useArtistListWrite<TArgs>(mutationFn: (args: TArgs) => Promise<ArtistLists>) {
    // Removing a list takes it off every show that used it, which the schedule's own answer holds.
    return useListWrite(queryKeys.schedule.artistLists(), mutationFn, [queryKeys.schedule.list()]);
}

export function useAddArtistList() {
    return useArtistListWrite((list: ArtistListInput) => sdk.schedule.addAnArtistList(list));
}

export function useChangeArtistList() {
    return useArtistListWrite(({ id, list }: { id: string; list: ArtistListInput }) => sdk.schedule.changeAnArtistList(id, list));
}

export function useRemoveArtistList() {
    return useArtistListWrite((id: string) => sdk.schedule.removeAnArtistList(id));
}

/** Who sounds like these artists, for filling a list. A mutation though it changes nothing, since it may ask other services and is asked by a press. */
export function useSuggestArtists() {
    return useMutation({ mutationFn: (artists: string[]) => sdk.schedule.suggestArtistsForAList({ artists }) });
}
