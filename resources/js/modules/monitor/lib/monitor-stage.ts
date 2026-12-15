// Size of the monitor TV's stage: always 1920 wide, as tall as the screen's shape from 16:9 up to 16:10, and the scale that fits it. Pure for node tests.

export const STAGE_W = 1920;
/** 16:9 */
export const STAGE_MIN_H = 1080;
/** 16:10 */
export const STAGE_MAX_H = 1200;

/** A 16:10 TV gets the taller stage instead of empty bands above and below; any other shape keeps the nearest one. */
export function stageSize(viewW: number, viewH: number): { height: number; scale: number } {
    const height = Math.round(Math.min(STAGE_MAX_H, Math.max(STAGE_MIN_H, (STAGE_W * viewH) / viewW)));
    return { height, scale: Math.min(viewW / STAGE_W, viewH / height) };
}
