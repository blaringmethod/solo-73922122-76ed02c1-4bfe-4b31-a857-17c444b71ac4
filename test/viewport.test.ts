import { describe, expect, it } from 'vitest';
import { CELL_PX, GRID_COLS, GRID_ROWS } from '../src/domain/types';
import { addSeam, addTileAt, createInitialState, moveGroup } from '../src/domain/workbench';
import type { OpResult, WorkState } from '../src/domain/types';
import { buildDenseDemoState, DENSE_TILE_COUNT } from '../src/domain/demo';
import { computeVisibleWindow, windowContains, canReachMapEdge } from '../src/ui/viewport';
import { RULER, SVG_H, SVG_W } from '../src/ui/layout';

function fullViewport(scale = 1) {
  return { scrollLeft: 0, scrollTop: 0, viewWidth: SVG_W * scale, viewHeight: SVG_H * scale, scale };
}

describe('视口窗口计算', () => {
  it('整图可见时覆盖全部格位', () => {
    const win = computeVisibleWindow(fullViewport());
    expect(win).toMatchObject({ minX: 0, maxX: GRID_COLS - 1, minY: 0, maxY: GRID_ROWS - 1 });
  });

  it('滚动到中段时只覆盖视口 + 四周各一格', () => {
    // scale=1，视口 10 格宽、5 格高，从第 4 列 / 第 3 行开始看
    const win = computeVisibleWindow({
      scrollLeft: RULER + 4 * CELL_PX,
      scrollTop: RULER + 3 * CELL_PX,
      viewWidth: 10 * CELL_PX,
      viewHeight: 5 * CELL_PX,
      scale: 1,
    })!;
    expect(win.minX).toBe(3); // 4 - 1
    expect(win.maxX).toBe(14); // 4 + 10 - 1 + 1
    expect(win.minY).toBe(2);
    expect(win.maxY).toBe(8);
  });

  it('缩放后按屏幕像素换算，预绘仍最多一格', () => {
    const win = computeVisibleWindow({
      scrollLeft: 0, scrollTop: 0,
      viewWidth: 10 * CELL_PX * 0.5,
      viewHeight: 4 * CELL_PX * 0.5,
      scale: 0.5,
    })!;
    // 屏幕 5 格宽 = 基准 10 格宽，扩一格 => 第 0..10 列
    expect(win.minX).toBe(0);
    expect(win.maxX).toBe(10);
    expect(win.minY).toBe(0);
    expect(win.maxY).toBe(4);
  });

  it('窗口边界与 windowContains 一致，图外坐标不绘制', () => {
    const win = computeVisibleWindow({
      scrollLeft: RULER + 8 * CELL_PX, scrollTop: RULER + 8 * CELL_PX,
      viewWidth: 4 * CELL_PX, viewHeight: 4 * CELL_PX, scale: 1,
    })!;
    // 视口从第 8 列 / 第 8 行开始，向外扩一格 => 第 7..12 列
    expect(win.minX).toBe(7);
    expect(win.maxX).toBe(12);
    expect(windowContains(win, 6, 6)).toBe(false);
    expect(windowContains(win, 8, 8)).toBe(true);
    expect(windowContains(win, 0, 0)).toBe(false);
    expect(windowContains(win, GRID_COLS - 1, GRID_ROWS - 1)).toBe(false);
  });

  it('滚到最右下角时整张图都能到达', () => {
    const reach = canReachMapEdge({
      scrollLeft: SVG_W - 500, scrollTop: SVG_H - 400,
      viewWidth: 500, viewHeight: 400, scale: 1,
    });
    expect(reach).toEqual({ rightEdgeReachable: true, bottomEdgeReachable: true });
  });
});

describe('密排演示场景', () => {
  it('至少 200 块砖，除少量空位外每格一块', () => {
    const s = buildDenseDemoState();
    expect(s.tiles.length).toBe(DENSE_TILE_COUNT);
    expect(s.tiles.length).toBeGreaterThanOrEqual(200);
    const cells = new Set(s.tiles.map((t) => `${t.x},${t.y}`));
    expect(cells.size).toBe(DENSE_TILE_COUNT); // 无叠格
    // 砖号唯一且连续
    expect(new Set(s.tiles.map((t) => t.number)).size).toBe(DENSE_TILE_COUNT);
    expect(s.seams.length).toBeGreaterThan(0);
  });

  it('每 2×2 组内四块砖的格位与接缝一致', () => {
    const s = buildDenseDemoState();
    const byId = new Map(s.tiles.map((t) => [t.id, t]));
    expect(byId.get('t1')).toMatchObject({ x: 0, y: 0 });
    expect(byId.get('t2')).toMatchObject({ x: 1, y: 0 });
    expect(byId.get('t25')).toMatchObject({ x: 0, y: 1 });
    expect(byId.get('t26')).toMatchObject({ x: 1, y: 1 });
    // 2×2 的 4 块砖恰好 4 条组内接缝
    const groupSeams = s.seams.filter((x) => ['t1', 't2', 't25', 't26'].includes(x.a));
    expect(groupSeams).toHaveLength(4);
    // 空位处不生成砖
    expect(byId.has('t101')).toBe(false); // (4,4) 是空位
  });

  it('整组拖动越界被拒绝，画面外的砖仍参与判定', () => {
    const s = buildDenseDemoState();
    // 第一组在 (0,0)(1,0)(0,1)(1,1)，左移会越界
    const oob = moveGroup(s, 't1', -1, 0);
    expect(oob.ok).toBe(false);
    if (!oob.ok) expect(oob.error).toContain('超出方格图');

    // 画面外的砖（(6,0)）挡住活动组平移 => 叠格判定不依赖是否绘制
    const withFar = (() => {
      let t = createInitialState();
      t = must(addTileAt(t, '1', 0, 0));
      t = must(addTileAt(t, '2', 1, 0));
      t = must(addTileAt(t, '99', 6, 0));
      t = must(addSeam(t, { aId: 't1', ea: 1, bId: 't2', eb: 3 }));
      return t;
    })();
    const blocked = moveGroup(withFar, 't1', 5, 0);
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.error).toContain('叠格');
  });

  it('整组锁定判定覆盖画面外的成员', () => {
    let s = createInitialState();
    s = must(addTileAt(s, '1', 0, 0));
    s = must(addTileAt(s, '2', 1, 0));
    s = must(addTileAt(s, '3', 1, 1));
    s = must(addSeam(s, { aId: 't1', ea: 1, bId: 't2', eb: 3 }));
    s = must(addSeam(s, { aId: 't2', ea: 2, bId: 't3', eb: 0 }));
    // 把画面外（视口只覆盖 0..3 列、0..2 行）的 t3 锁定
    const locked: WorkState = {
      ...s,
      tiles: s.tiles.map((t) => (t.id === 't3' ? { ...t, locked: true } : t)),
    };
    const m = moveGroup(locked, 't1', 1, 0);
    expect(m.ok).toBe(false);
    if (!m.ok) expect(m.error).toContain('锁定砖 3');
  });
});

function must(r: OpResult): WorkState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
