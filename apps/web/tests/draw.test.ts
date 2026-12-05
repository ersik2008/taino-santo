
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { drawAssignments, type Exclusion } from "../src/server/draw";

function check(size: number, exclusions: Exclusion[] = []) {
  const people = Array.from({ length: size }, (_, i) => String(i));
  for (let sample = 0; sample < 32; sample++) {
    const pairs = drawAssignments(people, exclusions);
    assert.ok(pairs);
    assert.deepEqual(new Set(pairs.map(pair => pair.giver)), new Set(people));
    assert.deepEqual(new Set(pairs.map(pair => pair.recipient)), new Set(people));
    for (const { giver, recipient } of pairs) {
      assert.notEqual(giver, recipient);
      assert.ok(!exclusions.some(([a,b]) => (a === giver && b === recipient) || (b === giver && a === recipient)));
    }
  }
}

test("every participant gives and receives exactly once, including 17 participants", () => {
  check(3);
  check(6);
  check(17);
  check(64);
});

test("mutual exclusions and alternating paths produce a complete assignment", () => {
  check(4, [["0","1"],["0","2"],["1","3"]]);
  check(17, Array.from({length:17}, (_,i) => [String(i), String((i + 1) % 17)]));
});

test("impossible groups, Hall violations and duplicate participants fail cleanly", () => {
  assert.equal(drawAssignments(["a", "b", "c"], [["a", "b"]]), null);
  assert.equal(drawAssignments(["a", "b", "c", "d"], [["a", "b"], ["a", "c"], ["b", "c"]]), null);
  assert.equal(drawAssignments(["a", "a", "c"], []), null);
  assert.equal(drawAssignments(["a", "b"], []), null);
});
