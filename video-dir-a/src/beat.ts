import { FPS } from "./script";

// Synth fallback (scripts/synth-music.sh): 100 BPM, first downbeat at 0.
export const BPM = 100;
export const OFFSET = 0;

export const framesPerBeat = (60 / BPM) * FPS;
export const beat = (n: number) => Math.round(OFFSET * FPS + n * framesPerBeat);
export const bar = (n: number) => beat(n * 4);
export const snapToBeat = (frame: number) => beat(Math.round((frame - OFFSET * FPS) / framesPerBeat));
export const beats = (n: number) => Math.round(n * framesPerBeat);
