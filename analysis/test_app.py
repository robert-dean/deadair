"""The plumbing in `app.py` that can be exercised without HTTP or a decoder.

Almost everything in that file is a subprocess, a socket or a thread pool, and is
covered end to end by the station rather than here. What is left is the handful
of pure parses -- and one of them runs ONLY in the container, on a kernel the
machine this is written on does not have, which is the case worth a test more
than any of the others.

    python3 -m pytest analysis/test_app.py
"""

from __future__ import annotations

import subprocess

import numpy as np
import pytest

import app
from app import AnalysisError, Decoded, Probed, _analyze, _join, _trim, resident_mb_in
from loudness import CURVE_SLICES
from measure import CuePoints

# Trimmed from a real `/proc/self/status`, keeping the neighbours that make the
# parse non-trivial: `VmRSS` is not the first line, and three other keys start
# with the same four characters.
STATUS = """Name:\tpython3
State:\tS (sleeping)
VmPeak:\t  982416 kB
VmSize:\t  914880 kB
VmHWM:\t  187364 kB
VmRSS:\t  121244 kB
RssAnon:\t   93820 kB
Threads:\t6
"""


@pytest.fixture(autouse=True)
def _no_beat_tracker_by_default(monkeypatch: pytest.MonkeyPatch) -> None:
    # The CI job has no torch, and these tests are about the rest of the answer.
    monkeypatch.setattr(app, "BEATS_ON", False)


