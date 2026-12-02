# Rebuilds assets/vo.wav (voice lines placed on the timeline) and assets/music-bed.wav
# (music ducked under the voice), then embeds the music energy into index.html.
# Run from video/composition:  python ../premix.py   (needs ffmpeg on PATH)
import json, subprocess, re, sys
D = "assets/"
STARTS = [0.4, 4.6, 9.4, 13.3, 18.9, 24.5]
# VO: place each line at its start, 30 s, mono 48k
inputs = []; parts = []
for i, s in enumerate(STARTS):
    inputs += ["-i", f"{D}vo/vo-{i+1}.wav"]
    ms = int(s * 1000)
    parts.append(f"[{i}:a]aresample=48000,adelay={ms}:all=1[v{i}]")
fc = ";".join(parts) + ";" + "".join(f"[v{i}]" for i in range(6)) + "amix=inputs=6:normalize=0,apad,atrim=0:30[out]"
subprocess.run(["ffmpeg", "-y", "-v", "error", *inputs, "-filter_complex", fc, "-map", "[out]", "-ac", "1", f"{D}vo.wav"], check=True)

# Music bed: 0.32, ducked to 0.13 under voice (short gaps merged), fade out last 1.2 s
W = [(0.25, 7.2), (9.25, 11.0), (13.15, 22.9), (24.35, 27.35)]
r = 0.3
win = [f"min(clip((t-{a}+{r})/{r},0,1),clip(({b}+{r}-t)/{r},0,1))" for a, b in W]
duck = win[0]
for w in win[1:]: duck = f"max({duck},{w})"
expr = f"(0.32-0.19*{duck})*clip((30-t)/1.2,0,1)"
af = f"atrim=0:30,aresample=48000,volume=volume='{expr}':eval=frame"
subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", f"{D}music/happy-beats-business-moves-vol-11-by-ende-dot-app.mp3", "-af", af, "-ac", "2", f"{D}music-bed.wav"], check=True)

# RMS for the playhead glow: 30 fps -> 10/s, normalised 0..1
frames = json.load(open(f"{D}music-rms.json"))
frames = frames["frames"] if isinstance(frames, dict) else frames
vals = [f["rms"] for f in frames][::3][:300]
mx = max(vals) or 1
vals = [round(v / mx, 2) for v in vals]
html = open("index.html", encoding="utf-8").read()
html = re.sub(r"/\*RMS\*/\[[^\]]*\]", "/*RMS*/" + json.dumps(vals, separators=(",", ":")), html)
open("index.html", "w", encoding="utf-8", newline="\n").write(html)
print("rms samples", len(vals))
