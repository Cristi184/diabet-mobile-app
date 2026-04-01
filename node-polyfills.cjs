/**
 * Node-side polyfills for running Expo CLI / Metro on older Node versions.
 * This runs via NODE_OPTIONS=--require=./node-polyfills.cjs (see package.json scripts).
 */

if (typeof Array.prototype.toReversed !== "function") {
  // eslint-disable-next-line no-extend-native
  Array.prototype.toReversed = function toReversed() {
    return this.slice().reverse();
  };
}

if (typeof Array.prototype.toSorted !== "function") {
  // eslint-disable-next-line no-extend-native
  Array.prototype.toSorted = function toSorted(compareFn) {
    const copy = this.slice();
    return copy.sort(compareFn);
  };
}

if (typeof Array.prototype.toSpliced !== "function") {
  // eslint-disable-next-line no-extend-native
  Array.prototype.toSpliced = function toSpliced(start, deleteCount, ...items) {
    const copy = this.slice();
    if (deleteCount === undefined) {
      copy.splice(start, copy.length - start, ...items);
    } else {
      copy.splice(start, deleteCount, ...items);
    }
    return copy;
  };
}


