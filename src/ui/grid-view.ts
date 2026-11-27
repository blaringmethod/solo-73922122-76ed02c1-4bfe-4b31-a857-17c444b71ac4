import { CELL_PX, GRID_COLS, GRID_ROWS, type EdgeIndex, type Seam, type Tile, type WorkState } from '../domain/types';
import { EDGE_NAMES, worldEdgeNormal } from '../domain/geometry';
import { buildGroups } from '../domain/groups';
import { SVG_H, SVG_W, tx, ty } from './layout';
import { windowContains, type CellWindow } from './viewport';

export { RULER, SVG_W, SVG_H, tx, ty } from './layout';

export const GROUP_COLORS = [
  '#2563eb', '#0d9488', '#d97706', '#dc2626',
  '#7c3aed', '#059669', '#db2777', '#4f46e5',
  '#ea580c', '#0891b2',
];

/** 为每个砖 id 分配所在组的颜色序号 */
export function groupColorMap(state: WorkState): Map<string, number> {
  const { groups } = buildGroups(state);
  const order = new Map<string, number>();
  state.tiles.forEach((t, i) => order.set(t.id, i));
  const roots = [...groups.keys()].sort((a, b) => {
    const amin = Math.min(...groups.get(a)!.map((id) => order.get(id) ?? 0));
    const bmin = Math.min(...groups.get(b)!.map((id) => order.get(id) ?? 0));
    return amin - bmin;
  });
  const map = new Map<string, number>();
  roots.forEach((r, i) => {
    for (const id of groups.get(r)!) map.set(id, i % GROUP_COLORS.length);
  });
  return map;
}

export interface PoseOverride {
  x: number;
  y: number;
  o?: 0 | 1 | 2 | 3;
}

export interface GridRenderOptions {
  state: WorkState;
  selectedTileId?: string | null;
  selectedSeamId?: string | null;
  pendingEdge?: { tileId: string; edge: EdgeIndex } | null;
  /** 拖动时的临时位姿（不落状态） */
  preview?: Map<string, PoseOverride> | null;
  previewInvalid?: boolean;
  colorMap?: Map<string, number>;
}

interface Pose {
  x: number;
  y: number;
  o: 0 | 1 | 2 | 3;
}

function effective(t: Tile, preview?: Map<string, PoseOverride> | null): Pose {
  const p = preview?.get(t.id);
  return { x: p?.x ?? t.x, y: p?.y ?? t.y, o: p?.o ?? t.o };
}

/** 接缝在 SVG 坐标中的线段端点与中点（取 A 侧边） */
export function seamGeometry(
  state: WorkState,
  seamId: string,
  preview?: Map<string, PoseOverride> | null,
): { x1: number; y1: number; x2: number; y2: number; mx: number; my: number } | undefined {
  const seam = state.seams.find((s) => s.id === seamId);
  const a = state.tiles.find((t) => t.id === seam?.a);
  if (!seam || !a) return undefined;
  const p = effective(a, preview);
  const n = worldEdgeNormal(seam.ea, p.o);
  const cx = tx(p.x) + CELL_PX / 2;
  const cy = ty(p.y) + CELL_PX / 2;
  const mx = cx + (n.x * CELL_PX) / 2;
  const my = cy + (n.y * CELL_PX) / 2;
  // 边沿切向
  const tan = { x: -n.y, y: n.x };
  const half = CELL_PX * 0.4;
  return {
    mx, my,
    x1: mx - tan.x * half,
    y1: my - tan.y * half,
    x2: mx + tan.x * half,
    y2: my + tan.y * half,
  };
}

function hashHue(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
  return h;
}

function fontSizeFor(number: string): number {
  const n = number.length;
  if (n <= 3) return 18;
  if (n <= 5) return 14;
  if (n <= 7) return 11;
  return 9;
}

const EDGE_RECTS: Record<EdgeIndex, { x: number; y: number; w: number; h: number }> = {
  0: { x: 13, y: 3, w: 30, h: 10 },
  1: { x: 43, y: 13, w: 10, h: 30 },
  2: { x: 13, y: 43, w: 30, h: 10 },
  3: { x: 3, y: 13, w: 10, h: 30 },
};

