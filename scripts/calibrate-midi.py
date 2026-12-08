#!/usr/bin/env python3
"""Measure false hits, soft hits, and fast doubles from the BATA Arduino on Linux."""

import argparse
import csv
import math
import os
import re
import shutil
import struct
import subprocess
import tempfile
import threading
import time
import wave
from dataclasses import dataclass
from pathlib import Path


NOTE = re.compile(r"\bNote (on|off)\s+(\d+), note (\d+)(?:, velocity (\d+))?")
SAMPLE_RATE = 24000
FIRST_CLICK = 0.65
TRIAL_SPACING = 1.15


@dataclass(frozen=True)
class Event:
    time: float
    kind: str
    velocity: int


def parse_note(line, channel, note, now):
    match = NOTE.search(line)
    if not match:
        return None
    kind, raw_channel, raw_note, raw_velocity = match.groups()
    if int(raw_channel) + 1 != channel or int(raw_note) != note:
        return None
    velocity = int(raw_velocity or 0)
    return Event(now, "on" if kind == "on" and velocity else "off", velocity)


def read_midi(stream, events, channel, note):
    for line in stream:
        event = parse_note(line, channel, note, time.monotonic())
        if event:
            events.append(event)


def render_clicks(path, trials, gap_ms):
    duration = FIRST_CLICK + trials * TRIAL_SPACING
    pcm = bytearray(round(duration * SAMPLE_RATE) * 2)
    clicks = [(0, 1450)]
    if gap_ms:
        clicks.append((gap_ms / 1000, 1050))
    for delay, frequency in clicks:
        tone = b"".join(struct.pack("<h", round(
            9500 * math.sin(2 * math.pi * frequency * sample / SAMPLE_RATE)
            * math.sin(math.pi * sample / 480) ** 2
        )) for sample in range(480))
        for trial in range(trials):
            start = 2 * round((FIRST_CLICK + trial * TRIAL_SPACING + delay) * SAMPLE_RATE)
            pcm[start:start + len(tone)] = tone
    with wave.open(str(path), "wb") as wav:
        wav.setparams((1, 2, SAMPLE_RATE, 0, "NONE", "not compressed"))
        wav.writeframes(pcm)


def play(path, player):
    options = ["--latency-msec=50"] if Path(player).name == "paplay" else []
    subprocess.run([player, *options, str(path)], check=True, stdout=subprocess.DEVNULL)


def announce(text, directory, player):
    print(text, flush=True)
    speech = shutil.which("espeak-ng")
    if speech:
        cue = directory / "cue.wav"
        subprocess.run([speech, "-s", "170", "-w", str(cue), text], check=True)
        play(cue, player)
    else:
        time.sleep(2)


def capture(events, player, directory, idle_seconds):
    announce(f"Hands off the pad for {idle_seconds:g} seconds.", directory, player)
    start = time.monotonic()
    time.sleep(idle_seconds)
    end = time.monotonic()
    yield "idle", 0, [[event for event in events if start <= event.time < end]], [start]

    stages = [
        ("soft", 6, 0, "Soft singles. Play one very light hit per click."),
        ("hard", 6, 0, "Hard singles. Play exactly one hard hit per click."),
        *(("doubles", 4, gap, f"Doubles, {gap} milliseconds. Play two hits per pair of clicks.")
          for gap in (120, 80, 55, 40, 35)),
    ]
    for name, count, gap, cue in stages:
        clicks = directory / "clicks.wav"
        render_clicks(clicks, count, gap)
        announce(cue, directory, player)
        start = time.monotonic()
        play(clicks, player)
        end = time.monotonic()
        beats = [start + FIRST_CLICK + i * TRIAL_SPACING for i in range(count)]
        trials = [[] for _ in beats]
        off_grid = []
        for event in events:
            if start <= event.time < end:
                # Assign each event to the nearest first click in the stage.
                trial = round((event.time - beats[0]) / TRIAL_SPACING)
                if 0 <= trial < count:
                    trials[trial].append(event)
                else:
                    off_grid.append(event)
        yield name, gap, trials, beats
        if off_grid:
            yield f"{name}-off-grid", gap, [off_grid], [start]


