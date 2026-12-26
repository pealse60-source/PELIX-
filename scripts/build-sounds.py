"""Generates PELIX's original UI sound pack (no third-party samples)."""
import math
import os
import struct
import wave

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "assets", "sounds")
os.makedirs(OUT, exist_ok=True)
RATE = 44100


def envelope(t, duration, attack=0.008, release=0.18):
    a = min(1.0, t / attack) if attack > 0 else 1.0
    r = min(1.0, max(0.0, (duration - t) / release))
    return a * (r * r * (3 - 2 * r))


def write(name, duration, fn):
    frames = []
    for i in range(int(RATE * duration)):
        t = i / RATE
        s = fn(t, duration) * envelope(t, duration, 0.006, min(0.2, duration * 0.45))
        frames.append(struct.pack("<h", int(max(-1.0, min(1.0, s)) * 22000)))
    with wave.open(os.path.join(OUT, name), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes(b"".join(frames))


def tone(freq, t, decay=6.0):
    return math.sin(2 * math.pi * freq * t) * math.exp(-decay * t)


# Soft, restrained holographic UI sounds.
write("click.wav", 0.09, lambda t, d: tone(880, t, 34) * 0.55 + tone(1320, t, 48) * 0.22)
write("tab.wav", 0.11, lambda t, d: tone(520, t, 28) * 0.45 + tone(780, t, 38) * 0.25)
write("toggle-on.wav", 0.2, lambda t, d: tone(440, t, 16) * 0.4 + tone(660, t, 18) * 0.35 + tone(990, t, 24) * 0.2)
write("toggle-off.wav", 0.18, lambda t, d: tone(660, t, 18) * 0.35 + tone(440, t, 18) * 0.3)
write("notify.wav", 0.42, lambda t, d: tone(784, t, 9) * 0.45 + tone(1046, max(0.0, t - 0.11), 9) * 0.38 if t > 0.11 else tone(784, t, 9) * 0.45)
write("download-done.wav", 0.6, lambda t, d: (
    (tone(523, t, 7) * 0.4 if t < 0.22 else 0) + (tone(659, t, 7) * 0.4 if 0.12 < t < 0.36 else 0) + (tone(784, t, 6) * 0.45 if t > 0.24 else 0)
))
write("game-on.wav", 0.55, lambda t, d: (
    (tone(110, t, 5) * 0.45) + (math.sin(2 * math.pi * (110 + 440 * t) * t) * 0.28 * max(0, 1 - t / 0.5)) + (tone(880, t, 8) * 0.18 if t > 0.25 else 0)
))
write("game-off.wav", 0.45, lambda t, d: tone(440, t, 7) * 0.32 + tone(330, t, 7) * 0.25 + tone(220, t, 6) * 0.2)
write("error.wav", 0.3, lambda t, d: tone(180, t, 10) * 0.45 + tone(135, t, 10) * 0.3)
print("Sounds built in", OUT)
