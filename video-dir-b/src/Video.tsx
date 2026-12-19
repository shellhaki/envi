import type { ReactNode } from "react";
import { AbsoluteFill, Audio, Sequence, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { s, SCRIPT, sceneFrames, TOTAL_FRAMES } from "./script";
import { CaptionOverlay, FinalScene, FlatScene, RegroupScene, SealScene, SectionsScene } from "./scenes/direction-b";
import { between } from "./motion";

// Direction B: five scenes, one continuous camera. No TransitionSeries — the file world is
// continuous from beat 0 to beat 36; scenes are storyboard phases of the same glide.
// Synth music bed (scripts/synth-music.sh, 100 BPM) under everything; cuts/landings on beat(n) in src/beat.ts.

const SCENES: Record<string, (props: { from: number }) => ReactNode> = {
  flat: FlatScene,
  regroup: RegroupScene,
  sections: SectionsScene,
  seal: SealScene,
  final: FinalScene,
};

const MUSIC = "music/background.mp3";
const HAS_MUSIC = true;

const fade = (f: number) => Math.min(1, f / s(0.6), (TOTAL_FRAMES - f) / s(1.5));

function FadeOut({ children }: { children: ReactNode }) {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();
  return <AbsoluteFill style={{ opacity: 1 - between(frame, durationInFrames - s(0.5), durationInFrames, 0, 1) }}>{children}</AbsoluteFill>;
}

export function Video() {
  let acc = 0;
  const starts: Record<string, number> = {};
  for (const { id } of SCRIPT) {
    starts[id] = acc;
    acc += sceneFrames(id);
  }
  return (
    <>
      {HAS_MUSIC && <Audio src={staticFile(MUSIC)} volume={(f) => 0.18 * fade(f)} />}
      {SCRIPT.map(({ id }) => {
        const Scene = SCENES[id];
        return (
          <Sequence key={id} from={starts[id]} durationInFrames={sceneFrames(id)} name={id} layout="none">
            <FadeOut>
              <Scene from={starts[id]} />
            </FadeOut>
          </Sequence>
        );
      })}
      <CaptionOverlay />
    </>
  );
}