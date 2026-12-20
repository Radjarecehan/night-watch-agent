// Tiny sample module. It intentionally has no runtime dependency on
// lodash being installed: the night watch manages the pinned version in
// package.json, and these pure functions are what the tests exercise.
export function chunk(items, size) {
  if (!Number.isInteger(size) || size < 1) {
    throw new RangeError("size must be a positive integer");
  }
  const groups = [];
  for (let index = 0; index < items.length; index += size) {
    groups.push(items.slice(index, index + size));
  }
  return groups;
}

export function unique(items) {
  return [...new Set(items)];
}
