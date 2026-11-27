// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp, type AppHandle } from '../src/ui/app';
import { buildDenseDemoState } from '../src/domain/demo';
import { addSeam, addTileAt, createInitialState } from '../src/domain/workbench';
import type { WorkState } from '../src/domain/types';

const STORAGE_KEY = 'tile-restoration-workbench-v1';

let app: AppHandle;
let root: HTMLDivElement;

function mount(state?: WorkState): void {
  localStorage.clear();
  if (state) localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  document.body.innerHTML = '<div id="app"></div>';
  root = document.body.querySelector('#app') as HTMLDivElement;
  app = createApp(root);
}

/** 给滚动容器伪造实际尺寸（jsdom 没有布局，clientWidth 恒为 0） */
function mockViewport(width: number, height: number): HTMLElement {
  const host = root.querySelector('#grid-host') as HTMLElement;
  Object.defineProperty(host, 'clientWidth', { configurable: true, get: () => width });
  Object.defineProperty(host, 'clientHeight', { configurable: true, get: () => height });
  return host;
}

function scrollTo(host: HTMLElement, left: number, top: number): void {
  host.scrollLeft = left;
  host.scrollTop = top;
  app.refreshViewport();
}

function tileNode(id: string): SVGElement | null {
  return root.querySelector(`[data-tile-id="${id}"]`) as SVGElement | null;
}

function seamNodeCount(): number {
  return root.querySelectorAll('.seam-marker').length;
}

function clickEl(el: Element): void {
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
}

function fourGroup(): WorkState {
  let s = createInitialState();
  s = ok(addTileAt(s, '1', 0, 0));
  s = ok(addTileAt(s, '2', 1, 0));
  s = ok(addTileAt(s, '3', 0, 1));
  s = ok(addTileAt(s, '4', 1, 1));
  s = ok(addSeam(s, { aId: 't1', ea: 1, bId: 't2', eb: 3 }));
  s = ok(addSeam(s, { aId: 't1', ea: 2, bId: 't3', eb: 0 }));
  s = ok(addSeam(s, { aId: 't3', ea: 1, bId: 't4', eb: 3 }));
  return s;
}

function ok<T extends { ok: boolean }>(r: T): WorkState {
  if (!r.ok) throw new Error((r as { error?: string }).error);
  return (r as unknown as { state: WorkState }).state;
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  app?.destroy();
});

