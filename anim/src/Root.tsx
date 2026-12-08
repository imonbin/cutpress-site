import { Composition } from "remotion";
import { COMPS } from "./comps";
import { SIZE, FPS } from "./brand";

export const Root: React.FC = () => (
  <>
    {COMPS.map((c) => (
      <Composition key={c.id} id={c.id} component={c.component} durationInFrames={c.frames ?? 180} fps={FPS} width={SIZE} height={SIZE} />
    ))}
  </>
);
