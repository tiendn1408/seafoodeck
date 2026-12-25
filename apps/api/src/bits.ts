/**
 * Sets of row numbers as bits. Whether three species of a deck go together is a question about all
 * its pairs; with bits it is answered 32 rows at a time, whatever the names look like.
 */
export type Bits = Uint32Array;

export const noBits = (size: number): Bits => new Uint32Array((size + 31) >>> 5);
export const addBit = (bits: Bits, i: number) => void (bits[i >>> 5] |= 1 << (i & 31));
export const dropBit = (bits: Bits, i: number) => void (bits[i >>> 5] &= ~(1 << (i & 31)));
export const hasBit = (bits: Bits, i: number) => (bits[i >>> 5] & (1 << (i & 31))) !== 0;
/** Takes the members of `other` out of `bits`. */
export function dropAll(bits: Bits, other: Bits) {
  for (let w = 0; w < bits.length; w++) bits[w] &= ~other[w];
}
/** The first member of `a` that is not in `b`, or -1. */
export function firstOutside(a: Bits, b: Bits): number {
  for (let w = 0; w < a.length; w++) {
    const left = a[w] & ~b[w];
    if (left) return w * 32 + 31 - Math.clz32(left & -left);
  }
  return -1;
}

/** Row numbers by name. */
export class NameRows {
  private lists = new Map<string, number[]>();
  private sets = new Map<string, Bits>();
  constructor(private size: number) {}
  get names() {
    return this.lists.size;
  }
  add(name: string, row: number) {
    const list = this.lists.get(name);
    if (list) list.push(row);
    else this.lists.set(name, [row]);
  }
  /** Adds the rows that have `name` to `into`. */
  collect(name: string, into: Bits) {
    const list = this.lists.get(name);
    if (!list) return;
    if (list.length <= into.length) {
      for (const i of list) addBit(into, i);
      return;
    }
    let set = this.sets.get(name);
    if (!set) {
      set = noBits(this.size);
      for (const i of list) addBit(set, i);
      this.sets.set(name, set);
    }
    for (let w = 0; w < into.length; w++) into[w] |= set[w];
  }
}
