/**
 * ES2023 "change-array-by-copy" methods.
 * Hermes / some RN runtimes may not ship these yet.
 *
 * Keep this file extremely small and side-effect-only.
 */

declare global {
  interface Array<T> {
    toReversed(): T[];
    toSorted(compareFn?: (a: T, b: T) => number): T[];
    toSpliced(start: number, deleteCount?: number, ...items: T[]): T[];
  }
}

if (!Array.prototype.toReversed) {
  // eslint-disable-next-line no-extend-native
  Array.prototype.toReversed = function toReversed<T>(this: T[]): T[] {
    return this.slice().reverse();
  };
}

if (!Array.prototype.toSorted) {
  // eslint-disable-next-line no-extend-native
  Array.prototype.toSorted = function toSorted<T>(
    this: T[],
    compareFn?: (a: T, b: T) => number
  ): T[] {
    // Note: native sort() is in-place; toSorted() must not mutate.
    const copy = this.slice();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (copy as any).sort(compareFn);
  };
}

if (!Array.prototype.toSpliced) {
  // eslint-disable-next-line no-extend-native
  Array.prototype.toSpliced = function toSpliced<T>(
    this: T[],
    start: number,
    deleteCount?: number,
    ...items: T[]
  ): T[] {
    const copy = this.slice();
    if (deleteCount === undefined) {
      copy.splice(start, copy.length - start, ...items);
    } else {
      copy.splice(start, deleteCount, ...items);
    }
    return copy;
  };
}

export {};


