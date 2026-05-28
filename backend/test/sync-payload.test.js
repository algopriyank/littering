import test from "node:test";
import assert from "node:assert/strict";

function buildPath({ difficulty, slug, language }) {
  const map = { javascript: "js", python3: "py", "c++": "cpp" };
  const ext = map[language] || "txt";
  return `leetcode/${difficulty}/${slug}.${ext}`;
}

test("buildPath maps language to extension", () => {
  assert.equal(buildPath({ difficulty: "easy", slug: "two-sum", language: "javascript" }), "leetcode/easy/two-sum.js");
  assert.equal(buildPath({ difficulty: "hard", slug: "merge-k-sorted-lists", language: "python3" }), "leetcode/hard/merge-k-sorted-lists.py");
});
