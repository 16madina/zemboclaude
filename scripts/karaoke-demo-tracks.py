#!/usr/bin/env python3
"""Pistes de démonstration de Zembo Karaoke.

Fabrique, à partir de src/karaoke/catalog/demoSongs.json, une musique par chanson (accords, basse, batterie)
et, pour les chansons marquées "guide", une piste « voix guide » (une note par mot, au moment exact où le mot
commence). Tout est généré ici : aucune musique existante n'est utilisée.

Ces pistes servent aussi à mesurer les décalages : la grosse caisse tombe sur chaque temps, et les paroles
sont calées sur ces mêmes temps. Si un mot s'allume avant ou après le coup, la synchronisation est décalée.

Lancer :  python3 scripts/karaoke-demo-tracks.py     (demande afconvert, présent sur macOS)
"""
import json
import math
import os
import random
import struct
import subprocess
import sys
import wave

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SONGS = os.path.join(ROOT, 'src', 'karaoke', 'catalog', 'demoSongs.json')
OUT = os.path.join(ROOT, 'assets', 'karaoke')
RATE = 22050
TAU = 2 * math.pi


def hz(midi):
    return 440.0 * 2 ** ((midi - 69) / 12)


def progression(root, minor):
    """Quatre accords qui tournent (un par mesure) : I-V-vi-IV en majeur, i-VI-III-VII en mineur."""
    if minor:
        return [(root, (0, 3, 7)), (root - 4, (0, 4, 7)), (root + 3, (0, 4, 7)), (root - 2, (0, 4, 7))]
    return [(root, (0, 4, 7)), (root + 7, (0, 4, 7)), (root + 9, (0, 3, 7)), (root + 5, (0, 4, 7))]


def render(song):
    beat = 60.0 / song['bpm']
    last = max(l['beat'] + l['beats'] for l in song['lines'])
    beats = int(math.ceil((last + 5) / 4.0) * 4)
    n = int(beats * beat * RATE)
    music = [0.0] * n
    guide = [0.0] * n
    chords = progression(song['root'], song['minor'])
    rnd = random.Random(song['id'])

    def add(buf, start, dur, fn):
        a = max(0, int(start * RATE))
        b = min(n, int((start + dur) * RATE))
        for i in range(a, b):
            buf[i] += fn((i - a) / RATE)

    for b in range(beats):
        t0 = b * beat
        bar = b // 4
        root, tones = chords[bar % 4]
        intro = b < 8
        # décompte : quatre « bips » aigus sur la deuxième mesure
        if 4 <= b < 8:
            add(music, t0, 0.06, lambda t: 0.35 * math.sin(TAU * 1320 * t) * (1 - t / 0.06))
        # grosse caisse sur chaque temps (le repère pour mesurer la synchronisation)
        add(music, t0, 0.16, lambda t: 0.55 * math.sin(TAU * (48 + 90 * math.exp(-t * 28)) * t) * math.exp(-t * 16))
        # charleston à contretemps
        if not intro:
            add(music, t0 + beat / 2, 0.04, lambda t: 0.10 * (rnd.random() * 2 - 1) * (1 - t / 0.04))
        # caisse claire sur les temps 2 et 4
        if not intro and b % 4 in (1, 3):
            add(music, t0, 0.11, lambda t: (0.16 * (rnd.random() * 2 - 1) + 0.10 * math.sin(TAU * 190 * t)) * math.exp(-t * 22))
        # basse : la fondamentale sur les temps 1 et 3
        if b % 2 == 0:
            f = hz(root - 12)
            add(music, t0, beat * 1.7, lambda t, f=f: 0.26 * (math.sin(TAU * f * t) + 0.3 * math.sin(TAU * 2 * f * t)) * math.exp(-t * 2.2))
        # nappe d'accord, une par mesure
        if b % 4 == 0:
            dur = beat * 4
            for k in tones:
                f = hz(root + k)
                add(
                    music,
                    t0,
                    dur,
                    lambda t, f=f, dur=dur: 0.07 * (math.sin(TAU * f * t) + 0.4 * math.sin(TAU * 2 * f * t + 0.6))
                    * min(1.0, t / 0.08) * min(1.0, (dur - t) / 0.12),
                )

    # voix guide : une note par mot, sur les notes de l'accord de la mesure
    for line in song['lines']:
        words = line['text'].split()
        step = line['beats'] / len(words)
        for i, _ in enumerate(words):
            at = line['beat'] + i * step
            root, tones = chords[int(at // 4) % 4]
            f = hz(root + 12 + tones[i % 3])
            dur = step * beat * 0.9
            add(
                guide,
                at * beat,
                dur,
                lambda t, f=f, dur=dur: 0.30 * (2 / math.pi) * math.asin(math.sin(TAU * f * t)) * min(1.0, t / 0.02) * min(1.0, (dur - t) / 0.05),
            )
    return music, guide


def write(name, samples):
    wav = os.path.join(OUT, name + '.wav')
    m4a = os.path.join(OUT, name + '.m4a')
    with wave.open(wav, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes(b''.join(struct.pack('<h', int(max(-1.0, min(1.0, s)) * 32000)) for s in samples))
    subprocess.run(['afconvert', '-f', 'm4af', '-d', 'aac', '-b', '64000', wav, m4a], check=True)
    os.remove(wav)
    return m4a


def main():
    os.makedirs(OUT, exist_ok=True)
    with open(SONGS, encoding='utf-8') as f:
        songs = json.load(f)['songs']
    for song in songs:
        music, guide = render(song)
        path = write('demo-' + song['id'], music)
        print(os.path.relpath(path, ROOT), '%.1f s' % (len(music) / RATE))
        if song.get('guide'):
            print(os.path.relpath(write('demo-' + song['id'] + '-guide', guide), ROOT))


if __name__ == '__main__':
    sys.exit(main())
