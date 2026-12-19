import voice from "./voice.json";

export type Line = { id: string; text: string; say?: string; tempo?: number; min: number };

export const SCRIPT: Line[] = [
  { id: "question", text: "Why does adding a machine raise your secrets bill?", min: 3.6 },
  { id: "meter", text: "Infisical bills every identity, and the count runs away.", min: 6.6 },
  { id: "seats", text: "Doppler bills every seat, then adds on top of seats.", min: 4.8 },
  { id: "halt", text: "Machines should not be billed like people.", min: 3.6 },
  { id: "envi", text: "Envi. Should a machine cost like a person?", min: 4.2 },
];

export const FPS = 60;
export const TRANSITION = 36; // 1 beat at 100 BPM, so every scene start stays on the beat grid
const LEAD = 0.2;
const TAIL = 0.3;
const WORDS_PER_SECOND = 2.6;

type Word = { text: string; start: number; end: number };
const VOICE = voice as Record<string, { seconds: number; words: Word[] }>;

export const s = (seconds: number) => Math.round(seconds * FPS);
export const LEAD_FRAMES = s(LEAD);
export const hasVoice = (id: string) => Boolean(VOICE[id]);

const line = (id: string) => {
  const l = SCRIPT.find((x) => x.id === id);
  if (!l) throw new Error(`no script line "${id}"`);
  return l;
};
const spoken = (id: string) => VOICE[id]?.seconds ?? line(id).text.split(/\s+/).length / WORDS_PER_SECOND;

// Scene lengths in beats (100 BPM from synth-music.sh): 6 + 11 + 8 + 6 + 7 beats.
const DUR_BEATS: Record<string, number> = { question: 6, meter: 11, seats: 8, halt: 6, envi: 7 };
const FRAMES_PER_BEAT = 36;
export const sceneFrames = (id: string) => DUR_BEATS[id] * FRAMES_PER_BEAT;
export const TOTAL_FRAMES = SCRIPT.reduce((sum, l) => sum + sceneFrames(l.id), 0) - TRANSITION * (SCRIPT.length - 1);

const normalise = (w: string) => w.toLowerCase().replace(/[^a-z0-9.]/g, "").replace(/^\.+|\.+$/g, "");

export function at(id: string, word: string, nth = 0): number {
  const want = normalise(word);
  const hits = VOICE[id]?.words.filter((w) => normalise(w.text) === want);
  if (hits?.[nth]) return Math.round((LEAD + hits[nth].start) * FPS);
  const words = line(id).text.split(/\s+/).map(normalise);
  const index = words.reduce<number[]>((acc, w, i) => (w === want ? [...acc, i] : acc), [])[nth];
  if (index === undefined) throw new Error(`"${word}" is not in the ${id} line`);
  return Math.round((LEAD + (index / words.length) * spoken(id)) * FPS);
}
