import { Composition } from "remotion";
import { FPS, TOTAL_FRAMES } from "./script";
import { Video } from "./Video";

// Direction C: 1080x1080 (1:1 square), 60 fps.
export function Root() {
  return <>
    <Composition id="Video" component={Video} durationInFrames={TOTAL_FRAMES} fps={FPS} width={1080} height={1080} />
    <Composition id="VideoNoVoice" component={Video} defaultProps={{ voice: false }} durationInFrames={TOTAL_FRAMES} fps={FPS} width={1080} height={1080} />
  </>;
}
