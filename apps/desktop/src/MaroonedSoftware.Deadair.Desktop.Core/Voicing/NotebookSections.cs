using MaroonedSoftware.Deadair.Sdk.Models;

namespace MaroonedSoftware.Deadair.Desktop.Core.Voicing;

/// <summary>Where a note in a character's notebook is listed.</summary>
public enum NotebookSection
{
    /// <summary>Written by the nightly pass and waiting on a person.</summary>
    Proposed,

    /// <summary>Carried into the character's breaks.</summary>
    InUse,

    /// <summary>Rested by the station because its breaks were disliked; one way back, Use again.</summary>
    Resting,

    /// <summary>Kept rather than deleted, so the pass does not propose it again.</summary>
    TurnedDown,
}

/// <summary>
/// Which section of the notebook a note belongs in, the web console's rule.
/// </summary>
/// <remarks>
/// A rested note keeps the state <c>active</c>: the decay pass (<c>personas.noteDecay</c>) records its
/// verdict as <c>restedAt</c> and leaves the state alone, so sorting by state alone lists it as in use
/// when the station has stopped carrying it. Setting it active again, or editing it, clears the rest.
/// </remarks>
public static class NotebookSections
{
    public static NotebookSection Of(PersonaNote note)
    {
        ArgumentNullException.ThrowIfNull(note);

        return note.State switch
        {
            PersonaNoteState2.Suggested => NotebookSection.Proposed,
            PersonaNoteState2.Active when note.RestedAt is not null => NotebookSection.Resting,
            PersonaNoteState2.Active => NotebookSection.InUse,
            _ => NotebookSection.TurnedDown,
        };
    }
}