describe('视口裁剪与节点复用', () => {
  it('同一视口下只挂载可见 + 预绘一格的砖，远少于全图', () => {
    mount(buildDenseDemoState());
    const host = mockViewport(400, 300);
    scrollTo(host, 0, 0);

    const stats = app.getRenderStats();
    expect(stats.culling).toBe(true);
    expect(stats.fullTiles).toBe(360);
    expect(stats.mountedTiles).toBeGreaterThan(0);
    expect(stats.mountedTiles).toBeLessThan(80); // 8×6 格窗口
    expect(stats.mountedSeams).toBeLessThan(stats.fullSeams);
    // 绘制范围按“视口 + 一格”计算
    expect(stats.window!.minX).toBe(0);
    expect(stats.window!.maxX).toBe(7);
  });

  it('滚动前后都可见且外观未变的砖 / 缝沿用原节点；滚出画面的移除', () => {
    mount(buildDenseDemoState());
    const host = mockViewport(400, 300);
    scrollTo(host, 0, 0);

    const keptBefore = tileNode('t77'); // (4,3)
    const leavesBefore = tileNode('t1'); // (0,0)
    expect(keptBefore).not.toBeNull();
    expect(leavesBefore).not.toBeNull();

    const seamKeptId = root.querySelector('.seam-marker')!.getAttribute('data-seam-id')!;
    const seamKeptBefore = root.querySelector(`[data-seam-id="${seamKeptId}"]`);
    const seamTotalBefore = seamNodeCount();

    scrollTo(host, 168, 0); // 向左滚 3 格：x=0 移出，x=4 仍在

    expect(tileNode('t1')).toBeNull();
    expect(tileNode('t77')).toBe(keptBefore); // 原节点未被替换
    if (seamKeptBefore) {
      // 该缝若仍在绘制范围内，应沿用同一节点
      const now = root.querySelector(`[data-seam-id="${seamKeptId}"]`);
      expect(now).toBe(seamKeptBefore);
    }
    expect(seamNodeCount()).toBeGreaterThan(0);
    expect(seamTotalBefore).toBeGreaterThan(0);
  });

  it('窗口尺寸变化后更新绘制范围，整张图滚到底能覆盖右下角', () => {
    mount(buildDenseDemoState());
    const host = mockViewport(300, 200);
    scrollTo(host, 0, 0);
    const small = app.getRenderStats().mountedTiles;

    Object.defineProperty(host, 'clientWidth', { configurable: true, get: () => 700 });
    Object.defineProperty(host, 'clientHeight', { configurable: true, get: () => 500 });
    app.refreshViewport();
    const large = app.getRenderStats().mountedTiles;
    expect(large).toBeGreaterThan(small);
    expect(large).toBeLessThan(360);

    // 滚到右下角：整张图都能到达，右下角砖出现
    const svg = root.querySelector('#grid-svg') as SVGSVGElement;
    const w = Number(svg.getAttribute('width'));
    const h = Number(svg.getAttribute('height'));
    scrollTo(host, w - 700, h - 500);
    expect(tileNode('t384')).not.toBeNull(); // (23,15)，末格不是空位
    expect(app.getRenderStats().window!.maxX).toBe(23);
    expect(app.getRenderStats().window!.maxY).toBe(15);
  });

  it('窗口 resize 与容器滚动事件都会自动更新绘制范围', async () => {
    mount(buildDenseDemoState());
    const host = mockViewport(300, 200);
    scrollTo(host, 0, 0);
    const before = app.getRenderStats();
    expect(before.window).toMatchObject({ minX: 0, maxX: 5 });

    // 改窗口尺寸后触发 window.resize，等待一帧后的重绘
    Object.defineProperty(host, 'clientWidth', { configurable: true, get: () => 700 });
    Object.defineProperty(host, 'clientHeight', { configurable: true, get: () => 400 });
    window.dispatchEvent(new Event('resize'));
    await new Promise((r) => setTimeout(r, 30));
    const after = app.getRenderStats();
    expect(after.window!.maxX).toBeGreaterThan(before.window!.maxX);
    expect(after.mountedTiles).toBeGreaterThan(before.mountedTiles);

    // 滚动事件同样触发：滚到右侧后窗口左边界右移
    host.scrollLeft = 560;
    host.dispatchEvent(new Event('scroll'));
    await new Promise((r) => setTimeout(r, 30));
    expect(app.getRenderStats().window!.minX).toBeGreaterThan(0);
  });

  it('滚出画面的砖仍保留选中状态与已选的第一条边，可接上滚动后选的另一条边', () => {
    let s = createInitialState();
    s = ok(addTileAt(s, 'A', 0, 0));
    s = ok(addTileAt(s, 'B', 23, 15));
    mount(s);
    const host = mockViewport(300, 240);
    scrollTo(host, 0, 0);

    // 选 A 的右边（A 在视口内）
    clickEl(root.querySelector('[data-edge="1"][data-tile="t1"]')!);
    expect(root.querySelector('.edge-hit.picked')).not.toBeNull();
    expect(app.getRenderStats().mountedTiles).toBe(1);

    // 滚动到右下角：A 已被移出绘制范围，但第一选仍在
    scrollTo(host, 24 * 56 + 30 + 12 - 300, 16 * 56 + 30 + 12 - 240);
    expect(tileNode('t1')).toBeNull();
    const statusText = root.querySelector('#seam-status')!.textContent ?? '';
    expect(statusText).toContain('已选');
    expect(statusText).toContain('砖 A');

    // 选 B 的左边，跨视口完成接缝
    const bEdge = root.querySelector('[data-edge="3"][data-tile="t2"]');
    expect(bEdge).not.toBeNull();
    clickEl(bEdge!);

    expect(app.getState().seams).toHaveLength(1);
    const b = app.getState().tiles.find((t) => t.id === 't2')!;
    expect([b.x, b.y]).toEqual([1, 0]);
    expect(root.querySelector('#seam-status')!.textContent).toContain('还没选边');
  });
});

