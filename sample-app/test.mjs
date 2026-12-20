import assert from "node:assert/strict";
import { chunk, unique } from "./index.mjs";

assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
assert.deepEqual(chunk([], 3), []);
assert.throws(() => chunk([1], 0), RangeError);
assert.deepEqual(unique([1, 1, 2, 3, 3]), [1, 2, 3]);
console.log("sample-app tests passed");