function renderTile(t: Tile, opts: GridRenderOptions, p: Pose): string {
  const colorIdx = opts.colorMap?.get(t.id) ?? 0;
  const groupColor = GROUP_COLORS[colorIdx];
  const hue = hashHue(t.number);
  const selected = opts.selectedTileId === t.id;
  const isPending = opts.pendingEdge?.tileId === t.id;
  const invalid = opts.previewInvalid && opts.preview?.has(t.id);
  const edges = ([0, 1, 2, 3] as EdgeIndex[])
    .map((e) => {
      const r = EDGE_RECTS[e];
      const picked = opts.pendingEdge?.tileId === t.id && opts.pendingEdge.edge === e;
      return `<rect class="edge-hit ${picked ? 'picked' : ''}" data-edge="${e}"
        data-tile="${t.id}" x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="5">
        <title>${worldEdgeLabel(t, e)} · ${picked ? '已选为此缝边' : '点击选为相贴边'}</title></rect>`;
    })
    .join('');

  const fs = fontSizeFor(t.number);
  return `
  <g class="tile ${selected ? 'selected' : ''} ${t.locked ? 'locked' : ''} ${invalid ? 'drag-invalid' : ''}"
     data-tile-id="${t.id}" transform="translate(${tx(p.x)},${ty(p.y)})">
    ${selected ? `<rect class="select-halo" x="-5" y="-5" width="${CELL_PX + 10}" height="${CELL_PX + 10}" rx="12"/>` : ''}
    <g class="tile-rot" transform="rotate(${p.o * 90} ${CELL_PX / 2} ${CELL_PX / 2})">
      <rect class="tile-shadow" x="2" y="3" width="52" height="52" rx="9"/>
      <rect class="tile-body" data-tile-body="1" x="1" y="1" width="54" height="54" rx="9"
        fill="hsl(${hue} 48% 89%)" stroke="${invalid ? '#dc2626' : groupColor}" stroke-width="${selected ? 3 : 2}"/>
      <!-- 花砖纹样 -->
      <g class="pattern" pointer-events="none">
        <ellipse cx="28" cy="17" rx="5" ry="8" fill="hsl(${hue} 52% 70%)" opacity="0.85"/>
        <ellipse cx="28" cy="39" rx="5" ry="8" fill="hsl(${hue} 52% 70%)" opacity="0.85"/>
        <ellipse cx="17" cy="28" rx="8" ry="5" fill="hsl(${hue} 52% 70%)" opacity="0.85"/>
        <ellipse cx="39" cy="28" rx="8" ry="5" fill="hsl(${hue} 52% 70%)" opacity="0.85"/>
        <circle cx="28" cy="28" r="5.5" fill="hsl(${hue} 58% 52%)"/>
        <rect x="22.5" y="22.5" width="11" height="11" rx="2" transform="rotate(45 28 28)"
          fill="none" stroke="hsl(${hue} 45% 45%)" stroke-width="1.4" opacity="0.7"/>
      </g>
      <!-- 朝向标记（砖的“上边”缺口三角） -->
      <polygon points="28,4 33,12 23,12" fill="#b45309" stroke="#fff7ed" stroke-width="1" pointer-events="none"/>
      <!-- 砖号（反向抵消旋转，保证任何朝向下都可认读；朝向由三角标记表达） -->
      <g transform="rotate(${-p.o * 90} ${CELL_PX / 2} ${CELL_PX / 2})" pointer-events="none">
        <rect x="5" y="18" width="46" height="21" rx="6" fill="rgba(255,255,255,0.88)"/>
        <text class="tile-number" x="28" y="${18 + 15}" text-anchor="middle"
          font-size="${fs}">${escapeXml(t.number)}</text>
      </g>
      ${edges}
    </g>
    ${t.locked ? `
      <g class="lock-badge" pointer-events="none">
        <circle cx="47" cy="9" r="9" fill="#f59e0b" stroke="#92400e" stroke-width="1.4"/>
        <rect x="43.4" y="8.6" width="7.2" height="5.6" rx="1" fill="none" stroke="#3b2503" stroke-width="1.5"/>
        <path d="M44.8 8.8 V7 a3.2 3.2 0 0 1 6.4 0 v1.8" fill="none" stroke="#3b2503" stroke-width="1.5"/>
      </g>` : ''}
    ${isPending ? `<circle class="pending-dot" cx="9" cy="9" r="4.5" fill="#2563eb" stroke="#fff" stroke-width="1.5"/>` : ''}
  </g>`;
}

/** 单块砖的外观签名：任何影响绘制结果的输入变化都会改变它 */
function tileSignature(t: Tile, opts: GridRenderOptions, p: Pose): string {
  const colorIdx = opts.colorMap?.get(t.id) ?? 0;
  const picked = opts.pendingEdge?.tileId === t.id ? opts.pendingEdge.edge : -1;
  const invalid = opts.previewInvalid && opts.preview?.has(t.id) ? 1 : 0;
  return [
    t.id, t.number, t.locked ? 1 : 0, p.x, p.y, p.o,
    opts.selectedTileId === t.id ? 1 : 0, picked, invalid, colorIdx,
  ].join('\u0001');
}

