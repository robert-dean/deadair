options {
    keys: {
        area: settings
    }
}

contract SettingGroup: enum(
    station,
    stream,
    housekeeping,
    mail,
    signin,
    telemetry,
    rotation,
    breaks,
    bulletins,
    playout,
    render,
    llm,
    analysis,
    schedule,
    personas,
    phrasings,
    providers
) # Which part of the console owns a setting. Every one of these but `schedule`, `personas`, `phrasings` and `providers` is a section of the settings page; `schedule` is edited on the schedule page, beside the timetable it describes, `personas` on the characters page, beside the names it stands behind, `phrasings` on the Voice page's Phrasings tab, beside everything else about what the station says, and `providers` on the Providers section, which draws each capability beside the plugins that answer it rather than as a form of text fields.
  # `station`, `stream` and `housekeeping` were one group until the page under it grew to thirty-one
  # fields under a single save: station identity, stream formats and HLS tuning, activity retention and
  # the sync threshold, and four passwords, each meant for a different kind of visit. The passwords
  # were a fourth group, `secrets`, until the station stopped declaring them: it seeds them itself
  # and nothing outside it holds one.
  # `signin` holds the identity providers the console offers as sign-in buttons and the allowlist of
  # who may join through one; it sits beside `mail` because both answer "how do people get in".
  # `rotation`, `breaks`, `bulletins` and `phrasings` were one group, `rotation`, until it reached
  # forty-two fields and six boxes of phrasings under a single save: what plays, how often the
  # station talks, what goes into a bulletin and the words it says, each a different visit.

# A station setting as the console needs to render it. `ConfigFieldDescriptor` is the plugins area's,
# and shared deliberately: a plugin's settings form and the station's are the same problem, and the
# console renders both with one component
contract StationSettingDescriptor: ConfigFieldDescriptor & {
    group: SettingGroup
}

# Every station setting, with what it is currently worth
contract StationSettings: {
    descriptors: array(StationSettingDescriptor)
    values: record(string, unknown) # Every NON-secret setting, with defaults filled in for whatever is not stored
    configured: record(string, boolean) # One entry per `secret` setting: whether a value is currently stored. Never the value itself
    derived: record(string, string) # One entry per setting whose EMPTY value is worked out rather than simply absent: the public URL from the address the station was deployed with, the advertised hostname from the public URL, the station's zone from this machine's, each model setting from the model plugin's own default. Also the sign-in redirect address, for the `note` that shows it, since a note holds no value of its own. What the station WOULD use with the box left empty, which is not the same as what is in force — the stored value is deliberately skipped, so a filled-in field still reports what clearing it would fall back to. A key is absent where its derivation lands on nothing. Values only: where each one comes from is in the field's own help text, which has said so since before this map existed
}

# A submitted settings form. Partial: a key that is present is written, a key that is absent is left
# alone, so a console may send one field. A secret submitted blank clears it
contract StationSettingsInput: {
    values: record(string, unknown)
}

# One identity provider row, and whether its issuer answered as one
contract SigninProviderCheck: {
    name: string(min=1, max=200) # The row's name
    label: string(max=200) # What its button says
    issuer: string(max=2000) # The issuer that was asked
    ok: boolean # Whether the issuer answered with a discovery document naming itself
    problem?: string(max=2000) # Why not, in a sentence. Absent when it answered
}

# Every identity provider row the station could read, and the ones it could not use at all
contract SigninProvidersCheck: {
    providers: array(SigninProviderCheck) # In the order the rows are listed
    unusable: array(string(max=2000)) # One sentence per row the station drops before asking anybody: a missing cell, a name that is not a slug, an issuer that is not an address
}

# Which invitation to preview
contract InvitationPreviewQuery: {
    role: enum(listener, admin) # The role the invitation would be for. Its subject, its guide link and the station's own wording differ between the two
}

# An invitation as it would be emailed now, with a sample link, inviter and date in place of a real one
contract InvitationPreview: {
    subject: string(max=2000) # The subject line
    html: string(max=500000) # The whole HTML part, as a document
    text: string(max=500000) # The plain-text part
    ownWording: boolean # Whether the station's saved subject or message was used. False when neither is set, or when what is saved cannot be used and the station's own wording is shown instead
    problem?: string(max=2000) # Why the saved wording cannot be used, in a sentence. Absent when it can, or when nothing is saved
}

# The station's settings as a file, to keep or to take to another station. Holds what an operator set
# and nothing the station worked out. A credential never travels in one: the file names which were
# set where it came from, so an import can say which to enter again. Nor do the settings that decide
# who can sign in, the mail server and the public URL among them, nor the telemetry collector with its
# headers: an import leaves those as they are
contract SettingsFile: {
    format: literal("deadair.settings") # Says the file is a settings file
    version: int(min=1) # The version of the document's shape. This station reads version 1
    values: record(string, unknown) # Every setting that was set, as the settings page reads it, keyed by the setting's key. A setting left at its default is absent, and so are the sign-in and mail server settings, the public URL and the telemetry collector
    secrets: array(string(min=1, max=300), max=500) # The keys of the credentials that were set, never their values
}
