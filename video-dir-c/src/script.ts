import voice from "./voice.json";

export type Line = { id: string; text: string; say?: string; tempo?: number; min: number };

// Direction C "Three doors" — manifesto, text-led, no voice. Scene lengths are beat multiples at 100 BPM
// (36 frames/beat): min() values below dominate the word-count estimate on purpose.
export const SCRIPT: Line[] = [
  { id: "hyper", text: "Same team. Three doors.", min: 3.6 },
  { id: "infisical", text: "Door one charges every identity.", min: 4.8 },
  { id: "doppler", text: "Door two charges every seat.", min: 4.8 },
  { id: "envi", text: "Machines shouldn't be billed like people.", min: 4.8 },
  { id: "manifesto", text: "People. Machines. Agents. Machines shouldn't be billed like people.", min: 4.8 },
];

export const FPS = 60;
export const TRANSITION = 36; // one beat at 100 BPM, so every scene starts on the beat grid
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

export const sceneFrames = (id: string) => Math.round(Math.max(line(id).min, LEAD + spoken(id) + TAIL) * FPS);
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