function renderSeam(s: Seam, g: NonNullable<ReturnType<typeof seamGeometry>>, active: boolean): string {
  return `
      <g class="seam-marker ${active ? 'active' : ''}" data-seam-id="${s.id}">
        <line x1="${g.x1}" y1="${g.y1}" x2="${g.x2}" y2="${g.y2}" class="seam-line"/>
        <circle cx="${g.mx}" cy="${g.my}" r="12" class="seam-hit"/>
        <circle cx="${g.mx}" cy="${g.my}" r="8.5" class="seam-dot"/>
        <text x="${g.mx}" y="${g.my + 3.4}" text-anchor="middle" class="seam-no">${s.no}</text>
        <title>接缝 J${s.no}：点击选中，可在右侧拆除</title>
      </g>`;
}

function escapeXml(s: string): string {
  return s.replace(/[<>&"']/g, (c) =>
    ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c] as string);
}

const GRID_LINES_MARKUP = (() => {
  const lines: string[] = [];
  for (let x = 0; x <= GRID_COLS; x++) {
    lines.push(`<line x1="${tx(x)}" y1="${ty(0)}" x2="${tx(x)}" y2="${ty(GRID_ROWS)}" class="grid-line"/>`);
  }
  for (let y = 0; y <= GRID_ROWS; y++) {
    lines.push(`<line x1="${tx(0)}" y1="${ty(y)}" x2="${tx(GRID_COLS)}" y2="${ty(y)}" class="grid-line"/>`);
  }
  return lines.join('');
})();

const RULER_LABELS_MARKUP = (() => {
  const labels: string[] = [];
  for (let x = 0; x < GRID_COLS; x++) {
    labels.push(`<text class="ruler-label" x="${tx(x) + CELL_PX / 2}" y="19" text-anchor="middle">${x}</text>`);
  }
  for (let y = 0; y < GRID_ROWS; y++) {
    labels.push(`<text class="ruler-label" x="16" y="${ty(y) + CELL_PX / 2 + 3}" text-anchor="middle">${y}</text>`);
  }
  return labels.join('');
})();

const CELLS_MARKUP = (() => {
  const cells: string[] = [];
  for (let y = 0; y < GRID_ROWS; y++) {
    for (let x = 0; x < GRID_COLS; x++) {
      if ((x + y) % 2 === 0) {
        cells.push(`<rect x="${tx(x)}" y="${ty(y)}" width="${CELL_PX}" height="${CELL_PX}" class="grid-cell-alt"/>`);
      }
    }
  }
  return cells.join('');
})();

const EMPTY_HINT_MARKUP = `<text x="${SVG_W / 2}" y="${SVG_H / 2}" text-anchor="middle" class="empty-hint">方格图为空 —— 先在右侧登记砖号，或载入演示场景</text>`;

/**
 * 完整渲染（不做视口裁剪）。保留给单测、离线测量与“优化前”对比使用；
 * 页面交互使用下面的 GridView，它会按视口裁剪并复用节点。
 */
