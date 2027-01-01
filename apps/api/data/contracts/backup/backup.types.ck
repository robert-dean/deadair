options {
    keys: {
        area: backup
    }
}

# A part of the station a backup can carry. Each one is a file that part of the console already exports on its own
contract BackupSection: enum(settings, plugins, ratings, lexicon, soundboards, personas, playlists, breakKinds, topics, clock, artistLists, schedule, occasions)

# What an operator has written on this station, as one file to keep or to take to another station. Each part is the file that part exports on its own, so a part copied out of a backup imports there too. Records, history, sign-ins, the running order and the value of any credential are never in it
contract StationBackup: {
    format: literal("deadair.backup") # Says the file is a station backup
    version: int(min=1) # The version of the document's shape. This station reads version 1
    takenAt: string(min=1, max=40) # When it was exported, ISO-8601
    station?: string(max=100) # The station it was taken from. Provenance only: an import writes into whichever station it runs on
    settings?: SettingsFile # The station's settings, with its credentials named and never carried
    plugins?: PluginsFile # How each plugin is set up, with its credentials named and never carried
    ratings?: RatingsFile # What the operator has said about artists, albums and songs, by name
    lexicon?: LexiconFile # The names the station says differently from how they are written
    soundboards?: SoundboardFile # The soundboards' racks and which sounds are on each. The sounds themselves are not in it
    personas?: PersonaFile # The characters, with their stories
    playlists?: array(PlaylistFile, max=1000) # The station's own playlists, one file each
    breakKinds?: BreakKindFile # The kinds of break the operator wrote
    topics?: TopicPack # What breaks can be about: news categories, places, shows and series
    clock?: ClockPack # The format clock
    artistLists?: ArtistListPack # The lists of artists shows play from
    schedule?: SchedulePack # The shows on the schedule, each naming its artist lists by name
    occasions?: OccasionPack # The days the station marks
}

# What importing one part of a backup does here, in the words the console shows
contract BackupSectionReport: {
    section: readonly BackupSection
    adding: readonly array(string) # What it adds, by name, and for one of the station's own settings the value it takes. Everything an import adds that has an off switch arrives switched off
    changing: readonly array(string) # What it changes that this station already has, by name, and for one of the station's own settings the value it replaces and the one it takes
    skipped: readonly array(string) # What this station already has, which it leaves alone
    dropped: readonly array(string) # What it cannot use, each with the reason
    notices: readonly array(string) # Anything else to know before importing, in the station's own sentences
    credentials: readonly array(string) # Credentials that were set where the file came from and are not set here, by name, each with the address it would be sent to where there is one and whether the file set that address: enter them again before relying on what needs them
}

# What a backup does to this station. The preview runs the import itself and then undoes it, so what the preview says is what the import does
contract BackupImportReport: {
    written: readonly boolean # Whether anything was kept. False on a preview
    station?: readonly string # The station the file says it was taken from
    takenAt: readonly string # When the file says it was taken
    sections: readonly array(BackupSectionReport) # One per part the file carries and the import was asked to take, in the order they are written
}
