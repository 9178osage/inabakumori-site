const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

const json = file => JSON.parse(fs.readFileSync(file, "utf8"));
const atLeast = (version, floor) => {
  const a = version.split(".").map(Number), b = floor.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return true;
};

const parseOverrideFloor = spec => {
  assert.equal(typeof spec, "string", `expected semver override string, got ${typeof spec}`);
  const match = spec.match(/^(?:\^|>=)?(\d+\.\d+\.\d+)$/u);
  assert.ok(match, `override "${spec}" must specify a plain semver floor`);
  return match[1];
};

test("eslint's minimatch stays on 11.0.10 or later", () => {
  const overrideFloor = parseOverrideFloor(json("package.json").overrides?.minimatch);
  assert.ok(atLeast(overrideFloor, "11.0.10"), `package.json overrides.minimatch ${overrideFloor} is below 11.0.10`);
  const packages = json("package-lock.json").packages;
  const copies = Object.entries(packages).filter(([name]) => name.endsWith("node_modules/minimatch"));
  assert.ok(copies.length > 0);
  for (const [name, entry] of copies) assert.ok(atLeast(entry.version, "11.0.10"), `${name} ${entry.version} is below 11.0.10`);
});

test("the backend's follow-redirects stays on 1.16.2 or later", () => {
  const overrideFloor = parseOverrideFloor(json("backend/package.json").overrides?.["follow-redirects"]);
  assert.ok(atLeast(overrideFloor, "1.16.2"), `backend/package.json overrides.follow-redirects ${overrideFloor} is below 1.16.2`);
  const packages = json("backend/package-lock.json").packages;
  const copies = Object.entries(packages).filter(([name]) => name.endsWith("node_modules/follow-redirects"));
  assert.ok(copies.length > 0);
  for (const [name, entry] of copies) assert.ok(atLeast(entry.version, "1.16.2"), `${name} ${entry.version} is below 1.16.2`);
});

test("root and backend cross-spawn stay on 7.1.0 or later", () => {
  for (const lockfile of ["package-lock.json", "backend/package-lock.json"]) {
    const packages = json(lockfile).packages;
    const copies = Object.entries(packages).filter(([name]) => name.endsWith("node_modules/cross-spawn"));
    assert.ok(copies.length > 0, `${lockfile} should contain cross-spawn`);
    for (const [name, entry] of copies) assert.ok(atLeast(entry.version, "7.1.0"), `${lockfile} ${name} ${entry.version} is below 7.1.0`);
  }
});

test("backend axios and semver stay at or above patched releases", () => {
  const packages = json("backend/package-lock.json").packages;
  for (const [pkg, floor] of [["axios", "1.23.0"], ["semver", "7.8.6"]]) {
    const copies = Object.entries(packages).filter(([name]) => name.endsWith(`node_modules/${pkg}`));
    assert.ok(copies.length > 0, `backend/package-lock.json should contain ${pkg}`);
    for (const [name, entry] of copies) assert.ok(atLeast(entry.version, floor), `backend/package-lock.json ${name} ${entry.version} is below ${floor}`);
  }
});
