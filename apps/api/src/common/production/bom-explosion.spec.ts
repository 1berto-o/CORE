import {
  applyLotRounding, BomExplosionError, BomMap, detectCycle, explodeMultilevel,
} from './bom-explosion';

const bom = (productId: string, items: Array<[string, number, number?, boolean?]>, scrap = 0) => ({
  productId,
  scrapPercent: scrap,
  items: items.map(([componentId, quantity, scrapPercent, isPhantom]) => ({
    componentId, quantity, scrapPercent, isPhantom,
  })),
});

describe('bom-explosion', () => {
  it('aggregates the same component across branches', () => {
    const m: BomMap = new Map([
      ['FG', bom('FG', [['A', 2], ['B', 1]])],
      ['A', bom('A', [['RAW', 3]])],
      ['B', bom('B', [['RAW', 4]])],
    ]);
    const lines = explodeMultilevel('FG', m, 10);
    expect(lines).toHaveLength(1);
    expect(lines[0].componentId).toBe('RAW');
    // 10*(2*3 + 1*4) = 100
    expect(lines[0].quantity.toString()).toBe('100');
    expect(lines[0].level).toBe(2);
    expect(lines[0].isLeaf).toBe(true);
  });

  it('applies scrap at root, header and line level', () => {
    const m: BomMap = new Map([['FG', bom('FG', [['RAW', 1, 10]], 10)]]);
    const [l] = explodeMultilevel('FG', m, 100, 0);
    expect(l.quantity.toDecimalPlaces(4).toString()).toBe('121'); // 100*1.1*1.1
    const [l2] = explodeMultilevel('FG', m, 100, 10);
    expect(l2.quantity.toDecimalPlaces(4).toString()).toBe('133.1');
  });

  it('can include intermediates and flattens phantoms', () => {
    const m: BomMap = new Map([
      ['FG', bom('FG', [['SUB', 1], ['PH', 1, 0, true]])],
      ['SUB', bom('SUB', [['RAW', 2]])],
      ['PH', bom('PH', [['RAW2', 5]])],
    ]);
    const ids = explodeMultilevel('FG', m, 1, 0, { includeIntermediate: true }).map((l) => l.componentId).sort();
    expect(ids).toEqual(['RAW', 'RAW2', 'SUB']);
  });

  it('detects cycles', () => {
    const m: BomMap = new Map([
      ['A', bom('A', [['B', 1]])],
      ['B', bom('B', [['C', 1]])],
      ['C', bom('C', [['A', 1]])],
    ]);
    expect(detectCycle('A', m)).toEqual(['A', 'B', 'C', 'A']);
    expect(() => explodeMultilevel('A', m, 1)).toThrow(BomExplosionError);
    expect(detectCycle('A', new Map([['A', bom('A', [['B', 1]])]]))).toBeNull();
  });

  it('protects max depth', () => {
    const m: BomMap = new Map();
    for (let i = 0; i < 30; i++) m.set(`P${i}`, bom(`P${i}`, [[`P${i + 1}`, 1]]));
    expect(() => detectCycle('P0', m, 20)).toThrow(/depth/);
    expect(() => explodeMultilevel('P0', m, 1, 0, { maxDepth: 20 })).toThrow(/depth/);
  });

  it('rounds lots', () => {
    expect(applyLotRounding(7, 10, 0).toString()).toBe('10');
    expect(applyLotRounding(31, 1, 25).toString()).toBe('50');
    expect(applyLotRounding(0, 5, 5).toString()).toBe('0');
  });
});
