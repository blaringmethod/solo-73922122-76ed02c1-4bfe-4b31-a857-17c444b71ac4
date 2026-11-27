import { CELL_PX, GRID_COLS, GRID_ROWS } from '../domain/types';
import { RULER, SVG_H, SVG_W } from './layout';

/** 视口四周最多预绘的格数（需求：最多一格） */
export const PREVIEW_MARGIN_CELLS = 1;

/** 滚动容器 + 缩放后的实测视口参数，长度单位均为屏幕 CSS 像素 */
export interface ViewportMetrics {
  scrollLeft: number;
  scrollTop: number;
  /** 滚动容器可见宽高（clientWidth / clientHeight） */
  viewWidth: number;
  viewHeight: number;
  /** SVG 基准坐标 -> 屏幕的缩放（1 = 56px 细看，0.25 = 14px 总览） */
  scale: number;
}

/** 需要绘制的格位范围（含边界；超出方格图时可能 max < min 表示空窗口） */
export interface CellWindow {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/**
 * 由滚动位置与视口大小求“视口 + 四周各一格”覆盖的格位范围。
 * 返回 null 表示尺寸未知（例如 jsdom / 尚未布局），此时调用方按整图绘制。
 */
export function computeVisibleWindow(m: ViewportMetrics): CellWindow | null {
  if (!(m.viewWidth > 0) || !(m.viewHeight > 0)) return null;
  const scale = m.scale > 0 ? m.scale : 1;

  // 屏幕像素先还原到 SVG 基准像素，再向外扩一格
  const margin = PREVIEW_MARGIN_CELLS * CELL_PX;
  const left = m.scrollLeft / scale - margin;
  const top = m.scrollTop / scale - margin;
  const right = (m.scrollLeft + m.viewWidth) / scale + margin;
  const bottom = (m.scrollTop + m.viewHeight) / scale + margin;

  const rawMinX = Math.floor((left - RULER) / CELL_PX);
  const rawMaxX = Math.ceil((right - RULER) / CELL_PX) - 1;
  const rawMinY = Math.floor((top - RULER) / CELL_PX);
  const rawMaxY = Math.ceil((bottom - RULER) / CELL_PX) - 1;

  // 整个视口都在方格图外（例如只看到标尺留白）时为空窗口
  if (rawMaxX < 0 || rawMinX > GRID_COLS - 1 || rawMaxY < 0 || rawMinY > GRID_ROWS - 1) {
    return { minX: 0, maxX: -1, minY: 0, maxY: -1 };
  }
  return {
    minX: clamp(rawMinX, 0, GRID_COLS - 1),
    maxX: clamp(rawMaxX, 0, GRID_COLS - 1),
    minY: clamp(rawMinY, 0, GRID_ROWS - 1),
    maxY: clamp(rawMaxY, 0, GRID_ROWS - 1),
  };
}

/** 某格位是否落在（含预绘的）绘制窗口内 */
export function windowContains(win: CellWindow | null | undefined, x: number, y: number): boolean {
  if (!win) return true;
  return x >= win.minX && x <= win.maxX && y >= win.minY && y <= win.maxY;
}

/** 当前滚动容器是否已经能滚到方格图之外（用于判断“整张图都能滚到”） */
export function canReachMapEdge(m: ViewportMetrics): {
  rightEdgeReachable: boolean;
  bottomEdgeReachable: boolean;
} {
  const scale = m.scale > 0 ? m.scale : 1;
  return {
    rightEdgeReachable: m.scrollLeft + m.viewWidth >= SVG_W * scale - 1,
    bottomEdgeReachable: m.scrollTop + m.viewHeight >= SVG_H * scale - 1,
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
