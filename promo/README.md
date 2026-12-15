# Promo video: "Overboard!"

A 9:16 trailer (Reels/TikTok, 1080×1920, 30 fps) made from real footage of the game. The design is in `docs/superpowers/specs/2026-12-15-promo-video-design.md`.

```bash
npm install
npm run capture          # films every shot from /?promo into public/shots/ (or: node scripts/capture.mjs race hook)
node scripts/audio.mjs   # game music at 96 BPM + effects on the cut -> public/audio.wav
npm run studio           # preview and tweak in Remotion Studio
npm run render           # -> out/overboard.mp4
```

- Shots (ship start, autopilot, camera) are in `scripts/shots.js`. They run inside the game page through `window.__promo`.
- The cut, the cards and the sound effects are in `src/timeline.ts`. The look is in `src/Overboard.tsx`.
- After changing the timeline, run `scripts/audio.mjs` again so the effects stay on the cuts.
- Capture uses Playwright's cached Chromium 1187 with the GPU (D3D11).
