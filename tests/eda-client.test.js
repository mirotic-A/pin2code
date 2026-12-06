import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  createNetlistExtractionSource,
  resolveProjectFile,
} from "../src/eda-client.js";

test("builds a deterministic EDA extraction script", () => {
  const source = createNetlistExtractionSource({
    schematicName: "Power",
    pageName: "P1",
  });

  assert.match(source, /getAllSchematicPagesInfo/);
  assert.match(source, /getNetlistFile/);
  assert.match(source, /waitForReady/);
  assert.match(source, /"schematicName":"Power"/);
  assert.match(source, /"pageName":"P1"/);
});

test("resolves a project directory to its .eprj3 marker file", async () => {
  const projectDirectory = await mkdtemp(
    join(tmpdir(), "pin2code-project-test-"),
  );
  const projectFile = join(projectDirectory, "Example.eprj3");

  try {
    await writeFile(projectFile, "fixture", "utf8");
    assert.equal(await resolveProjectFile(projectDirectory), projectFile);
  } finally {
    await rm(projectDirectory, { recursive: true, force: true });
  }
});
