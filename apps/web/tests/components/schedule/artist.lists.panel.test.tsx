// Artist lists on the Programme page. What is pinned: a row says how many artists, which shows use it and
// who the library lacks; the form reads a pasted list, one artist per line, each once; and removing a list
// says which shows lose it before it happens.

import { afterEach, describe, expect, it, vi } from 'vitest';

import { artistsOfLines, canSaveArtistList, MAX_LIST_ARTISTS } from '../../../src/components/schedule/artist.lists.edits';
import { ArtistListsPanel } from '../../../src/components/schedule/artist.lists.panel';
import { render, screen, setupUser, waitFor, within } from '../../utils/render';

const listArtistLists = vi.fn();
const addAnArtistList = vi.fn();
const changeAnArtistList = vi.fn();
const removeAnArtistList = vi.fn();
const suggestArtistsForAList = vi.fn();

vi.mock('../../../src/api/client', () => ({
    sdk: {
        schedule: {
            listArtistLists: () => listArtistLists(),
            addAnArtistList: (body: unknown) => addAnArtistList(body),
            changeAnArtistList: (id: string, body: unknown) => changeAnArtistList(id, body),
            removeAnArtistList: (id: string) => removeAnArtistList(id),
            suggestArtistsForAList: (body: unknown) => suggestArtistsForAList(body),
        },
    },
}));

afterEach(() => {
    vi.resetAllMocks();
});

const thrash = {
    id: 'l1',
    name: 'Thrash',
    artists: ['Kreator', 'Sodom', 'Amon Amarth'],
    notHeld: ['Amon Amarth'],
    shows: [
        { id: 's1', label: 'The Boneyard' },
        { id: 's2', label: 'The Boneyard' },
        { id: 's3', label: '' },
    ],
};
const answer = { lists: [thrash, { id: 'l2', name: 'Spare', artists: ['Tool'], notHeld: [], shows: [] }] };

describe('ArtistListsPanel', () => {
    it('says how many artists, each show once by name, and who the library lacks', async () => {
        listArtistLists.mockResolvedValue(answer);
        render(<ArtistListsPanel />);

        expect(await screen.findByText('3 artists · used by The Boneyard, Untitled')).toBeInTheDocument();
        expect(
            screen.getByText('Not in your library, so they play only if the station may play records it does not own yet: Amon Amarth'),
        ).toBeInTheDocument();
        expect(screen.getByText('1 artist · no show uses it yet')).toBeInTheDocument();
    });

    it('says so when there are none', async () => {
        listArtistLists.mockResolvedValue({ lists: [] });
        render(<ArtistListsPanel />);

        expect(await screen.findByText('No artist lists')).toBeInTheDocument();
    });

    it('adds a pasted list, one artist per line and each once', async () => {
        const user = setupUser();
        listArtistLists.mockResolvedValue({ lists: [] });
        addAnArtistList.mockResolvedValue(answer);
        render(<ArtistListsPanel />);

        const save = await screen.findByRole('button', { name: 'Add list' });
        expect(save).toBeDisabled();
        await user.type(screen.getByRole('textbox', { name: 'Name' }), ' Thrash ');
        await user.click(screen.getByRole('textbox', { name: 'Artists' }));
        await user.paste('Kreator\n\n  Sodom \nKREATOR\r\nCrosby, Stills & Nash');
        expect(screen.getByText('3 artists')).toBeInTheDocument();
        await user.click(save);

        await waitFor(() => expect(addAnArtistList).toHaveBeenCalledWith({ name: 'Thrash', artists: ['Kreator', 'Sodom', 'Crosby, Stills & Nash'] }));
        expect(await screen.findByText('Thrash')).toBeInTheDocument();
    });

    it('opens one for editing and saves it in place', async () => {
        const user = setupUser();
        listArtistLists.mockResolvedValue(answer);
        changeAnArtistList.mockResolvedValue(answer);
        render(<ArtistListsPanel />);

        await user.click(await screen.findByRole('button', { name: 'Edit Thrash' }));
        expect(screen.getByRole('textbox', { name: 'Artists' })).toHaveValue('Kreator\nSodom\nAmon Amarth');
        await user.click(screen.getByRole('button', { name: 'Save' }));

        await waitFor(() => expect(changeAnArtistList).toHaveBeenCalledWith('l1', { name: 'Thrash', artists: thrash.artists }));
    });

    it('names the shows that lose a list before removing it', async () => {
        const user = setupUser();
        listArtistLists.mockResolvedValue(answer);
        removeAnArtistList.mockResolvedValue({ lists: [] });
        render(<ArtistListsPanel />);

        await user.click(await screen.findByRole('button', { name: 'Remove Thrash' }));
        const dialog = await screen.findByRole('dialog', { name: 'Remove Thrash?' });
        expect(dialog).toHaveTextContent('These shows stop playing from it: The Boneyard, Untitled.');
        expect(removeAnArtistList).not.toHaveBeenCalled();

        await user.click(within(dialog).getByRole('button', { name: 'Remove' }));
        await waitFor(() => expect(removeAnArtistList).toHaveBeenCalledWith('l1'));
    });
});

