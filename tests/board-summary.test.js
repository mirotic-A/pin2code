import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { buildBoardContract } from "../src/board-contract.js";
import { formatBoardSummary } from "../src/board-summary.js";

const fixturePath = fileURLToPath(
  new URL(
    "../fixtures/board-contract/mcu-sensor-netlist.json",
    import.meta.url,
  ),
);

test("formats board semantics without exposing raw JSON", async () => {
  const contract = buildBoardContract(
    await readFile(fixturePath, "utf8"),
  );
  const summary = formatBoardSummary(contract);

  assert.match(summary, /MCU: 1/);
  assert.match(summary, /BME280 @ 0x76/);
  assert.match(summary, /SSD1306 @ 0x3C/);
  assert.match(summary, /active=low/);
  assert.match(summary, /Diagnostics: none/);
  assert.doesNotMatch(summary, /"components"/);
});
