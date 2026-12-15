import { loadFont } from '@remotion/google-fonts/LilitaOne';
import { AbsoluteFill, Audio, Img, getStaticFiles, Sequence, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import meta from '../public/shots/meta.json';
import { BADGE, BOARD, CARDS, CLIPS, CONTROLS, COUNTDOWN, END, FLASHES, STARTS, VO, voLen, type Card, type Clip } from './timeline';

const { fontFamily } = loadFont();
const NAVY = '#17394a';
const CREAM = '#f6e7c4';
const ORANGE = '#f2a13a';

const pad = (n: number) => String(n).padStart(4, '0');

/** One captured shot as an image sequence, with a small punch-in at the start of the cut. */
const ShotClip = ({ clip }: { clip: Clip }) => {
  const f = useCurrentFrame();
  const last = ((meta as Record<string, { frames: number }>)[clip.shot]?.frames ?? 1) - 1;
  const src = Math.min(last, clip.hold ? clip.src : Math.round(clip.src + f * (clip.speed ?? 1)));
  const zoom = interpolate(f, [0, 8], [1.08, 1], { extrapolateRight: 'clamp' });
  return (
    <AbsoluteFill style={{ transform: `scale(${zoom})` }}>
      <Img src={staticFile(`shots/${clip.shot}/${pad(src)}.jpg`)} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
    </AbsoluteFill>
  );
};

const stroke = (w: number, c = NAVY) => ({ WebkitTextStroke: `${w}px ${c}`, paintOrder: 'stroke fill' as const });

/** A punchline: pops in with a springy overshoot, wobbles a little, then snaps away. */
const CardView = ({ card }: { card: Card }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const pop = spring({ frame: f, fps, config: { damping: 9, stiffness: 180 } });
  const out = interpolate(f, [card.len - 6, card.len], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const kind = card.kind ?? 'big';
  const size = kind === 'big' ? 112 : kind === 'tag' ? 124 : 66;
  const tilt = (card.tilt ?? 0) + Math.sin(f / 7) * 0.8;
  const tag = kind === 'tag';
  return (
    <AbsoluteFill style={{ alignItems: 'center', top: `${(card.y ?? 0.35) * 100}%`, height: 'auto' }}>
      <div
        style={{
          fontFamily,
          fontSize: size,
          lineHeight: 1.02,
          color: tag ? NAVY : card.color ?? '#ffffff',
          background: tag ? card.color : undefined,
          padding: tag ? '14px 44px 6px' : 0,
          borderRadius: tag ? 28 : 0,
          border: tag ? `8px solid ${NAVY}` : undefined,
          boxShadow: tag ? `0 12px 0 ${NAVY}` : undefined,
          textAlign: 'center',
          maxWidth: 940,
          transform: `scale(${pop * out}) rotate(${tilt}deg)`,
          textShadow: tag ? undefined : `0 10px 0 ${NAVY}`,
          ...(tag ? {} : stroke(kind === 'small' ? 12 : 18)),
        }}
      >
        {card.text}
      </div>
    </AbsoluteFill>
  );
};

const Countdown = () => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const i = Math.min(3, Math.floor(f / COUNTDOWN.step));
  const local = f - i * COUNTDOWN.step;
  const label = ['3', '2', '1', 'GO!'][i];
  const s = spring({ frame: local, fps, config: { damping: 8, stiffness: 220 } });
  const fade = i === 3 ? interpolate(local, [6, 14], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }) : 1;
  return (
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', background: i < 3 ? 'rgba(23,57,74,0.25)' : undefined }}>
      <div style={{ fontFamily, fontSize: i === 3 ? 260 : 340, color: i === 3 ? '#ffd23f' : '#fff', ...stroke(24), textShadow: `0 16px 0 ${NAVY}`, transform: `scale(${s * (2 - s * 0.9)}) rotate(${i % 2 ? 4 : -4}deg)`, opacity: fade }}>
        {label}
      </div>
    </AbsoluteFill>
  );
};

const Key = ({ k, x, y, w = 120, lit }: { k: string; x: number; y: number; w?: number; lit: boolean }) => (
  <div
    style={{
      position: 'absolute', left: x, top: y + (lit ? 8 : 0), width: w, height: 120, borderRadius: 24,
      background: lit ? ORANGE : CREAM, border: `7px solid ${NAVY}`, boxShadow: lit ? `0 4px 0 ${NAVY}` : `0 12px 0 ${NAVY}`,
      fontFamily, fontSize: 64, color: NAVY, display: 'flex', alignItems: 'center', justifyContent: 'center',
    }}
  >
    {k}
  </div>
);