describe('suggesting artists', () => {
    const suggestions = [
        { name: 'Exodus', held: true, like: ['Kreator', 'Sodom', 'Amon Amarth', 'Slayer', 'Testament'] },
        { name: 'Tankard', held: false, like: ['Kreator'] },
    ];

    it('adds only the ones ticked, to the box, and saves nothing until the list is saved', async () => {
        const user = setupUser();
        listArtistLists.mockResolvedValue(answer);
        changeAnArtistList.mockResolvedValue(answer);
        suggestArtistsForAList.mockResolvedValue({ suggestions, unasked: 2, canAsk: true });
        render(<ArtistListsPanel />);

        await user.click(await screen.findByRole('button', { name: 'Edit Thrash' }));
        await user.click(screen.getByRole('button', { name: 'Suggest artists' }));
        expect(suggestArtistsForAList).toHaveBeenCalledWith({ artists: thrash.artists });

        const exodus = await screen.findByRole('checkbox', { name: /Exodus/ });
        expect(screen.getByText('Like Kreator, Sodom, Amon Amarth and 2 more')).toBeInTheDocument();
        expect(screen.getAllByText('In your library')).toHaveLength(1);
        expect(screen.getByText(/2 artists on this list have not been looked up yet/)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Add 0 artists' })).toBeDisabled();

        await user.click(exodus);
        await user.click(screen.getByRole('button', { name: 'Add 1 artist' }));
        expect(screen.getByRole('textbox', { name: 'Artists' })).toHaveValue('Kreator\nSodom\nAmon Amarth\nExodus');
        expect(screen.queryByRole('checkbox', { name: /Exodus/ })).not.toBeInTheDocument();
        expect(screen.getByRole('checkbox', { name: /Tankard/ })).not.toBeChecked();
        expect(changeAnArtistList).not.toHaveBeenCalled();

        await user.click(screen.getByRole('button', { name: 'Save' }));
        await waitFor(() => expect(changeAnArtistList).toHaveBeenCalledWith('l1', { name: 'Thrash', artists: [...thrash.artists, 'Exodus'] }));
    });

    it('drops the suggestions once a new list is saved, so they are not offered for the next one', async () => {
        const user = setupUser();
        listArtistLists.mockResolvedValue({ lists: [] });
        addAnArtistList.mockResolvedValue({ lists: [] });
        suggestArtistsForAList.mockResolvedValue({ suggestions, unasked: 0, canAsk: true });
        render(<ArtistListsPanel />);

        await user.type(await screen.findByRole('textbox', { name: 'Name' }), 'Thrash');
        await user.type(screen.getByRole('textbox', { name: 'Artists' }), 'Kreator');
        await user.click(screen.getByRole('button', { name: 'Suggest artists' }));
        await screen.findByRole('checkbox', { name: /Exodus/ });
        await user.click(screen.getByRole('button', { name: 'Add list' }));
        await waitFor(() => expect(screen.queryByRole('checkbox', { name: /Exodus/ })).not.toBeInTheDocument());
    });

    it('waits for somebody on the list, and says when no plugin can answer', async () => {
        const user = setupUser();
        listArtistLists.mockResolvedValue({ lists: [] });
        suggestArtistsForAList.mockResolvedValue({ suggestions: [], unasked: 1, canAsk: false });
        render(<ArtistListsPanel />);

        const button = await screen.findByRole('button', { name: 'Suggest artists' });
        expect(button).toBeDisabled();
        await user.type(screen.getByRole('textbox', { name: 'Artists' }), 'Kreator');
        await user.click(button);
        expect(await screen.findByText(/No similarity plugin is on/)).toBeInTheDocument();
    });
});

describe('the artist list form', () => {
    it('needs a name and somebody on the list, and no more than one list holds', () => {
        expect(canSaveArtistList({ name: 'Thrash', artists: 'Kreator' })).toBe(true);
        expect(canSaveArtistList({ name: ' ', artists: 'Kreator' })).toBe(false);
        expect(canSaveArtistList({ name: 'Thrash', artists: ' \n ' })).toBe(false);
        const many = Array.from({ length: MAX_LIST_ARTISTS + 1 }, (_, index) => `Act ${index}`).join('\n');
        expect(artistsOfLines(many)).toHaveLength(MAX_LIST_ARTISTS + 1);
        expect(canSaveArtistList({ name: 'Thrash', artists: many })).toBe(false);
    });
});
