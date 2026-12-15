import { Composition } from 'remotion';
import { Overboard } from './Overboard';
import { TOTAL } from './timeline';

export const Root = () => (
  <Composition id="Overboard" component={Overboard} durationInFrames={TOTAL} fps={30} width={1080} height={1920} />
);