/** Keyboard cluster first, then a phone joystick; keys light up in a little steering rhythm. */
const ControlsOverlay = () => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const phone = f > CONTROLS.len / 2;
  const local = phone ? f - CONTROLS.len / 2 : f;
  const s = spring({ frame: local, fps, config: { damping: 11, stiffness: 160 } });
  const beat = Math.floor(f / 8) % 4;
  return (
    <AbsoluteFill style={{ top: 1180, height: 520, transform: `translateY(${(1 - s) * 400}px)` }}>
      {!phone ? (
        <div style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 420 }}>
          <Key k="W" x={410} y={40} lit={beat === 0 || beat === 2} />
          <Key k="A" x={276} y={180} lit={beat === 1} />
          <Key k="S" x={410} y={180} lit={false} />
          <Key k="D" x={544} y={180} lit={beat === 3} />
          <Key k="E" x={740} y={40} lit={beat === 2} />
          <Key k="M" x={740} y={180} lit={false} />
          <div style={{ position: 'absolute', top: 330, width: '100%', textAlign: 'center', fontFamily, fontSize: 48, color: '#fff', ...stroke(10) }}>steer · open · map</div>
        </div>
      ) : (
        <div style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 420 }}>
          <div style={{ position: 'absolute', left: 150, top: 40, width: 260, height: 260, borderRadius: '50%', background: 'rgba(246,231,196,0.55)', border: `8px solid ${NAVY}` }}>
            <div style={{ position: 'absolute', left: 75 + Math.sin(f / 6) * 50, top: 75 - Math.abs(Math.cos(f / 6)) * 40, width: 110, height: 110, borderRadius: '50%', background: ORANGE, border: `7px solid ${NAVY}` }} />
          </div>
          <div style={{ position: 'absolute', left: 700, top: 90, width: 170, height: 170, borderRadius: '50%', background: CREAM, border: `8px solid ${NAVY}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 90 }}>⚓</div>
          <div style={{ position: 'absolute', top: 330, width: '100%', textAlign: 'center', fontFamily, fontSize: 48, color: '#fff', ...stroke(10) }}>joystick · tap to open</div>
        </div>
      )}
    </AbsoluteFill>
  );
};

/** Logo, the challenge and the domain, held long enough to read (and screenshot). */
const EndCard = () => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const logo = spring({ frame: f, fps, config: { damping: 12 } });
  const cta = spring({ frame: f - 14, fps, config: { damping: 9, stiffness: 170 } });
  const url = spring({ frame: f - 26, fps, config: { damping: 10, stiffness: 160 } });
  const shade = interpolate(f, [0, 20], [0, 0.45], { extrapolateRight: 'clamp' });
  return (
    <AbsoluteFill style={{ background: `rgba(23,57,74,${shade})`, alignItems: 'center' }}>
      <Img src={staticFile('title.webp')} style={{ position: 'absolute', top: 360, width: 900, transform: `scale(${logo})` }} />
      <div style={{ position: 'absolute', top: 880, fontFamily, fontSize: 104, color: '#ffd23f', ...stroke(18), textShadow: `0 10px 0 ${NAVY}`, transform: `scale(${Math.max(0, cta)}) rotate(-3deg)` }}>
        Beat my time →
      </div>
      <div
        style={{
          position: 'absolute', top: 1060, fontFamily, fontSize: 84, color: NAVY, background: CREAM, padding: '22px 48px 12px',
          borderRadius: 999, border: `9px solid ${NAVY}`, boxShadow: `0 14px 0 ${NAVY}`, transform: `scale(${Math.max(0, url)})`,
        }}
      >
        play.baguswedanta.com
      </div>
    </AbsoluteFill>
  );
};

/** The global leaderboard: my time slams in at #1, then empty rows drop in, waiting for a challenger. */
const Leaderboard = () => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const panel = spring({ frame: f, fps, config: { damping: 13, stiffness: 150 } });
  const out = interpolate(f, [BOARD.len - 8, BOARD.len], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const shade = interpolate(f, [0, 10], [0, 0.42], { extrapolateRight: 'clamp' });
  const rows = [
    { rank: 1, who: 'Bagus', time: BOARD.time, me: true },
    { rank: 2, who: 'your name?', time: '–:––.–' },
    { rank: 3, who: 'your name?', time: '–:––.–' },
    { rank: 4, who: 'your name?', time: '–:––.–' },
    { rank: 5, who: 'your name?', time: '–:––.–' },
  ];
  const cta = spring({ frame: f - 58, fps, config: { damping: 9, stiffness: 170 } });
  const glow = 0.5 + Math.sin(f / 4) * 0.5;
  return (
    <AbsoluteFill style={{ background: `rgba(23,57,74,${shade * out})`, alignItems: 'center' }}>
      <div
        style={{
          position: 'absolute', top: 330, width: 900, padding: '38px 44px 30px', borderRadius: 48, background: CREAM,
          border: `10px solid ${NAVY}`, boxShadow: `0 18px 0 ${NAVY}`, transform: `translateY(${(1 - panel) * 900}px) scale(${out}) rotate(-1.5deg)`,
        }}
      >
        <div style={{ fontFamily, fontSize: 40, color: '#d8432f', textAlign: 'center', letterSpacing: 4 }}>GLOBAL LEADERBOARD</div>
        <div style={{ fontFamily, fontSize: 84, color: NAVY, textAlign: 'center', lineHeight: 1.05, marginBottom: 22 }}>🏆 Island Lap</div>
        {rows.map((r, i) => {
          const s = spring({ frame: f - 10 - i * BOARD.rowStep, fps, config: { damping: 11, stiffness: 190 } });
          return (
            <div
              key={r.rank}
              style={{
                display: 'flex', alignItems: 'center', gap: 26, height: 108, marginTop: 14, padding: '0 32px', borderRadius: 26,
                background: r.me ? ORANGE : 'rgba(23,57,74,0.08)', border: r.me ? `7px solid ${NAVY}` : '7px dashed rgba(23,57,74,0.35)',
                boxShadow: r.me ? `0 0 ${28 * glow}px rgba(255,210,63,0.9)` : undefined,
                fontFamily, fontSize: r.me ? 64 : 54, color: r.me ? NAVY : 'rgba(23,57,74,0.55)',
                transform: `translateX(${(1 - s) * (i % 2 ? 1100 : -1100)}px)`,
              }}
            >
              <span style={{ width: 70 }}>#{r.rank}</span>
              <span style={{ flex: 1 }}>{r.who}</span>
              <span>{r.time}</span>
            </div>
          );
        })}
      </div>
      <div
        style={{
          position: 'absolute', top: 1290, fontFamily, fontSize: 96, color: '#ffd23f', ...stroke(18), textShadow: `0 10px 0 ${NAVY}`,
          transform: `scale(${Math.max(0, cta) * out}) rotate(-3deg)`,
        }}
      >
        Your name here?
      </div>
    </AbsoluteFill>
  );
};

/** Small URL pill under the action, so anyone who pauses mid-video knows where to play. */
const Badge = () => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const s = spring({ frame: f, fps, config: { damping: 14 } });
  return (
    <AbsoluteFill style={{ alignItems: 'center' }}>
      <div
        style={{
          position: 'absolute', top: 1470, fontFamily, fontSize: 46, color: NAVY, background: 'rgba(246,231,196,0.92)', padding: '12px 34px 6px',
          borderRadius: 999, border: `6px solid ${NAVY}`, transform: `translateY(${(1 - s) * 160}px)`,
        }}
      >
        🎮 play.baguswedanta.com
      </div>
    </AbsoluteFill>
  );
};

const Flash = () => {
  const f = useCurrentFrame();
  return <AbsoluteFill style={{ background: '#fffbe8', opacity: interpolate(f, [0, 5], [0.85, 0], { extrapolateRight: 'clamp' }) }} />;
};

/** VO lines whose file exists in public/vo (the video still renders without them). */
const voLines = () => {
  const have = new Set(getStaticFiles().map((f) => f.name));
  return VO.filter((v) => have.has(`vo/${v.id}.mp3`));
};
/** Music sits lower while someone is talking, with short ramps. */
const musicVolume = (f: number) => {
  let duck = 0;
  for (const v of voLines()) {
    const end = v.from + voLen(v);
    duck = Math.max(duck, interpolate(f, [v.from - 4, v.from + 2, end, end + 8], [0, 1, 1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }));
  }
  return 1 - duck * 0.55;
};

export const Overboard = ({ audio = true }: { audio?: boolean }) => (
  <AbsoluteFill style={{ background: NAVY }}>
    {CLIPS.map((c, i) => (
      <Sequence key={i} from={STARTS[i]} durationInFrames={c.len}>
        <ShotClip clip={c} />
      </Sequence>
    ))}
    {FLASHES.map((f) => (
      <Sequence key={`fl${f}`} from={f} durationInFrames={6}>
        <Flash />
      </Sequence>
    ))}
    {CARDS.map((c, i) => (
      <Sequence key={`c${i}`} from={c.from} durationInFrames={c.len}>
        <CardView card={c} />
      </Sequence>
    ))}
    <Sequence from={COUNTDOWN.from} durationInFrames={COUNTDOWN.step * 4 + 4}>
      <Countdown />
    </Sequence>
    {BADGE.map((b) => (
      <Sequence key={`b${b.from}`} from={b.from} durationInFrames={b.to - b.from}>
        <Badge />
      </Sequence>
    ))}
    <Sequence from={BOARD.from} durationInFrames={BOARD.len}>
      <Leaderboard />
    </Sequence>
    <Sequence from={CONTROLS.from} durationInFrames={CONTROLS.len}>
      <ControlsOverlay />
    </Sequence>
    <Sequence from={END.from}>
      <EndCard />
    </Sequence>
    {audio &&
      voLines().map((v) => (
        <Sequence key={`vo${v.id}`} from={v.from}>
          <Audio src={staticFile(`vo/${v.id}.mp3`)} volume={1} />
        </Sequence>
      ))}
    {audio && <Audio src={staticFile('audio.wav')} volume={musicVolume} />}
  </AbsoluteFill>
);
