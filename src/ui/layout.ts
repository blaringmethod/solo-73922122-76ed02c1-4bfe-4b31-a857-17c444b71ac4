import { CELL_PX, GRID_COLS, GRID_ROWS } from '../domain/types';

/** 左侧 / 顶部标尺宽度（基准像素） */
export const RULER = 30;

/** 方格图基准尺寸（scale=1 时即为屏幕像素，缩放通过 CSS 宽高实现） */
export const SVG_W = RULER + GRID_COLS * CELL_PX + 12;
export const SVG_H = RULER + GRID_ROWS * CELL_PX + 12;

export const tx = (x: number) => RULER + x * CELL_PX;
export const ty = (y: number) => RULER + y * CELL_PX;
