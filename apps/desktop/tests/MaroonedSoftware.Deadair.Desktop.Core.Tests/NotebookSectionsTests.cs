using MaroonedSoftware.Deadair.Desktop.Core.Voicing;
using MaroonedSoftware.Deadair.Sdk.Models;
using Xunit;

namespace MaroonedSoftware.Deadair.Desktop.Core.Tests;

/// <summary>
/// Which section of a character's notebook lists a note.
/// </summary>
/// <remarks>
/// A note the station rested keeps the state <c>active</c>, so a notebook sorted by state alone listed
/// it as in use while the station had stopped carrying it.
/// </remarks>
public class NotebookSectionsTests
{
    private static PersonaNote Note(PersonaNoteState2 state, string? restedAt = null) => new()
    {
        Id = "n1",
        Kind = PersonaNoteKind.Trait,
        Note = "Never says good morning before four.",
        State = state,
        Origin = PersonaNoteOrigin.Model,
        CreatedAt = "2026-12-01T02:00:00Z",
        RestedAt = restedAt,
    };

    [Fact]
    public void AnActiveNoteTheStationRestedIsListedUnderResting_NotInUse() =>
        Assert.Equal(NotebookSection.Resting, NotebookSections.Of(Note(PersonaNoteState2.Active, "2026-12-17T03:00:00Z")));

    [Fact]
    public void AnActiveNoteWithNoRestIsInUse() =>
        Assert.Equal(NotebookSection.InUse, NotebookSections.Of(Note(PersonaNoteState2.Active)));

    [Fact]
    public void AProposalIsProposed() =>
        Assert.Equal(NotebookSection.Proposed, NotebookSections.Of(Note(PersonaNoteState2.Suggested)));

    [Fact]
    public void ARejectedNoteIsTurnedDown_EvenIfItWasRestedOnce() =>
        Assert.Equal(NotebookSection.TurnedDown, NotebookSections.Of(Note(PersonaNoteState2.Rejected, "2026-12-17T03:00:00Z")));
}
