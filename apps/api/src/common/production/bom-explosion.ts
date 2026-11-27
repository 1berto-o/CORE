import { Prisma } from '@prisma/client';
import { d } from '../commercial/money';

export const MAX_BOM_DEPTH = 20;

export type Num = Prisma.Decimal | number | string;

export interface BomLineDef {
  componentId: string;
  /** quantity of component per 1 unit of parent */
  quantity: Num;
  scrapPercent?: Num;
  isPhantom?: boolean;
}

export interface BomDef {
  /** product produced by this BOM */
  productId: string;
  /** header level scrap percent applied to all children */
  scrapPercent?: Num;
  items: BomLineDef[];
}

/** BOM tree indexed by produced product id. Products without entry are purchased/leaf items. */
export type BomMap = Map<string, BomDef>;

export class BomExplosionError extends Error {
  constructor(
    public readonly code: 'CYCLE' | 'MAX_DEPTH',
    message: string,
    public readonly path: string[] = [],
  ) {
    super(message);
    this.name = 'BomExplosionError';
  }
}

export interface ExplodedLine {
  componentId: string;
  quantity: Prisma.Decimal;
  /** deepest level where the component appears (1 = direct child of root) */
  level: number;
  /** true when the component has no BOM of its own (raw/purchased) */
  isLeaf: boolean;
}

/** Factor (1 + scrap/100) */
export function scrapFactor(scrapPercent?: Num | null): Prisma.Decimal {
  return d(1).plus(d(scrapPercent ?? 0).div(100));
}

/**
 * Detects a cycle starting at `rootId` (optionally with extra virtual edges, e.g. a BOM being edited).
 * Returns the cycle path (e.g. [A, B, C, A]) or null.
 */
export function detectCycle(
  rootId: string,
  boms: BomMap,
  maxDepth = MAX_BOM_DEPTH,
): string[] | null {
  const stack: string[] = [];
  const onStack = new Set<string>();
  const done = new Set<string>();

  const visit = (id: string, depth: number): string[] | null => {
    if (onStack.has(id)) {
      const idx = stack.indexOf(id);
      return [...stack.slice(idx), id];
    }
    if (done.has(id)) return null;
    if (depth > maxDepth) {
      throw new BomExplosionError('MAX_DEPTH', `BOM depth exceeds ${maxDepth}`, [...stack, id]);
    }
    onStack.add(id);
    stack.push(id);
    const bom = boms.get(id);
    if (bom) {
      for (const line of bom.items) {
        const found = visit(line.componentId, depth + 1);
        if (found) return found;
      }
    }
    stack.pop();
    onStack.delete(id);
    done.add(id);
    return null;
  };

  return visit(rootId, 0);
}

/** Detects cycle across every BOM in the map. */
export function detectAnyCycle(boms: BomMap, maxDepth = MAX_BOM_DEPTH): string[] | null {
  for (const id of boms.keys()) {
    const c = detectCycle(id, boms, maxDepth);
    if (c) return c;
  }
  return null;
}

/** Single level explosion of `qty` units of the BOM's product. Same component lines are aggregated. */
export function explodeSingleLevel(
  bom: BomDef,
  qty: Num,
  extraScrapPercent: Num = 0,
): Array<{ componentId: string; quantity: Prisma.Decimal; isPhantom: boolean }> {
  const base = d(qty).mul(scrapFactor(extraScrapPercent)).mul(scrapFactor(bom.scrapPercent));
  const acc = new Map<string, { quantity: Prisma.Decimal; isPhantom: boolean }>();
  for (const line of bom.items) {
    const lineQty = base.mul(d(line.quantity)).mul(scrapFactor(line.scrapPercent));
    const cur = acc.get(line.componentId);
    if (cur) cur.quantity = cur.quantity.plus(lineQty);
    else acc.set(line.componentId, { quantity: lineQty, isPhantom: !!line.isPhantom });
  }
  return [...acc.entries()].map(([componentId, v]) => ({ componentId, ...v }));
}

/**
 * Multilevel explosion. Aggregates the same component across branches.
 * @param scrapPercent extra scrap applied on the root quantity
 * @param opts.includeIntermediate also return components that have their own BOM
 * @param opts.flattenPhantom (default true) phantom components are not returned, only their children
 */
export function explodeMultilevel(
  rootId: string,
  boms: BomMap,
  qty: Num,
  scrapPercent: Num = 0,
  opts: { maxDepth?: number; includeIntermediate?: boolean; flattenPhantom?: boolean } = {},
): ExplodedLine[] {
  const maxDepth = opts.maxDepth ?? MAX_BOM_DEPTH;
  const flattenPhantom = opts.flattenPhantom ?? true;
  const acc = new Map<string, ExplodedLine>();
  const path: string[] = [];

  const walk = (productId: string, quantity: Prisma.Decimal, depth: number, extraScrap: Num) => {
    if (path.includes(productId)) {
      throw new BomExplosionError('CYCLE', 'BOM cycle detected', [...path, productId]);
    }
    if (depth > maxDepth) {
      throw new BomExplosionError('MAX_DEPTH', `BOM depth exceeds ${maxDepth}`, [...path, productId]);
    }
    const bom = boms.get(productId);
    if (!bom) return;
    path.push(productId);
    for (const line of explodeSingleLevel(bom, quantity, extraScrap)) {
      const child = boms.get(line.componentId);
      const hasBom = !!child && child.items.length > 0;
      const level = depth + 1;
      const skipRecord = line.isPhantom && flattenPhantom && hasBom;
      if (!skipRecord && (!hasBom || opts.includeIntermediate)) {
        const cur = acc.get(line.componentId);
        if (cur) {
          cur.quantity = cur.quantity.plus(line.quantity);
          cur.level = Math.max(cur.level, level);
        } else {
          acc.set(line.componentId, {
            componentId: line.componentId,
            quantity: line.quantity,
            level,
            isLeaf: !hasBom,
          });
        }
      }
      if (hasBom) walk(line.componentId, line.quantity, level, 0);
    }
    path.pop();
  };

  walk(rootId, d(qty), 0, scrapPercent);
  return [...acc.values()];
}

/** Round quantity up to lot rules: at least minLot, then multiple of `multiple`. */
export function applyLotRounding(
  qty: Num,
  minLot: Num = 0,
  multiple: Num = 0,
): Prisma.Decimal {
  let q = d(qty);
  if (q.lessThanOrEqualTo(0)) return d(0);
  const min = d(minLot);
  if (q.lessThan(min)) q = min;
  const mul = d(multiple);
  if (mul.greaterThan(0)) {
    q = q.div(mul).toDecimalPlaces(0, Prisma.Decimal.ROUND_UP).mul(mul);
  }
  return q;
}
