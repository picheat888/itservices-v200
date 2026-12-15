// The monitor stage's height (1080 on 16:9, up to 1200 on 16:10), so the case list can fit more rows on a taller stage.
import { createContext, useContext } from 'react';
import { STAGE_MIN_H } from '../lib/monitor-stage';

export const StageHeightContext = createContext(STAGE_MIN_H);

export const useStageHeight = () => useContext(StageHeightContext);