describe('整组拖动：预览进出画面、非法回退、合法保存', () => {
  function pointer(type: string, target: Element | Window, x: number, y: number): void {
    target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y }));
  }

  it('拖动整组时，砖和缝按预览位置进入 / 离开绘制范围', () => {
    mount(fourGroup());
    const host = mockViewport(200, 300); // 列 0..3
    scrollTo(host, 0, 0);
    expect(app.getRenderStats().mountedTiles).toBe(4);
    expect(seamNodeCount()).toBe(3);

    const body = root.querySelector('[data-tile-id="t1"] [data-tile-body]')!;
    pointer('pointerdown', body, 40, 40);
    pointer('pointermove', window, 40 + 2 * 56, 40); // 右移 2 格 -> (2,0)(3,0)(2,1)(3,1)

    expect(app.getRenderStats().mountedTiles).toBe(4); // 同 4 块砖，节点被原地更新
    expect(tileNode('t1')!.getAttribute('transform')).toContain('(142,'); // tx(2)=30+112

    pointer('pointermove', window, 40 + 5 * 56, 40); // 右移 5 格 -> 列 5,6 全在窗口外
    expect(app.getRenderStats().mountedTiles).toBe(0);
    expect(seamNodeCount()).toBe(0);

    pointer('pointermove', window, 40 + 2 * 56, 40); // 拖回可视范围，节点重新出现
    expect(app.getRenderStats().mountedTiles).toBe(4);
    pointer('pointerup', window, 40 + 2 * 56, 40);

    const t1 = app.getState().tiles.find((t) => t.id === 't1')!;
    expect([t1.x, t1.y]).toEqual([2, 0]); // 合法落点：整组保存新位置
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).tiles[0]).toMatchObject({ x: 2, y: 0 });
  });

  it('落点非法时红框预览，松手回到原图，存档保持原样', () => {
    mount(fourGroup());
    const host = mockViewport(200, 300);
    scrollTo(host, 0, 0);
    const savedBefore = localStorage.getItem(STORAGE_KEY);

    const body = root.querySelector('[data-tile-id="t1"] [data-tile-body]')!;
    pointer('pointerdown', body, 40, 40);
    pointer('pointermove', window, 40 - 56, 40); // 左移 1 格 -> 越界

    // 预览格位 (-1,0)(0,0)(-1,1)(0,1)：列 0 的两块在窗口内，标红；
    // 列 -1 的两块本就在画面外，不挂载节点
    const invalidTiles = root.querySelectorAll('.tile.drag-invalid');
    expect(invalidTiles).toHaveLength(2);
    const invalidBody = invalidTiles[0].querySelector('.tile-body')!;
    expect(invalidBody.getAttribute('stroke')).toBe('#dc2626');

    pointer('pointerup', window, 40 - 56, 40);

    // 回到原图：位置、选中、存档都不变
    const t1 = app.getState().tiles.find((t) => t.id === 't1')!;
    expect([t1.x, t1.y, t1.o]).toEqual([0, 0, 0]);
    expect(root.querySelectorAll('.tile.drag-invalid')).toHaveLength(0);
    expect(tileNode('t1')!.getAttribute('transform')).toContain('(30,30)');
    expect(localStorage.getItem(STORAGE_KEY)).toBe(savedBefore);
    expect(root.querySelector('#notice')!.className).toContain('notice-error');
  });

  it('整组含滚出画面的砖时，越界与叠格判定仍覆盖全组', () => {
    // 小视口只看得到列 0..2；4 块组整体右移 5 格后全部滚出画面，
    // 同时 t2 会撞上同样在画面外的砖 99 => 仍应判定叠格并回退
    let s = fourGroup();
    s = ok(addTileAt(s, '99', 6, 0));
    mount(s);
    const host = mockViewport(100, 100);
    scrollTo(host, 0, 0);
    expect(app.getRenderStats().window).toMatchObject({ minX: 0, maxX: 2, minY: 0, maxY: 2 });

    const body = root.querySelector('[data-tile-id="t2"] [data-tile-body]')!;
    pointer('pointerdown', body, 90, 40);
    pointer('pointermove', window, 90 + 5 * 56, 40);
    // 预览中的整组已在画面外：没有可见的标红节点，但判定仍发生
    expect(app.getRenderStats().mountedTiles).toBe(0);

    pointer('pointerup', window, 90 + 5 * 56, 40);
    const t2 = app.getState().tiles.find((t) => t.id === 't2')!;
    expect([t2.x, t2.y]).toEqual([1, 0]);
    expect(root.querySelector('#notice')!.textContent).toContain('叠格');

    // 越界同理：向左拖出图外，画面外整组也参与越界判定
    scrollTo(host, 0, 0);
    const back = root.querySelector('[data-tile-id="t2"] [data-tile-body]');
    if (back) {
      pointer('pointerdown', back, 90, 40);
      pointer('pointermove', window, 90 - 2 * 56, 40);
      pointer('pointerup', window, 90 - 2 * 56, 40);
      expect(root.querySelector('#notice')!.textContent).toContain('超出方格图');
    }
  });
});

describe('密排演示载入', () => {
  it('按钮载入 360 块砖 / 360 条接缝，并显示裁剪统计', () => {
    mount();
    clickEl(root.querySelector('#btn-demo-dense')!);
    expect(app.getState().tiles).toHaveLength(360);
    expect(app.getState().seams).toHaveLength(360);
    const host = mockViewport(400, 300);
    scrollTo(host, 0, 0);
    const text = root.querySelector('#render-stats')!.textContent!;
    expect(text).toContain('砖');
    expect(text).toMatch(/砖\s+\d+\/360/);
    expect(app.getRenderStats().mountedTiles).toBeLessThan(360);
  });
});
