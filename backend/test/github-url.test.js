import test from "node:test";
import assert from "node:assert/strict";
import { formatRepoUrl, parseRepoUrl } from "../../extension/github-api.js";

test("parse SSH repo URL", () => {
  assert.deepEqual(parseRepoUrl("git@github.com:algopriyank/problems.git"), {
    repoOwner: "algopriyank",
    repoName: "problems"
  });
});

test("parse HTTPS repo URL", () => {
  assert.deepEqual(parseRepoUrl("https://github.com/algopriyank/problems"), {
    repoOwner: "algopriyank",
    repoName: "problems"
  });
});

test("format SSH repo URL", () => {
  assert.equal(formatRepoUrl("algopriyank", "problems"), "git@github.com:algopriyank/problems.git");
});
