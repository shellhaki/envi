import { Composition } from "remotion";
import { FPS, TOTAL_FRAMES } from "./script";
import { Video } from "./Video";

// Direction A: The Bill -- 9:16 vertical, 60 fps. Examples/Gallery removed per skill.
export function Root() {
  return (
    <>
      <Composition id="Video" component={Video} durationInFrames={TOTAL_FRAMES} fps={FPS} width={1080} height={1920} />
      <Composition id="VideoNoVoice" component={Video} defaultProps={{ voice: false }} durationInFrames={TOTAL_FRAMES} fps={FPS} width={1080} height={1920} />
    </>
  );
}
