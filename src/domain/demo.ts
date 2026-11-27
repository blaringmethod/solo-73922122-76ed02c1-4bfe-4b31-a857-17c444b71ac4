import { GRID_COLS, GRID_ROWS, type Seam, type Tile, type WorkState } from './types';
import { addSeam, addTileAt, createInitialState, lockTile } from './workbench';

function must<T extends { ok: boolean; state: WorkState; message?: string; error?: string }>(
  r: T,
): WorkState {
  if (!r.ok) throw new Error(`演示场景构造失败：${(r as { error?: string }).error}`);
  return r.state;
}

/**
 * 主演示场景：
 * - 砖 1-2-3 由 J1/J2 连成折线组，砖 1 已现场锁定；
 * - 砖 4-5 由 J3 相连；
 * - J4 把两组接到一起（锁定组不动，4-5 组整体转向平移）；
 * - 砖 6 是另一块单独锁定的砖，可用于演示“两组都锁定”的冲突。
 */
export function buildDemoState(): WorkState {
  let s = createInitialState();
  s = must(addTileAt(s, '1', 4, 3));
  s = must(addTileAt(s, '2', 5, 3));
  s = must(addTileAt(s, '3', 8, 6));
  s = must(addTileAt(s, '4', 12, 8, 1));
  s = must(addTileAt(s, '5', 14, 9, 2));
  s = must(addTileAt(s, '6', 18, 4, 2, true));

  s = must(addSeam(s, { aId: 't1', ea: 1, bId: 't2', eb: 3 })); // 1 右 - 2 左
  s = must(addSeam(s, { aId: 't2', ea: 2, bId: 't3', eb: 0 })); // 2 下 - 3 上
  s = must(addSeam(s, { aId: 't4', ea: 0, bId: 't5', eb: 1 })); // 4 上 - 5 右（活动组转向）
  s = must(lockTile(s, 't1', 4, 3, 0));
  s = must(addSeam(s, { aId: 't3', ea: 1, bId: 't4', eb: 3 })); // 3 右 - 4 左，合并两组
  return s;
}

/**
 * 密排演示中留空的 2×2 组位置（左上角格位）。
 * 留出少量空位，既保持“密排”（≥ 200 块），又能演示整组合法拖入空位。
 */
export const DENSE_HOLES: ReadonlyArray<readonly [number, number]> = [
  [4, 4], [12, 8], [20, 12], [2, 10], [16, 2], [8, 14],
];

/** 密排演示的砖块总数：整张 24×16 方格图减去 6 个 2×2 空位 = 360 块 */
export const DENSE_TILE_COUNT = GRID_COLS * GRID_ROWS - DENSE_HOLES.length * 4;

/**
 * 密排演示场景：在 24×16 方格图上铺 360 块花砖（只留 6 处 2×2 空位），
 * 每 2×2 块砖用四条接缝连成一个可整体拖动的小组（共 90 组、360 条接缝）。
 *
 * 用途：
 * - 在同一视口下对比“整图渲染”和“按视口裁剪”实际挂载的砖 / 缝节点数；
 * - 验证滚动、改窗口时只增删进出画面的节点，其余节点原样沿用；
 * - 验证画面外的同组砖仍参与锁定、越界与叠格判定。
 */
export function buildDenseDemoState(): WorkState {
  // 直接按网格铺砖、按 2×2 组登记接缝（布局本身满足接缝几何；
  // 这里不走 384 次 addSeam，避免演示场景载入时反复重算并查集）。
  const holeSet = new Set<string>();
  for (const [hx, hy] of DENSE_HOLES) {
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) holeSet.add(`${hx + dx},${hy + dy}`);
    }
  }

  const tiles: Tile[] = [];
  // 砖号 = 行优先格位序号；空位不生成砖，id 仍按格位序号保持稳定
  for (let y = 0; y < GRID_ROWS; y++) {
    for (let x = 0; x < GRID_COLS; x++) {
      if (holeSet.has(`${x},${y}`)) continue;
      const n = y * GRID_COLS + x + 1; // id 与格位一一对应，砖号按顺序从 1 编
      tiles.push({ id: `t${n}`, number: String(tiles.length + 1), x, y, o: 0 as const, locked: false });
    }
  }

  const idOf = (x: number, y: number) => `t${y * GRID_COLS + x + 1}`;
  const seams: Seam[] = [];
  let seq = 0;
  const push = (a: string, ea: 0 | 1 | 2 | 3, b: string, eb: 0 | 1 | 2 | 3) => {
    seq += 1;
    seams.push({ id: `s${seq}`, no: seq, a, ea, b, eb });
  };
  for (let by = 0; by < GRID_ROWS; by += 2) {
    for (let bx = 0; bx < GRID_COLS; bx += 2) {
      if (holeSet.has(`${bx},${by}`)) continue;
      const tl = idOf(bx, by);
      const tr = idOf(bx + 1, by);
      const bl = idOf(bx, by + 1);
      const br = idOf(bx + 1, by + 1);
      push(tl, 1, tr, 3); // 上排：右 - 左
      push(tr, 2, br, 0); // 右列：下 - 上
      push(tl, 2, bl, 0); // 左列：下 - 上
      push(bl, 1, br, 3); // 下排：右 - 左
    }
  }
  return { tiles, seams, seq: { tile: GRID_COLS * GRID_ROWS, seam: seq } };
}

/**
 * 叠格冲突演练布局（不预设那条会冲突的缝）：
 * - 砖 1、2 已接缝成组，位于 (3,3)(4,3)；
 * - 砖 3、4、5 为 L 形接缝组，位于右侧；
 * 手动选择：砖 1 的“下边”与砖 3 的“上边”，
 * 活动组落下后砖 5 会压到砖 2 => 同组砖叠格，操作被拒绝、原图与记录不变。
 */
export function buildOverlapDemoState(): WorkState {
  let s = createInitialState();
  s = must(addTileAt(s, '1', 3, 3));
  s = must(addTileAt(s, '2', 4, 3));
  s = must(addTileAt(s, '3', 10, 6));
  s = must(addTileAt(s, '4', 11, 6));
  s = must(addTileAt(s, '5', 11, 5));
  s = must(addSeam(s, { aId: 't1', ea: 1, bId: 't2', eb: 3 }));
  s = must(addSeam(s, { aId: 't3', ea: 1, bId: 't4', eb: 3 }));
  s = must(addSeam(s, { aId: 't4', ea: 0, bId: 't5', eb: 2 }));
  return s;
}
