import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { changed, mirrored, parts, readParity, unlisted } from "../tools/phone/parity.mjs";

const parity = readParity();

test("every feature says whether the phone has it", () => {
  assert.deepEqual(unlisted(parity), [], "Add these to ios/parity.json as phone, web or desktop");
  const found = parts();
  const stale = Object.entries(parity.features).flatMap(([feature, entry]) => !found[feature] ? [feature]
    : typeof entry === "string" ? [] : Object.keys(entry).filter(name => !found[feature].includes(name)));
  assert.deepEqual(stale, [], "Remove these from ios/parity.json");
  assert.deepEqual(unlisted({ features: { review: { reveal: "phone" } } }, { review: ["reveal", "new"] }), ["review/new"]);
});

test("web screens the phone copies haven't changed without a look at the phone", () => {
  const files = changed(parity).map(path => path + " → ios/Kotoba/" + mirrored[path]);
  assert.deepEqual(files, [], "Make the same change in the Swift file, or decide the phone doesn't need it. Then run ./run phone synced");
  for (const name of Object.values(mirrored)) assert.ok(existsSync("ios/Kotoba/" + name), name);
});