def _a_record(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(app, "_download", lambda url: ("/no/such/file", True))
    monkeypatch.setattr(app, "_probe", lambda path: Probed(channels=2, tags={}))
    _stub_decode(monkeypatch, channels=2)


def test_a_tempo_joins_the_rest_of_the_answer(monkeypatch: pytest.MonkeyPatch) -> None:
    _a_record(monkeypatch)
    monkeypatch.setattr(app, "BEATS_ON", True)
    beats = np.arange(0.0, 59.0, 0.5)
    logits = np.full(3000, -8.0)
    logits[np.rint(beats * 50).astype(int)] = 6.0
    monkeypatch.setattr(app.beat_model, "track_signal", lambda signal: (beats, beats[::4], logits))
    monkeypatch.setattr(app, "measure", lambda samples, rate: CuePoints(0, 1000, 50_000, 60_000))

    data = _analyze("https://example.invalid/track.flac", None)["data"]

    assert abs(data["bpm"] - 120.0) < 0.5
    assert data["beatConfidence"] > 0.8
    assert data["downbeats"][:2] == [0, 2000]
    assert data["cueOut"] == 60_000


def test_a_failing_beat_tracker_costs_the_tempo_and_nothing_else(monkeypatch: pytest.MonkeyPatch) -> None:
    _a_record(monkeypatch)
    monkeypatch.setattr(app, "BEATS_ON", True)
    monkeypatch.setattr(app.beat_model, "track_signal", lambda signal: (_ for _ in ()).throw(RuntimeError("no weights")))

    result = _analyze("https://example.invalid/track.flac", 1000)

    assert result["complete"] is True
    assert result["durationMs"] == 1000
    assert "cueIn" in result["data"]
    assert "bpm" not in result["data"]


def test_a_signal_that_cannot_be_prepared_costs_the_tempo_and_nothing_else(monkeypatch: pytest.MonkeyPatch) -> None:
    _a_record(monkeypatch)
    monkeypatch.setattr(app, "BEATS_ON", True)
    monkeypatch.setattr(app.beat_model, "model_signal", lambda samples: (_ for _ in ()).throw(MemoryError()))

    data = _analyze("https://example.invalid/track.flac", None)["data"]

    assert "cueIn" in data and "bpm" not in data


def test_a_record_with_no_pulse_has_no_tempo_fields(monkeypatch: pytest.MonkeyPatch) -> None:
    _a_record(monkeypatch)
    monkeypatch.setattr(app, "BEATS_ON", True)
    monkeypatch.setattr(app.beat_model, "track_signal", lambda signal: (np.array([]), np.array([]), np.full(50, -8.0)))

    data = _analyze("https://example.invalid/track.flac", None)["data"]

    assert not {"bpm", "beatConfidence", "downbeats"} & set(data)


def test_a_record_past_the_limit_keeps_its_measurement_and_skips_the_model(monkeypatch: pytest.MonkeyPatch) -> None:
    _a_record(monkeypatch)
    monkeypatch.setattr(app, "BEATS_ON", True)
    monkeypatch.setattr(app, "BEATS_MAX_SECONDS", 0)
    monkeypatch.setattr(app.beat_model, "track_signal", lambda signal: pytest.fail("the model ran"))

    data = _analyze("https://example.invalid/track.flac", None)["data"]

    assert "cueIn" in data and "bpm" not in data


def test_switched_off_it_never_touches_the_model(monkeypatch: pytest.MonkeyPatch) -> None:
    _a_record(monkeypatch)
    monkeypatch.setattr(app.beat_model, "track_signal", lambda signal: pytest.fail("the model ran"))

    assert "bpm" not in _analyze("https://example.invalid/track.flac", None)["data"]


def _a_sounding_record(monkeypatch: pytest.MonkeyPatch, hz: float = 440.0) -> None:
    """Thirty seconds of a tone in both channels: long enough to have a brightness."""
    monkeypatch.setattr(app, "_download", lambda url: ("/no/such/file", True))
    monkeypatch.setattr(app, "_probe", lambda path: Probed(channels=2, tags={}))
    t = np.arange(30 * app.SAMPLE_RATE) / app.SAMPLE_RATE
    tone = (0.5 * np.sin(2 * np.pi * hz * t)).astype(np.float32)
    decoded = Decoded(samples=np.stack([tone, tone], axis=1), duration_ms=30_000)
    monkeypatch.setattr(app, "_decode", lambda path, channels: decoded)


def test_a_brightness_joins_the_rest_of_the_answer(monkeypatch: pytest.MonkeyPatch) -> None:
    _a_sounding_record(monkeypatch, hz=440.0)

    data = _analyze("https://example.invalid/track.flac", None)["data"]

    assert abs(data["brightnessHz"] - 440.0) < 5.0
    assert "cueIn" in data and "integratedLufs" in data


def test_a_brightness_is_measured_with_the_beat_tracker_switched_off(monkeypatch: pytest.MonkeyPatch) -> None:
    # The autouse fixture has switched it off; brightness reads the same signal and must not care.
    _a_sounding_record(monkeypatch)
    monkeypatch.setattr(app.beat_model, "track_signal", lambda signal: pytest.fail("the model ran"))

    assert "brightnessHz" in _analyze("https://example.invalid/track.flac", None)["data"]


def test_a_record_past_the_beat_limit_still_has_a_brightness(monkeypatch: pytest.MonkeyPatch) -> None:
    _a_sounding_record(monkeypatch)
    monkeypatch.setattr(app, "BEATS_ON", True)
    monkeypatch.setattr(app, "BEATS_MAX_SECONDS", 0)
    monkeypatch.setattr(app.beat_model, "track_signal", lambda signal: pytest.fail("the model ran"))

    data = _analyze("https://example.invalid/track.flac", None)["data"]

    assert "brightnessHz" in data and "bpm" not in data


def test_a_failing_brightness_pass_costs_the_brightness_and_nothing_else(monkeypatch: pytest.MonkeyPatch) -> None:
    _a_sounding_record(monkeypatch)
    monkeypatch.setattr(app, "brightness_hz", lambda signal: (_ for _ in ()).throw(RuntimeError("broken")))

    result = _analyze("https://example.invalid/track.flac", 30_000)

    assert result["complete"] is True
    assert "cueIn" in result["data"] and "integratedLufs" in result["data"]
    assert "brightnessHz" not in result["data"]


def test_a_signal_that_cannot_be_prepared_costs_the_brightness_too_and_nothing_else(monkeypatch: pytest.MonkeyPatch) -> None:
    _a_sounding_record(monkeypatch)
    monkeypatch.setattr(app.beat_model, "model_signal", lambda samples: (_ for _ in ()).throw(MemoryError()))

    data = _analyze("https://example.invalid/track.flac", None)["data"]

    assert "cueIn" in data and "integratedLufs" in data
    assert "brightnessHz" not in data


def test_a_loudness_curve_joins_the_rest_of_the_answer(monkeypatch: pytest.MonkeyPatch) -> None:
    _a_sounding_record(monkeypatch)

    result = _analyze("https://example.invalid/track.flac", None)

    # A 0.5 sine in both channels is -9 dBFS in every slice, and the slices span `durationMs`.
    assert result["data"]["loudnessCurve"] == [-9] * CURVE_SLICES
    assert result["durationMs"] == 30_000


def test_a_loudness_curve_survives_a_failing_beat_tracker(monkeypatch: pytest.MonkeyPatch) -> None:
    _a_sounding_record(monkeypatch)
    monkeypatch.setattr(app, "BEATS_ON", True)
    monkeypatch.setattr(app.beat_model, "track_signal", lambda signal: (_ for _ in ()).throw(RuntimeError("no weights")))

    assert "loudnessCurve" in _analyze("https://example.invalid/track.flac", None)["data"]


def test_a_silent_record_has_no_brightness(monkeypatch: pytest.MonkeyPatch) -> None:
    _a_record(monkeypatch)

    assert "brightnessHz" not in _analyze("https://example.invalid/track.flac", None)["data"]


def test_reads_the_resident_line_and_not_a_neighbour():
    # 121244 kB, and the neighbours above and below it are both larger figures
    # that a looser match would take instead.
    assert resident_mb_in(STATUS) == 118.4


def test_says_nothing_for_a_body_without_the_line():
    # Every kernel that serves a `status` file in another shape. Absent is the
    # answer, and `/health` then omits the field rather than reporting a zero
    # that reads as a process using no memory.
    assert resident_mb_in("Name:\tpython3\nState:\tS (sleeping)\n") is None


def test_says_nothing_for_an_empty_body():
    assert resident_mb_in("") is None


def test_says_nothing_for_a_line_it_cannot_parse():
    # Belt and braces: the format is stable and this is what keeps a surprise in
    # it from throwing inside a health check, which is the one endpoint that has
    # to answer when everything else is broken.
    assert resident_mb_in("VmRSS:\tplenty\n") is None
    assert resident_mb_in("VmRSS:\n") is None


def test_trim_does_not_raise_off_glibc():
    # This machine is macOS: there is no `libc.so.6`, so the module-level
    # resolution in `app.py` already failed to find the symbol and fell back to
    # a no-op. The value of the guard is exactly this -- the import above did
    # not crash, and calling the no-op does not either.
    _trim()


def _spy_trim(monkeypatch: pytest.MonkeyPatch) -> list[None]:
    """Replace `app._trim` with one that records every call, in place."""
    calls: list[None] = []
    monkeypatch.setattr(app, "_trim", lambda: calls.append(None))
    return calls


def _stub_decode(monkeypatch: pytest.MonkeyPatch, *, channels: int = 1) -> None:
    """A one-frame silent decode, standing in for ffmpeg."""
    silence = Decoded(samples=np.zeros((app.SAMPLE_RATE, channels), dtype=np.float32), duration_ms=1000)
    monkeypatch.setattr(app, "_decode", lambda path, channels: silence)


def _stub_encode(monkeypatch: pytest.MonkeyPatch) -> None:
    """A stand-in for the FLAC encoder, which is ffmpeg too.

    The join tests are about when the pool of downloads is freed, not about
    what the encoder makes of the result, and the CI runner has no ffmpeg.
    """
    monkeypatch.setattr(app, "_encode_flac", lambda samples, channels: b"fLaC")


def test_analyze_trims_after_a_successful_decode(monkeypatch: pytest.MonkeyPatch) -> None:
    calls = _spy_trim(monkeypatch)
    monkeypatch.setattr(app, "_download", lambda url: ("/no/such/file", True))
    monkeypatch.setattr(app, "_probe", lambda path: Probed(channels=1, tags={}))
    _stub_decode(monkeypatch)

    result = _analyze("https://example.invalid/track.flac", None)

    # Exactly once: this is the ONE decode this call made, not once per worker
    # or once per request regardless of what happened.
    assert len(calls) == 1
    assert result["complete"] is True


def test_analyze_trims_even_when_the_decode_fails(monkeypatch: pytest.MonkeyPatch) -> None:
    # The whole point of putting it in `finally`: a track that fails to decode
    # still freed whatever ffmpeg and the download buffer allocated, and the
    # next request should not inherit that.
    calls = _spy_trim(monkeypatch)
    monkeypatch.setattr(app, "_download", lambda url: ("/no/such/file", True))
    monkeypatch.setattr(app, "_probe", lambda path: Probed(channels=1, tags={}))
    monkeypatch.setattr(app, "_decode", lambda path, channels: (_ for _ in ()).throw(AnalysisError("undecodable", "boom")))

    with pytest.raises(AnalysisError):
        _analyze("https://example.invalid/track.flac", None)

    assert len(calls) == 1


def test_join_trims_once_after_decoding_every_part(monkeypatch: pytest.MonkeyPatch) -> None:
    calls = _spy_trim(monkeypatch)
    paths = iter(["/no/such/a", "/no/such/b"])
    monkeypatch.setattr(app, "_download", lambda url: (next(paths), True))
    monkeypatch.setattr(app, "_probe", lambda path: Probed(channels=1, tags={}))
    _stub_decode(monkeypatch)
    _stub_encode(monkeypatch)

    audio, length_ms = _join(["https://example.invalid/a.flac", "https://example.invalid/b.flac"], 0, False, [])

    # One trim for the whole join, not one per part -- the pool of downloads is
    # freed together in the same `finally`, after the last part is decoded.
    assert len(calls) == 1
    assert length_ms > 0
    assert audio


def test_join_trims_even_when_a_later_part_fails_to_decode(monkeypatch: pytest.MonkeyPatch) -> None:
    calls = _spy_trim(monkeypatch)
    paths = iter(["/no/such/a", "/no/such/b"])
    monkeypatch.setattr(app, "_download", lambda url: (next(paths), True))
    monkeypatch.setattr(app, "_probe", lambda path: Probed(channels=1, tags={}))

    decode_calls = {"n": 0}

    def failing_decode(path: str, channels: int) -> Decoded:
        decode_calls["n"] += 1
        if decode_calls["n"] == 2:
            raise AnalysisError("undecodable", "boom")
        return Decoded(samples=np.zeros((app.SAMPLE_RATE, channels), dtype=np.float32), duration_ms=1000)

    monkeypatch.setattr(app, "_decode", failing_decode)

    with pytest.raises(AnalysisError):
        _join(["https://example.invalid/a.flac", "https://example.invalid/b.flac"], 0, False, [])

    assert len(calls) == 1


def test_join_turns_a_part_by_its_own_gain(monkeypatch: pytest.MonkeyPatch) -> None:
    # A sting between two takes arrives at a level judged against the words, so
    # the gain lands on THAT part and leaves the takes alone.
    _spy_trim(monkeypatch)
    paths = iter(["/no/such/a", "/no/such/b"])
    monkeypatch.setattr(app, "_download", lambda url: (next(paths), True))
    monkeypatch.setattr(app, "_probe", lambda path: Probed(channels=1, tags={}))
    monkeypatch.setattr(
        app,
        "_decode",
        lambda path, channels: Decoded(samples=np.full((app.SAMPLE_RATE, channels), 0.5, dtype=np.float32), duration_ms=1000),
    )

    encoded: list[np.ndarray] = []

    def encode(samples: np.ndarray, channels: int) -> bytes:
        encoded.append(samples)
        return b"fLaC"

    monkeypatch.setattr(app, "_encode_flac", encode)

    _join(["https://example.invalid/a.flac", "https://example.invalid/b.flac"], 0, False, [], [0.0, -6.0])

    joined = encoded[0]
    assert float(np.max(np.abs(joined[: app.SAMPLE_RATE]))) == pytest.approx(0.5, rel=1e-4)
    assert float(np.max(np.abs(joined[app.SAMPLE_RATE :]))) == pytest.approx(0.5 * 10 ** (-6 / 20), rel=1e-4)


def test_decode_reads_one_pipe_and_still_reports_ffmpegs_error(monkeypatch: pytest.MonkeyPatch) -> None:
    """Two pipes make `subprocess` hold the whole decode twice while it joins them."""
    seen: dict = {}

    def fake_run(command: list[str], **kwargs: object) -> subprocess.CompletedProcess:
        seen.update(kwargs)
        kwargs["stderr"].write(b"Invalid data found when processing input\n")  # type: ignore[attr-defined]
        return subprocess.CompletedProcess(command, 1, stdout=b"")

    monkeypatch.setattr(app.subprocess, "run", fake_run)

    with pytest.raises(AnalysisError) as raised:
        app._decode("/nope", 2)

    assert seen["stdout"] == subprocess.PIPE
    assert "capture_output" not in seen
    assert raised.value.code == "undecodable"
    assert "Invalid data" in str(raised.value)


def test_join_lays_a_bed_under_the_words_and_lengthens_by_its_edges(monkeypatch: pytest.MonkeyPatch) -> None:
    _spy_trim(monkeypatch)
    paths = iter(["/no/such/a", "/no/such/bed"])
    monkeypatch.setattr(app, "_download", lambda url: (next(paths), True))
    monkeypatch.setattr(app, "_probe", lambda path: Probed(channels=1, tags={}))
    monkeypatch.setattr(
        app,
        "_decode",
        lambda path, channels: Decoded(samples=np.full((app.SAMPLE_RATE, channels), 0.25, dtype=np.float32), duration_ms=1000),
    )

    encoded: list[np.ndarray] = []

    def encode(samples: np.ndarray, channels: int) -> bytes:
        encoded.append(samples)
        return b"fLaC"

    monkeypatch.setattr(app, "_encode_flac", encode)

    bed = app.JoinBed(url="https://example.invalid/bed.flac", gainDb=-6.0, leadMs=500, tailMs=500)
    _, length_ms = _join(["https://example.invalid/a.flac"], 0, False, [], None, bed)

    assert length_ms == 2000
    joined = encoded[0]
    # Under the words, the bed at its gain on top of them.
    middle = joined[app.SAMPLE_RATE]
    assert float(middle[0]) == pytest.approx(0.25 + 0.25 * 10 ** (-6 / 20), rel=1e-3)


def test_join_refuses_a_bed_edge_outside_the_band() -> None:
    bed = app.JoinBed(url="https://example.invalid/bed.flac", leadMs=app.MAX_BED_EDGE_MS + 1)
    with pytest.raises(AnalysisError):
        _join(["https://example.invalid/a.flac"], 0, False, [], None, bed)


def test_a_bed_gain_outside_the_band_is_refused_by_the_model() -> None:
    with pytest.raises(Exception):
        app.JoinBed(url="https://example.invalid/bed.flac", gainDb=-200.0)
