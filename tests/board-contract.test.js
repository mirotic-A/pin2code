import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

import {
  BoardContractError,
  buildBoardContract,
} from "../src/board-contract.js";

const fixturePath = fileURLToPath(
  new URL(
    "../fixtures/board-contract/minimal-netlist.json",
    import.meta.url,
  ),
);

async function loadFixture() {
  return readFile(fixturePath, "utf8");
}

test("builds components, pins and nets from a real JLCEDA netlist", async () => {
  const contract = buildBoardContract(await loadFixture());

  assert.equal(contract.schemaVersion, "0.1");
  assert.equal(contract.source.format, "jlc-eda-netlist");
  assert.equal(contract.stats.componentCount, 2);
  assert.equal(contract.stats.pinCount, 4);
  assert.equal(contract.stats.connectedPinCount, 4);
  assert.equal(contract.stats.netCount, 2);
  assert.equal(contract.stats.errorCount, 0);
  assert.equal(contract.stats.warningCount, 1);
  assert.equal(contract.diagnostics[0].code, "NO_MCU_DETECTED");

  assert.deepEqual(
    contract.components.map((component) => component.designator),
    ["R1", "R2"],
  );

  assert.deepEqual(
    contract.nets.map((net) => net.name),
    ["PIN2CODE_NET_A", "PIN2CODE_NET_B"],
  );
  assert.deepEqual(
    contract.nets[0].pins.map(
      (pin) => `${pin.designator}-${pin.pinNumber}`,
    ),
    ["R1-1", "R2-1"],
  );
});

test("rejects invalid JSON with a stable error code", () => {
  assert.throws(
    () => buildBoardContract("{not-json"),
    (error) =>
      error instanceof BoardContractError &&
      error.code === "INVALID_JSON",
  );
});

test("reports duplicate designators without discarding the contract", () => {
  const contract = buildBoardContract(
    JSON.stringify({
      version: "2.0.0",
      projectId: "fixture",
      components: {
        gge1: {
          props: { Designator: "R1", "Unique ID": "gge1" },
          pinInfoMap: {},
        },
        gge2: {
          props: { Designator: "R1", "Unique ID": "gge2" },
          pinInfoMap: {},
        },
      },
    }),
  );

  assert.equal(contract.stats.errorCount, 1);
  assert.equal(contract.diagnostics[0].code, "DUPLICATE_DESIGNATOR");
});

test("warns when a net has only one connected pin", () => {
  const contract = buildBoardContract(
    JSON.stringify({
      version: "2.0.0",
      projectId: "fixture",
      components: {
        gge1: {
          props: { Designator: "U1", "Unique ID": "gge1" },
          pinInfoMap: {
            "1": { number: "1", name: "TX", net: "UART_TX" },
          },
        },
      },
    }),
  );

  assert.equal(contract.stats.netCount, 1);
  assert.ok(
    contract.diagnostics.some(
      (diagnostic) => diagnostic.code === "SINGLE_PIN_NET",
    ),
  );
});
