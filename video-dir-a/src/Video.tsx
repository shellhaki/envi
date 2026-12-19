import { Fragment, type ReactNode } from "react";
import { AbsoluteFill, Audio, Sequence, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { springTiming, TransitionSeries, type TransitionPresentation } from "@remotion/transitions";
import { between } from "./motion";
import { hasVoice, LEAD_FRAMES, s, SCRIPT, sceneFrames, TOTAL_FRAMES, TRANSITION } from "./script";
import { through } from "./transitions";
import { EnviFinal, Halt, Meter, Question, Seats } from "./scenes/bill";

// Direction A: The Bill. Mechanical hard-stop scenes handed over with a 1-beat push
// (through), so every scene start stays on the 100 BPM beat grid. Music is the
// synth fallback bed (scripts/synth-music.sh -> public/music/background.mp3, 100 BPM).

const SCENES: Record<string, () => ReactNode> = {
  question: Question,
  meter: Meter,
  seats: Seats,
  halt: Halt,
  envi: EnviFinal,
};

const MUSIC = "music/background.mp3";
const HAS_MUSIC = true;

const fade = (f: number) => Math.min(1, f / s(0.6), (TOTAL_FRAMES - f) / s(1.5));

export function Video({ voice = true }: { voice?: boolean }) {
  const level = voice ? 0.07 : 0.2;
  return (
    <>
      {HAS_MUSIC && <Audio src={staticFile(MUSIC)} volume={(f) => level * fade(f)} />}
      <TransitionSeries>
        {SCRIPT.map(({ id }, i) => {
          const Scene = SCENES[id];
          const presentation = through() as TransitionPresentation<Record<string, never>>;
          return (
            <Fragment key={id}>
              {i > 0 && (
                <TransitionSeries.Transition
                  presentation={presentation}
                  timing={springTiming({ config: { damping: 200 }, durationInFrames: TRANSITION })}
                />
              )}
              <TransitionSeries.Sequence durationInFrames={sceneFrames(id)} name={id}>
                <FadeOut last={i === SCRIPT.length - 1}>
                  <Scene />
                </FadeOut>
                {voice && hasVoice(id) && (
                  <Sequence from={LEAD_FRAMES} layout="none" name={`voice ${id}`}>
                    <Audio src={staticFile(`voice/${id}.mp3`)} />
                  </Sequence>
                )}
              </TransitionSeries.Sequence>
            </Fragment>
          );
        })}
      </TransitionSeries>
    </>
  );
}

function FadeOut({ children, last }: { children: ReactNode; last: boolean }) {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();
  if (!last) return <>{children}</>;
  return (
    <AbsoluteFill style={{ opacity: 1 - between(frame, durationInFrames - s(0.5), durationInFrames, 0, 1) }}>
      {children}
    </AbsoluteFill>
  );
}
