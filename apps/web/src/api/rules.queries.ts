import { useQuery } from '@tanstack/react-query';
import type {
    BlockRuleInput,
    BlockRuleList,
    GenreSeasonInput,
    GenreSeasonList,
    GenreSteerInput,
    GenreSteerReading,
    TalkDirectionInput,
    TalkDirectionReading,
} from '@deadair/sdk';

import { sdk } from './client';
import { useListWrite } from './mutation.kit';
import { queryKeys } from './query.keys';

/**
 * Half a minute, on the clock's reasoning, and for one more: whether a rule holds NOW and whether a
 * lean has run out both move with the clock rather than with anything the console did.
 */
const RULES_STALE_TIME = 30_000;

/** Every never-play rule, each saying whether it holds right now. */
export function useNeverPlayRules() {
    return useQuery({
        queryKey: queryKeys.director.rules(),
        queryFn: () => sdk.director.listNeverPlayRules(),
        staleTime: RULES_STALE_TIME,
        refetchInterval: RULES_STALE_TIME,
    });
}

/** Every rule write answers the whole list, which is written straight into the cache. */
function useRuleWrite<TArgs>(mutationFn: (args: TArgs) => Promise<BlockRuleList>) {
    return useListWrite(queryKeys.director.rules(), mutationFn);
}

export function useAddNeverPlayRule() {
    return useRuleWrite((rule: BlockRuleInput) => sdk.director.addANeverPlayRule(rule));
}

export function useChangeNeverPlayRule() {
    return useRuleWrite(({ id, rule }: { id: string; rule: BlockRuleInput }) => sdk.director.changeANeverPlayRule(id, rule));
}

export function useRemoveNeverPlayRule() {
    return useRuleWrite((id: string) => sdk.director.removeANeverPlayRule(id));
}

/** The lean in force, if any. */
export function useGenreSteer() {
    return useQuery({
        queryKey: queryKeys.director.steer(),
        queryFn: () => sdk.director.readTheGenreSteer(),
        staleTime: RULES_STALE_TIME,
        refetchInterval: RULES_STALE_TIME,
    });
}

function useSteerWrite<TArgs>(mutationFn: (args: TArgs) => Promise<GenreSteerReading>) {
    return useListWrite(queryKeys.director.steer(), mutationFn);
}

export function useSteerTowardGenres() {
    return useSteerWrite((input: GenreSteerInput) => sdk.director.steerTowardGenres(input));
}

export function useStopSteering() {
    return useSteerWrite((_: void) => sdk.director.stopSteering());
}

/** Every season, each saying whether it leans the station today. Whether one is in force moves with the clock. */
export function useGenreSeasons() {
    return useQuery({
        queryKey: queryKeys.director.seasons(),
        queryFn: () => sdk.director.listGenreSeasons(),
        staleTime: RULES_STALE_TIME,
        refetchInterval: RULES_STALE_TIME,
    });
}

/** Every season write answers the whole list, which is written straight into the cache. */
function useSeasonWrite<TArgs>(mutationFn: (args: TArgs) => Promise<GenreSeasonList>) {
    return useListWrite(queryKeys.director.seasons(), mutationFn);
}

export function useAddGenreSeason() {
    return useSeasonWrite((season: GenreSeasonInput) => sdk.director.addAGenreSeason(season));
}

export function useChangeGenreSeason() {
    return useSeasonWrite(({ id, season }: { id: string; season: GenreSeasonInput }) => sdk.director.changeAGenreSeason(id, season));
}

export function useRemoveGenreSeason() {
    return useSeasonWrite((id: string) => sdk.director.removeAGenreSeason(id));
}

/** The talk direction in force, if any. It runs out with the clock, as a lean does. */
export function useTalkDirection() {
    return useQuery({
        queryKey: queryKeys.director.direction(),
        queryFn: () => sdk.director.readTheTalkDirection(),
        staleTime: RULES_STALE_TIME,
        refetchInterval: RULES_STALE_TIME,
    });
}

function useDirectionWrite<TArgs>(mutationFn: (args: TArgs) => Promise<TalkDirectionReading>) {
    return useListWrite(queryKeys.director.direction(), mutationFn);
}

export function useDirectThePresenters() {
    return useDirectionWrite((input: TalkDirectionInput) => sdk.director.directThePresenters(input));
}

export function useStopDirecting() {
    return useDirectionWrite((_: void) => sdk.director.stopDirectingThePresenters());
}
