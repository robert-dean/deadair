import { afterEach, describe, expect, it, vi } from 'vitest';

import { barHeight, formatCue, TrackWaveform } from '../../../src/components/catalog/track.waveform';
import { render, screen, waitFor } from '../../utils/render';

const getTrackWaveform = vi.fn();

vi.mock('../../../src/api/client', () => ({
    BASE_URL: '/api',
    sdk: { catalog: { getTrackWaveform: (...args: unknown[]) => getTrackWaveform(...args) } },
}));

const TRACK_ID = '33333333-3333-4333-8333-333333333333';

/** Ten slices of a 100-second file: silence, a fade in, the body, a fade out, silence. */
const MEASURED = {
    trackId: TRACK_ID,
    cueInMs: 10_000,
    introEndMs: 20_000,
    outroStartMs: 80_000,
    cueOutMs: 90_000,
    levels: [-60, -30, -9, -9, -9, -9, -9, -9, -30, -60],
    spanMs: 100_000,
};

afterEach(() => {
    vi.clearAllMocks();
});

describe('TrackWaveform', () => {
    it('draws a bar a slice and labels the four cue points with their times', async () => {
        getTrackWaveform.mockResolvedValue(MEASURED);

        const { container } = render(<TrackWaveform trackId={TRACK_ID} />);

        expect(await screen.findByText('Cue in 0:10.0')).toBeInTheDocument();
        expect(screen.getByText('Intro ends 0:20.0')).toBeInTheDocument();
        expect(screen.getByText('Outro starts 1:20.0')).toBeInTheDocument();
        expect(screen.getByText('Cue out 1:30.0')).toBeInTheDocument();
        expect(screen.getByText('1:40')).toBeInTheDocument();

        const svg = screen.getByRole('img');
        expect(svg.getAttribute('aria-label')).toContain('Cue in 0:10.0');
        // Two shaded zones, then one bar a slice.
        expect(container.querySelectorAll('svg rect')).toHaveLength(2 + MEASURED.levels.length);
        expect(container.querySelectorAll('svg line')).toHaveLength(4);
    });

    it('places each cue line at its time on the slices', async () => {
        getTrackWaveform.mockResolvedValue(MEASURED);

        const { container } = render(<TrackWaveform trackId={TRACK_ID} />);
        await screen.findByRole('img');

        const xs = [...container.querySelectorAll('svg line')].map(line => Number(line.getAttribute('x1')));
        expect(xs).toEqual([1, 2, 8, 9]);
    });

    it('dims the slices the station trims and draws the rest in full', async () => {
        getTrackWaveform.mockResolvedValue(MEASURED);

        const { container } = render(<TrackWaveform trackId={TRACK_ID} />);
        await screen.findByRole('img');

        const fills = [...container.querySelectorAll('svg rect')].slice(2).map(bar => bar.getAttribute('fill'));
        expect(fills[0]).toBe('var(--da-border-strong)');
        expect(fills[9]).toBe('var(--da-border-strong)');
        expect(fills.slice(1, 9).every(fill => fill === 'var(--da-text-secondary)')).toBe(true);
    });

    it('draws each slice by its amplitude against the loudest, so 6 dB down is half the height', () => {
        expect(barHeight(-9, -9)).toBe(1);
        expect(barHeight(-15, -9)).toBeCloseTo(0.5, 2);
        expect(barHeight(-60, -9)).toBeLessThan(0.01);
    });

    it('labels a cue point to a tenth of a second', () => {
        expect(formatCue(540)).toBe('0:00.5');
        expect(formatCue(14_000)).toBe('0:14.0');
        expect(formatCue(333_930)).toBe('5:33.9');
        expect(formatCue(59_970)).toBe('1:00.0');
    });

    it('draws nothing for a record measured before there was a curve', async () => {
        const { levels: _levels, spanMs: _span, ...pointsOnly } = MEASURED;
        getTrackWaveform.mockResolvedValue(pointsOnly);

        const { container } = render(<TrackWaveform trackId={TRACK_ID} />);

        await waitFor(() => expect(getTrackWaveform).toHaveBeenCalled());
        expect(container.querySelector('svg')).toBeNull();
        expect(screen.queryByText(/Cue in/)).toBeNull();
    });

    it('draws nothing, and no error, when the read fails', async () => {
        getTrackWaveform.mockRejectedValue(new Error('connection reset'));

        const { container } = render(<TrackWaveform trackId={TRACK_ID} />);

        await waitFor(() => expect(getTrackWaveform).toHaveBeenCalled());
        expect(container.querySelector('svg')).toBeNull();
        expect(screen.queryByRole('alert')).toBeNull();
    });
});
