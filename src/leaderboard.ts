/**
 * Online race leaderboard (Supabase free tier, called straight through its REST API: no SDK in the bundle).
 * Set VITE_SUPABASE_URL and VITE_SUPABASE_KEY (the project's publishable key, safe to ship to browsers).
 * Without them the game still works: the race office just says the leaderboard is offline.
 * Schema and the two functions used here: supabase/race_leaderboard.sql.
 */
import type { RaceId } from './layout';

export interface LeaderRow {
  rank: number;
  name: string;
  time_ms: number;
  me: boolean;
}

const URL_ = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/$/, '');
const KEY = import.meta.env.VITE_SUPABASE_KEY as string | undefined;

export const leaderboardOnline = !!(URL_ && KEY);

/** Anonymous id for this browser, so a player's best time is kept as one row. */
export function playerId(): string {
  let id = localStorage.getItem('banyuning:player');
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem('banyuning:player', id);
  }
  return id;
}

export function playerName(): string {
  return localStorage.getItem('banyuning:name') ?? '';
}

export function setPlayerName(name: string) {
  localStorage.setItem('banyuning:name', cleanName(name));
}

/** Longest name a captain can type. */
export const NAME_MAX = 12;
/** Longest name the 3D board shows before cutting it off with "…". */
export const BOARD_NAME_MAX = 10;

export const cleanName = (s: string) => Array.from(s.replace(/[\u0000-\u001f<>]/g, '').trim()).slice(0, NAME_MAX).join('').trim();

/** "Bartholomew Roberts" -> "Bartholom…" (counted in characters, so emoji are not split). */
export const shortName = (s: string, max = BOARD_NAME_MAX) => {
  const chars = Array.from(s);
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : s;
};

async function rpc<T>(fn: string, body: unknown): Promise<T> {
  if (!leaderboardOnline) throw new Error('leaderboard offline');
  const res = await fetch(`${URL_}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: KEY!, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${fn}: ${res.status}`);
  return (await res.json()) as T;
}

export const fetchLeaderboard = (course: RaceId, limit = 10) =>
  rpc<LeaderRow[]>('race_leaderboard', { p_course: course, p_player: playerId(), p_limit: limit });

/** Sends a finished race; resolves to the player's rank on that course. */
export const submitTime = (course: RaceId, seconds: number, name = playerName()) =>
  rpc<number>('submit_race_time', {
    p_course: course,
    p_player: playerId(),
    p_name: name || 'Sailor',
    p_time_ms: Math.round(seconds * 1000),
  });
