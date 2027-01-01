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
    notHeld: readonly array(string) # Which of them the library holds no record by. Their records come from the music providers, so one the providers do not know either never airs
}

# Every artist list on the station, by name
contract ArtistLists: {
    lists: array(ArtistList)
}