export function renderGridSvg(opts: GridRenderOptions): string {
  const { state } = opts;
  const seams = state.seams
    .map((s) => {
      const g = seamGeometry(state, s.id, opts.preview);
      return g ? renderSeam(s, g, opts.selectedSeamId === s.id) : '';
    })
    .join('');
  const tiles = state.tiles
    .map((t) => renderTile(t, opts, effective(t, opts.preview)))
    .join('');
  const empty = state.tiles.length === 0 ? EMPTY_HINT_MARKUP : '';

  return `
  <svg id="grid-svg" xmlns="http://www.w3.org/2000/svg"
       width="${SVG_W}" height="${SVG_H}" viewBox="0 0 ${SVG_W} ${SVG_H}"
       role="img" aria-label="花砖方格复原图">
    <rect x="0" y="0" width="${SVG_W}" height="${SVG_H}" class="svg-bg"/>
    <g class="cells-layer">${CELLS_MARKUP}</g>
    <g class="grid-lines-layer">${GRID_LINES_MARKUP}</g>
    <g class="labels-layer">${RULER_LABELS_MARKUP}</g>
    <g class="tiles-layer">${tiles}</g>
    <g class="seams-layer">${seams}</g>
    ${empty}
  </svg>`;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function parseSvgElement(markup: string, doc: Document): SVGElement {
  const parsed = new DOMParser().parseFromString(
    `<svg xmlns="${SVG_NS}">${markup}</svg>`,
    'image/svg+xml',
  );
  const el = parsed.documentElement.firstElementChild as Element | null;
  if (!el) throw new Error('SVG 片段解析失败');
  return doc.importNode(el, true) as SVGElement;
}

/** 原地更新节点（保留元素身份，只同步属性与子树） */
function patchSvgElement(target: Element, fresh: Element): void {
  for (const attr of Array.from(target.attributes)) target.removeAttribute(attr.name);
  for (const attr of Array.from(fresh.attributes)) target.setAttribute(attr.name, attr.value);
  while (target.firstChild) target.removeChild(target.firstChild);
  for (const child of Array.from(fresh.childNodes)) target.appendChild(child);
}

interface CachedNode {
  el: SVGElement;
  sig: string;
}

/**
 * 视口裁剪 + 节点复用的 SVG 视图。
 *
 * - 只保留与“视口向外扩一格”有交集的砖 / 缝的 DOM 节点；
 * - 前后两次都可见且外观签名未变的节点完全不动（沿用原节点）；
 * - 砖被移出窗口时移除其节点，但选中 / 已选第一边等状态在调用方保存，
 *   不依赖节点存在。
 */
export class GridView {
  private readonly doc: Document;
  private readonly host: HTMLElement;
  private readonly svg: SVGSVGElement;
  private readonly tilesLayer: SVGGElement;
  private readonly seamsLayer: SVGGElement;
  private readonly emptyHint: SVGTextElement;
  private readonly tileNodes = new Map<string, CachedNode>();
  private readonly seamNodes = new Map<string, CachedNode>();

  constructor(host: HTMLElement) {
    this.host = host;
    this.doc = host.ownerDocument;
    this.svg = parseSvgElement(renderGridSvg({
      state: { tiles: [], seams: [], seq: { tile: 0, seam: 0 } },
    }), this.doc) as unknown as SVGSVGElement;
    this.tilesLayer = this.svg.querySelector('.tiles-layer') as SVGGElement;
    this.seamsLayer = this.svg.querySelector('.seams-layer') as SVGGElement;
    this.emptyHint = this.svg.querySelector('.empty-hint') as SVGTextElement;
    host.replaceChildren(this.svg);
  }

  render(opts: GridRenderOptions, win: CellWindow | null): void {
    const doc = this.doc;
    const state = opts.state;

    /* ---- 砖：按预览位姿判断是否进入绘制窗口 ---- */
    const drawnTiles = new Set<string>();
    for (const t of state.tiles) {
      const p = effective(t, opts.preview);
      if (!windowContains(win, p.x, p.y)) continue;
      drawnTiles.add(t.id);
      const sig = tileSignature(t, opts, p);
      const cached = this.tileNodes.get(t.id);
      if (cached && cached.sig === sig) continue; // 前后可见且外观未变：原节点不动
      if (cached) {
        patchSvgElement(cached.el, parseSvgElement(renderTile(t, opts, p), doc));
        cached.sig = sig;
      } else {
        const el = parseSvgElement(renderTile(t, opts, p), doc);
        this.tilesLayer.appendChild(el);
        this.tileNodes.set(t.id, { el, sig });
      }
    }
    for (const [id, cached] of this.tileNodes) {
      if (!drawnTiles.has(id)) {
        cached.el.remove();
        this.tileNodes.delete(id);
      }
    }

    /* ---- 缝：只要贴着的两块砖有一块在窗口内就画（接缝画在某块砖的边上） ---- */
    const drawnSeams = new Set<string>();
    for (const s of state.seams) {
      if (!drawnTiles.has(s.a) && !drawnTiles.has(s.b)) continue;
      const g = seamGeometry(state, s.id, opts.preview);
      if (!g) continue;
      drawnSeams.add(s.id);
      const active = opts.selectedSeamId === s.id;
      const sig = [s.id, s.no, g.x1, g.y1, g.x2, g.y2, g.mx, g.my, active ? 1 : 0].join('\u0001');
      const cached = this.seamNodes.get(s.id);
      if (cached && cached.sig === sig) continue;
      if (cached) {
        patchSvgElement(cached.el, parseSvgElement(renderSeam(s, g, active), doc));
        cached.sig = sig;
      } else {
        const el = parseSvgElement(renderSeam(s, g, active), doc);
        this.seamsLayer.appendChild(el);
        this.seamNodes.set(s.id, { el, sig });
      }
    }
    for (const [id, cached] of this.seamNodes) {
      if (!drawnSeams.has(id)) {
        cached.el.remove();
        this.seamNodes.delete(id);
      }
    }

    if (state.tiles.length === 0) this.emptyHint.removeAttribute('display');
    else this.emptyHint.setAttribute('display', 'none');
  }

  /** 当前已挂到 DOM 的砖节点 / 缝节点数量（用于验收记录） */
  mountedCounts(): { tiles: number; seams: number } {
    return { tiles: this.tileNodes.size, seams: this.seamNodes.size };
  }

  destroy(): void {
    this.tileNodes.clear();
    this.seamNodes.clear();
    this.host.replaceChildren();
  }
}

/** 供 UI 文案使用：世界坐标中某砖某边当前朝向描述 */
export function worldEdgeLabel(tile: Tile, edge: EdgeIndex): string {
  const n = worldEdgeNormal(edge, tile.o);
  const dir = n.y < 0 ? '上' : n.y > 0 ? '下' : n.x < 0 ? '左' : '右';
  return `${EDGE_NAMES[edge]}（现朝${dir}方）`;
}
