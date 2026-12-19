import { FPS } from "./script";

// Synth bed (scripts/synth-music.sh) is 100 BPM; scene lengths and internal hits are timed in beats.
export const BPM = 100;
export const OFFSET = 0;

export const framesPerBeat = (60 / BPM) * FPS;
export const beat = (n: number) => Math.round(OFFSET * FPS + n * framesPerBeat);
export const bar = (n: number) => beat(n * 4);
export const snap = (frame: number) => beat(Math.round((frame - OFFSET * FPS) / framesPerBeat));
export const beats = (n: number) => Math.round(n * framesPerBeat);
