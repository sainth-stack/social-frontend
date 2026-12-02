# Hyperframes Composition Brief: LaunchCut

## Objective
A 30-second launch video for LaunchCut that doubles as the service's first sample.

## Output
- Composition directory: `launchcut-brag-output/composition/`
- Rendered video: `launchcut-brag-output/brag.mp4`, copied to `launchcut-landing/samples/launchcut-launch.mp4`
- Poster: `brag.jpg`, copied to `launchcut-landing/samples/launchcut-poster.jpg`
- Format: landscape 1920x1080, 30.0s, 30fps

## Source Material
- Project root: `launchcut-landing/` (single `index.html`, font in `fonts/`)
- Product name: LaunchCut
- Strongest claim: "A 30-second launch video for the thing you just shipped."
- Key visual to recreate: the 30-second clip track (ruler, four coloured clips, playhead)
- Copy that must appear verbatim (on-screen):
  - "Building got easy." / "Getting seen didn't."
  - "Hook", "Before", "Your product", "The ask"
  - "A 30-second video, 1920 × 1080 MP4"
  - "Voiceover, music and burned-in captions"
  - "Post copy for X, LinkedIn and Product Hunt"
  - "$149"
- Fictional stand-ins: the typed URL is `your-product.example`; feed posts are generic, no names or handles.

## Creative Direction
- Tone preset: app-store; direction: an edit suite cutting its own launch video
- Hook: page headline pair, slammed in, held
- Outro: wordmark + $149 + "Paid once. One round of changes included." (both on the page)
- Avoid: generic SaaS language, abstract filler, any claim not on the page (no customer counts, no speed claims beyond 48 hours)

## Visual Identity
- Background #F5F6F8, text #1B1F3B, muted #4A4F6A, line #D5D8E2, accent #F2A33A
- Clips: Hook #8C8CE8, Before #2EB5A8, Your product #F2A33A, The ask #E36D9A (ink text on all)
- Font: Archivo variable (self-hosted woff2, `font-stretch` 62-125%): display at 68-75% width / 800; body at 100%

## Storyboard
Contract: `brag-plan.md`. Persistent bottom track (all 30s) with playhead driven by the root timeline; the clip for the current beat is lit.
1. Hook — 0-4s
2. Before — 4-9s
3. Your product — 9-24s (link → cut → delivery)
4. The ask — 24-30s

## Audio
- Music: happy-beats-business-moves-vol-11-by-ende-dot-app.mp3, 0.32 with ducking to ~0.13 under the voice, fade out last 1.2s
- Cue preset: `<brag skill>/assets/music/cues/happy-beats-business-moves-vol-11-by-ende-dot-app.music-cues.json`; lock 8.96 (scene 3 cut) and 24.23 (logo); clip lay-ins on every other beat from 13.70
- Voice: Kokoro af_heart per sentence, on its own track; captions burned in, one clip per sentence
- Audio-reactive: subtle playhead glow from music RMS if extraction runs; else skip
- SFX: keypress ticks (typing), card-place on first/last clip, bell on logo; from `<brag skill>/assets/sfx`, copied into `composition/assets/sfx/`

## Hyperframes Instructions
Single standalone composition, one paused GSAP timeline at `window.__timelines["launchcut"]`. Local gsap, local font with @font-face. Run `npx hyperframes check` before render. Local render only.
