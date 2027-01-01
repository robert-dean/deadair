options {
    keys: {
        area: schedule
    }
}

# A named list of artists a show can play from, beside its brief or in place of one. Shared: one list can be used by any number of shows, and a change to it reaches them all
contract ArtistList: {
    id: readonly uuid
    name: string(min=1, max=120) # What the list is called, such as `Thrash`. For the operator, and never said on air. No two lists share a name
    artists: array(string(min=1, max=200), max=300) # Who is on it, in the order they should be listed. A name given twice is kept once, whatever its capitals or accents
    shows: readonly array(ArtistListShow) # The schedule slots that play from it, by when they start
    notHeld: readonly array(string) # Which of them the library holds no record by. Their records come from the music providers, so one the providers do not know either never airs
}

# A schedule slot that plays from an artist list
contract ArtistListShow: {
    id: string # The slot's id
    label: string # What the show is called. Empty for one nobody named
}

# Every artist list on the station, by name
contract ArtistLists: {
    lists: array(ArtistList)
}

# The artist lists as one file, as a station backup carries them. Which shows use each one is in the schedule's own file, by name
contract ArtistListPack: {
    format: literal("deadair.artist-lists") # Says the file holds artist lists
    version: int(min=1) # The version of the document's shape. This station reads version 1
    name: string(min=1, max=100) # What the file is, as whoever made it would describe it
    lists: array(record(string, unknown), max=1000) # Each with a `name` and its `artists`. One that cannot be read is left out and reported, and the rest are taken
}
