import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { buildBoardContract } from "../src/board-contract.js";
import { analyzeEco, formatEcoSummary } from "../src/eco.js";

const oldFixture = fileURLToPath(
  new URL(
    "../fixtures/board-contract/mcu-sensor-netlist.json",
    import.meta.url,
  ),
);
const newFixture = fileURLToPath(
  new URL(
    "../fixtures/board-contract/mcu-sensor-netlist-v2.json",
    import.meta.url,
  ),
);
const legacyRoot = fileURLToPath(
  new URL("../fixtures/eco/legacy", import.meta.url),
);

async function loadContracts() {
  return {
    oldContract: buildBoardContract(await readFile(oldFixture, "utf8")),
    newContract: buildBoardContract(await readFile(newFixture, "utf8")),
  };
}

test("detects breaking pin, level and address changes", async () => {
  const { oldContract, newContract } = await loadContracts();
  const report = await analyzeEco(oldContract, newContract);
  const ids = report.changes.map((change) => change.id);

  assert.ok(ids.includes("gpio.mcuPin.changed:D1"));
  assert.ok(ids.includes("gpio.activeLevel.changed:D1"));
  assert.ok(ids.includes("gpio.mcuPin.changed:SW1"));
  assert.ok(ids.includes("i2c.SCL_MCU_PIN.changed:I2C1"));
  assert.ok(ids.includes("i2c.SDA_MCU_PIN.changed:I2C1"));
  assert.ok(ids.includes("i2c.address.changed:I2C1:U2"));
  assert.ok(report.summary.breaking >= 6);
});

test("maps semantic changes to exact source files and lines", async () => {
  const { oldContract, newContract } = await loadContracts();
  const report = await analyzeEco(oldContract, newContract, {
    generatedRoot: legacyRoot,
  });
  const ledChange = report.changes.find(
    (change) => change.id === "gpio.mcuPin.changed:D1",
  );

  assert.ok(ledChange);
  assert.ok(
    ledChange.affected.some(
      (item) => item.file === "board.h" && item.line === 12,
    ),
  );
  assert.ok(
    ledChange.affected.some(
      (item) => item.file === "main.c" && item.line === 4,
    ),
  );
  assert.ok(
    report.impactedFiles.some(
      (file) => file.file === "board.h" && file.lines.includes(12),
    ),
  );
  assert.ok(
    report.impactedFiles.some(
      (file) => file.file === "main.c" && file.lines.includes(4),
    ),
  );
  const sclChange = report.changes.find(
    (change) => change.id === "i2c.SCL_MCU_PIN.changed:I2C1",
  );
  assert.ok(
    sclChange.affected.some(
      (item) => item.file === "board.h" && item.line === 7,
    ),
  );
});

test("formats a human-readable ECO report", async () => {
  const { oldContract, newContract } = await loadContracts();
  const report = await analyzeEco(oldContract, newContract, {
    generatedRoot: legacyRoot,
  });
  const summary = formatEcoSummary(report);

  assert.match(summary, /PIN2CODE ECO Impact/);
  assert.match(summary, /breaking:/);
  assert.match(summary, /D1 led mcuPin changed: PA1 -> PB1/);
  assert.match(summary, /board\.h:12/);
  assert.match(summary, /main\.c:4/);
});