def peak_range(velocity):
    peaks = [peak for peak in range(1024) if 1 + (peak * 126 + 511) // 1023 == velocity]
    return min(peaks), max(peaks)


def summarize(stages, threshold, peak_window):
    idle_peaks, soft_peaks, echo_ms, double_ms = [], [], [], []
    played_hits = 0
    lowest_velocity = 128
    for name, target, trials, _ in stages:
        hits = [[e for e in trial if e.kind == "on"] for trial in trials]
        lowest_velocity = min(lowest_velocity, min((e.velocity for trial in hits for e in trial), default=128))
        counts = " ".join(str(len(trial)) for trial in hits)
        gaps = [[(right.time - left.time) * 1000 for left, right in zip(trial, trial[1:])]
                for trial in hits]
        detail = " | ".join(
            "/".join(str(event.velocity) for event in trial)
            + (f" ({'/'.join(f'{ms:.1f}' for ms in intervals)} ms)" if intervals else "")
            for trial, intervals in zip(hits, gaps) if trial
        )
        label = f"{name} {target} ms" if target else name
        print(f"{label:>15}  hits per trial: {counts}" + (f"  |  {detail}" if detail else ""))
        if name in ("soft", "hard", "doubles"):
            played_hits += sum(len(trial) for trial in hits)
        if name == "idle":
            idle_peaks.extend(peak_range(event.velocity)[1] for event in hits[0])
        if name == "soft":
            soft_peaks.extend(peak_range(trial[0].velocity)[0] for trial in hits if trial)
        if name in ("soft", "hard"):
            echo_ms.extend((trial[-1].time - trial[0].time) * 1000 for trial in hits if len(trial) > 1)
        if name == "doubles":
            # Exactly two arrivals near the target count as a candidate, not a confirmed strike pair.
            double_ms.extend(intervals[0] for intervals in gaps
                             if len(intervals) == 1 and abs(intervals[0] - target) <= max(12, target / 4))

    threshold_matches = lowest_velocity == 128 or peak_range(lowest_velocity)[1] > threshold
    if not threshold_matches:
        print(f"Velocity {lowest_velocity} comes from peaks at or below the stated threshold ({threshold}). "
              "Check which sketch is loaded before changing the threshold.")
    if not played_hits:
        print("No playing hits captured. Check the MIDI port, channel, and note, then repeat the run.")
        return
    if idle_peaks:
        candidate = max(threshold, max(idle_peaks))
        print(f"Idle trigger peaks reached an estimated ADC upper bound of {max(idle_peaks)}.")
        if soft_peaks and candidate >= min(soft_peaks):
            print("Idle and soft-hit velocity ranges overlap. This capture cannot separate them by threshold alone.")
        elif threshold_matches:
            print(f"Threshold to try: {candidate}, then retest soft hits and idle noise.")
    else:
        print(f"No idle Note Ons captured. MIDI cannot measure noise below the current threshold ({threshold}).")
    if echo_ms:
        interval = math.ceil(max(echo_ms)) + 3
        print(f"Single-hit tails reached {max(echo_ms):.1f} ms after the first Note On.")
        if double_ms and min(double_ms) <= interval:
            print("Tail timing overlaps candidate doubles. Prefer waveform-based retrigger suppression to a longer fixed cooldown.")
        else:
            print(f"Fixed mask to try: {interval} ms onset-to-onset (COOLDOWN {max(0, interval - peak_window)} ms).")
    if double_ms:
        print(f"Shortest candidate double: {min(double_ms):.1f} ms. A piezo echo can also match a click pair.")


def save_csv(output, stages, channel, note):
    with output:
        rows = csv.writer(output)
        rows.writerow(("phase", "target_gap_ms", "trial", "ms_from_trial", "event", "channel", "note", "velocity"))
        for name, target, trials, beats in stages:
            for trial, (events, beat) in enumerate(zip(trials, beats), 1):
                rows.writerows((name, target, trial, f"{(event.time - beat) * 1000:.3f}",
                                event.kind, channel, note, event.velocity) for event in events)
    print(f"MIDI capture: {output.name}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", default="MocoLUFA:0", help="ALSA MIDI input name or client:port")
    parser.add_argument("--channel", type=int, default=10, choices=range(1, 17), metavar="1–16")
    parser.add_argument("--note", type=int, default=38, choices=range(128), metavar="0–127")
    parser.add_argument("--threshold", type=int, default=450, help="ADC threshold currently flashed on the board")
    parser.add_argument("--peak-window", type=int, default=10, help="firmware peak window in ms")
    parser.add_argument("--idle-seconds", type=float, default=6)
    parser.add_argument("--output", type=Path, help="CSV destination (defaults to a unique file in /tmp)")
    args = parser.parse_args()
    if not math.isfinite(args.idle_seconds) or args.idle_seconds <= 0:
        parser.error("--idle-seconds must be a positive finite duration")
    player = shutil.which("paplay") or shutil.which("pw-play") or shutil.which("aplay")
    if not player or not shutil.which("aseqdump") or not shutil.which("stdbuf"):
        parser.exit(1, "Need aseqdump, stdbuf, and one of paplay, pw-play, or aplay.\n")

    stages, events = [], []
    try:
        with tempfile.TemporaryDirectory() as directory, subprocess.Popen(
            ["stdbuf", "-oL", "aseqdump", "-R", "-p", args.port], stdout=subprocess.PIPE,
            text=True, env={**os.environ, "LC_ALL": "C"},
        ) as monitor:
            reader = threading.Thread(target=read_midi, args=(monitor.stdout, events, args.channel, args.note))
            reader.start()
            try:
                time.sleep(0.15)
                if monitor.poll() is not None:
                    raise RuntimeError(f"Cannot listen to {args.port}. Run aseqdump -l to list inputs.")
                for stage in capture(events, player, Path(directory), args.idle_seconds):
                    if monitor.poll() is not None:
                        raise RuntimeError("The MIDI monitor exited during capture.")
                    stages.append(stage)
            finally:
                monitor.terminate()
                reader.join()
    except (KeyboardInterrupt, OSError, RuntimeError, subprocess.SubprocessError) as error:
        print(f"Capture stopped: {error or 'interrupted'}", flush=True)
        if not stages:
            return 1

    summarize(stages, args.threshold, args.peak_window)
    output = args.output.open("x", newline="") if args.output else tempfile.NamedTemporaryFile(
        mode="w", newline="", prefix="bata-midi-", suffix=".csv", delete=False,
    )
    save_csv(output, stages, args.channel, args.note)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
