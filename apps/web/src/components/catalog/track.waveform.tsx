import { Box, Group, Stack, Text } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { TrackWaveform as Waveform } from '@deadair/sdk';

import { catalogTrackWaveformOptions } from '../../api/catalog.queries';
import { formatDuration } from '../shared/format.duration';

/**
 * How tall a slice's bar is, from 0 to 1: its amplitude against the record's loudest slice.
 *
 * Linear amplitude rather than the decibels themselves, which is how a waveform is read. Drawn in
 * decibels from the -60 floor, a record mastered loud fills every bar to within a few percent of the
 * next and the whole drawing is one block; in amplitude a passage 6 dB down is half the height. Against
 * the record's own peak, so a quiet master is drawn as large as a loud one: how loud a record is overall
 * is the measurement card's figure, and this is about where it is quiet.
 */
export function barHeight(level: number, loudest: number): number {
    return Math.min(1, 10 ** ((level - loudest) / 20));
}

/** A cue point, to a tenth of a second, since the trims either end are usually less than one. */
export function formatCue(ms: number): string {
    const tenths = Math.round(ms / 100);
    const minutes = Math.floor(tenths / 600);
    const seconds = ((tenths % 600) / 10).toFixed(1).padStart(4, '0');
    return `${minutes}:${seconds}`;
}

/** The drawing's own coordinate space. Stretched to the card's width, so only the ratio matters. */
const HEIGHT = 100;

/** Height of the label rows above the bars, in pixels. Two rows, so a short intro's label clears the cue-in label. */
const LABEL_ROW = 18;

/** A waveform that has everything this draws: a curve and the four points over it. */
type Drawable = Required<Pick<Waveform, 'levels' | 'spanMs' | 'cueInMs' | 'introEndMs' | 'outroStartMs' | 'cueOutMs'>>;

function drawable(waveform: Waveform | undefined): Drawable | undefined {
    if (waveform === undefined) return undefined;
    const { levels, spanMs, cueInMs, introEndMs, outroStartMs, cueOutMs } = waveform;
    if (levels === undefined || levels.length === 0 || spanMs === undefined) return undefined;
    if (cueInMs === undefined || introEndMs === undefined || outroStartMs === undefined || cueOutMs === undefined) return undefined;
    return { levels: [...levels], spanMs, cueInMs, introEndMs, outroStartMs, cueOutMs };
}

/**
 * A record's level over time, with the four cue points the station blends on drawn over it.
 *
 * What it answers is "why did the blend land there": the shaded intro is how long this record takes
 * to get underway, which caps how far it can overlap the record before it, and the shaded outro is how
 * long it spends ending, which caps the overlap after it. The dimmed ends are what the station trims.
 *
 * Draws nothing at all for a record with no curve (measured before the station kept one, or not
 * measured), and nothing while it loads or if the read fails: the figures beside it already say
 * whether the record is measured, and a second empty or error state here would say it twice.
 *
 * SVG stretched to the card rather than a canvas, so it follows the theme through CSS variables and
 * redraws at any width for free. The labels are HTML positioned in percentages over it, because text
 * inside a stretched SVG stretches with it.
 */
export function TrackWaveform({ trackId }: { trackId: string }) {
    const { t } = useTranslation('catalog');
    const waveform = drawable(useQuery(catalogTrackWaveformOptions(trackId)).data);
    if (waveform === undefined) return undefined;

    const { levels, spanMs, cueInMs, introEndMs, outroStartMs, cueOutMs } = waveform;
    const width = levels.length;
    const x = (ms: number) => (Math.min(Math.max(ms, 0), spanMs) / spanMs) * width;
    const percent = (ms: number) => `${(x(ms) / width) * 100}%`;
    const mark = (name: string, ms: number) => t('track.measurement.waveform.mark', { name, at: formatCue(ms) });
    const loudest = Math.max(...levels);

    // Left-anchored marks read rightwards from their line and right-anchored ones leftwards, so the two
    // on each row grow apart: cue in and cue out on the top row, the intro's end and the outro's start below.
    const labels = [
        { key: 'cueIn', ms: cueInMs, row: 0, anchor: 'start' },
        { key: 'cueOut', ms: cueOutMs, row: 0, anchor: 'end' },
        { key: 'introEnd', ms: introEndMs, row: 1, anchor: 'start' },
        { key: 'outroStart', ms: outroStartMs, row: 1, anchor: 'end' },
    ] as const;

    return (
        <Stack gap="xs">
            <Box pos="relative" h={LABEL_ROW * 2} aria-hidden>
                {labels.map(label => (
                    <Text
                        key={label.key}
                        size="xs"
                        className="da-num"
                        c={label.row === 0 ? 'dimmed' : undefined}
                        pos="absolute"
                        top={label.row * LABEL_ROW}
                        style={{
                            whiteSpace: 'nowrap',
                            ...(label.anchor === 'start' ? { left: percent(label.ms) } : { right: `calc(100% - ${percent(label.ms)})` }),
                        }}
                    >
                        {mark(t(`track.measurement.waveform.${label.key}`), label.ms)}
                    </Text>
                ))}
            </Box>

            <svg
                role="img"
                aria-label={`${t('track.measurement.waveform.label')}: ${labels.map(label => mark(t(`track.measurement.waveform.${label.key}`), label.ms)).join(', ')}`}
                viewBox={`0 0 ${width} ${HEIGHT}`}
                preserveAspectRatio="none"
                width="100%"
                height={96}
                style={{ display: 'block' }}
            >
                {/* The intro and the outro, the two lengths a blend is the shorter of. */}
                <rect x={x(cueInMs)} y={0} width={x(introEndMs) - x(cueInMs)} height={HEIGHT} fill="var(--da-accent-light)" />
                <rect x={x(outroStartMs)} y={0} width={x(cueOutMs) - x(outroStartMs)} height={HEIGHT} fill="var(--da-accent-light)" />

                {levels.map((level, index) => {
                    const height = barHeight(level, loudest) * HEIGHT;
                    const start = (index / width) * spanMs;
                    const trimmed = start + spanMs / width <= cueInMs || start >= cueOutMs;
                    return (
                        <rect
                            key={index}
                            x={index + 0.15}
                            width={0.7}
                            // Centred on the midline, as a waveform is read: louder reaches further both ways.
                            y={(HEIGHT - height) / 2}
                            height={Math.max(height, 0.5)}
                            fill={trimmed ? 'var(--da-border-strong)' : 'var(--da-text-secondary)'}
                        />
                    );
                })}

                {[cueInMs, introEndMs, outroStartMs, cueOutMs].map((ms, index) => (
                    <line
                        key={index}
                        x1={x(ms)}
                        x2={x(ms)}
                        y1={0}
                        y2={HEIGHT}
                        stroke="var(--da-phosphor)"
                        strokeWidth={1.5}
                        vectorEffect="non-scaling-stroke"
                        strokeDasharray={index === 0 || index === 3 ? undefined : '4 3'}
                    />
                ))}
            </svg>

            <Group justify="space-between" gap="xs">
                <Text size="xs" c="dimmed" className="da-num">
                    {formatDuration(0)}
                </Text>
                <Text size="xs" c="dimmed" className="da-num">
                    {formatDuration(spanMs)}
                </Text>
            </Group>
            <Text size="xs" c="dimmed">
                {t('track.measurement.waveform.help')}
            </Text>
        </Stack>
    );
}
