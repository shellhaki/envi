import { Fragment, type ReactNode } from "react";
import { AbsoluteFill, Audio, Sequence, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { springTiming, TransitionSeries, type TransitionPresentation } from "@remotion/transitions";
import { between } from "./motion";
import { Sfx } from "./kit";
import { hasVoice, LEAD_FRAMES, s, SCRIPT, sceneFrames, TOTAL_FRAMES, TRANSITION } from "./script";
import type { SfxName } from "./sfx-list";
import { iris, through } from "./transitions";
import { HyperDoors, InfisicalDoor, DopplerDoor, EnviDoor, ManifestoDoors } from "./scenes/doors";

const SCENES: Record<string, () => ReactNode> = {
  hyper: HyperDoors,
  infisical: InfisicalDoor,
  doppler: DopplerDoor,
  envi: EnviDoor,
  manifesto: ManifestoDoors,
};

const HANDOVER: Record<string, [TransitionPresentation<Record<string, never>>, SfxName]> = {
  infisical: [through(), "whoosh"],
  doppler: [through(), "whoosh"],
  envi: [iris(), "shimmer"],
  manifesto: [through(), "whoosh"],
};

const MUSIC = "music/background.mp3";
const HAS_MUSIC = true;

const fade = (f: number) => Math.min(1, f / s(0.6), (TOTAL_FRAMES - f) / s(1.5));

export function Video({ voice = true }: { voice?: boolean }) {
  const level = voice ? 0.07 : 0.2;
  return <>
    {HAS_MUSIC && <Audio src={staticFile(MUSIC)} volume={(f) => level * fade(f)} />}
    <TransitionSeries>
      {SCRIPT.map(({ id }, i) => {
        const Scene = SCENES[id];
        const [presentation, sound] = HANDOVER[id] ?? [through(), "whoosh"];
        return <Fragment key={id}>
          {i > 0 && <TransitionSeries.Transition presentation={presentation} timing={springTiming({ config: { damping: 200 }, durationInFrames: TRANSITION })} />}
          <TransitionSeries.Sequence durationInFrames={sceneFrames(id)} name={id}>
            <FadeOut last={i === SCRIPT.length - 1}><Scene /></FadeOut>
            {i > 0 && <Sfx name={sound} at={0} length={s(0.8)} volume={0.28} />}
            {voice && hasVoice(id) && <Sequence from={LEAD_FRAMES} layout="none" name={`voice ${id}`}><Audio src={staticFile(`voice/${id}.mp3`)} /></Sequence>}
          </TransitionSeries.Sequence>
        </Fragment>;
      })}
    </TransitionSeries>
  </>;
}

function FadeOut({ children, last }: { children: ReactNode; last: boolean }) {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();
  if (!last) return <>{children}</>;
  return <AbsoluteFill style={{ opacity: 1 - between(frame, durationInFrames - s(0.5), durationInFrames, 0, 1) }}>{children}</AbsoluteFill>;
}
