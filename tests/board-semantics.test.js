import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { buildBoardContract } from "../src/board-contract.js";

const fixturePath = fileURLToPath(
  new URL(
    "../fixtures/board-contract/mcu-sensor-netlist.json",
    import.meta.url,
  ),
);

async function loadContract() {
  return buildBoardContract(await readFile(fixturePath, "utf8"));
}

test("classifies MCU, sensors, display, LED, button and passives", async () => {
  const contract = await loadContract();
  const roles = Object.fromEntries(
    contract.components.map((component) => [
      component.designator,
      component.role,
    ]),
  );

  assert.deepEqual(roles, {
    D1: "led",
    R1: "resistor",
    SW1: "button",
    U1: "mcu",
    U2: "sensor",
    U3: "display",
  });
});

test("infers one complete I2C bus with MCU pins and declared addresses", async () => {
  const contract = await loadContract();
  const bus = contract.semantics.buses.find(
    (candidate) => candidate.kind === "i2c",
  );

  assert.ok(bus);
  assert.equal(bus.confidence, "high");
  assert.equal(bus.controller, "I2C1");
  assert.equal(bus.scl.net, "I2C1_SCL");
  assert.equal(bus.sda.net, "I2C1_SDA");
  assert.equal(bus.scl.mcuPins[0].pinName, "PB6");
  assert.equal(bus.sda.mcuPins[0].pinName, "PB7");
  assert.deepEqual(
    bus.endpoints.map((endpoint) => [
      endpoint.designator,
      endpoint.address,
    ]),
    [
      ["U2", "0x76"],
      ["U3", "0x3C"],
    ],
  );
  assert.ok(bus.evidence.length >= 2);
});

test("infers LED and button GPIO constraints with explicit active levels", async () => {
  const contract = await loadContract();
  const signals = Object.fromEntries(
    contract.semantics.gpio.map((signal) => [signal.designator, signal]),
  );

  assert.equal(signals.D1.kind, "led");
  assert.equal(signals.D1.net, "LED_CTRL");
  assert.equal(signals.D1.mcuPins[0].pinName, "PA1");
  assert.equal(signals.D1.activeLevel, "high");

  assert.equal(signals.SW1.kind, "button");
  assert.equal(signals.SW1.net, "BTN_SENSE");
  assert.equal(signals.SW1.mcuPins[0].pinName, "PA0");
  assert.equal(signals.SW1.activeLevel, "low");
});

test("classifies 3V3 and GND power rails", async () => {
  const contract = await loadContract();
  const rails = Object.fromEntries(
    contract.semantics.powerRails.map((rail) => [rail.name, rail]),
  );

  assert.equal(rails["3V3"].category, "positive");
  assert.equal(rails["3V3"].nominalVoltage, 3.3);
  assert.equal(rails.GND.category, "ground");
  assert.ok(rails.GND.pins.length >= 4);
});

test("does not invent an active level that is absent from the project", () => {
  const contract = buildBoardContract(
    JSON.stringify({
      version: "2.0.0",
      projectId: "semantic-warning",
      components: {
        mcu: {
          props: {
            Designator: "U1",
            "Unique ID": "mcu",
            DeviceName: "STM32G030F6P6",
          },
          pinInfoMap: {
            "1": { number: "1", name: "PA0", net: "LED" },
          },
        },
        led: {
          props: {
            Designator: "D1",
            "Unique ID": "led",
            DeviceName: "LED_0603",
          },
          pinInfoMap: {
            "1": { number: "1", name: "A", net: "LED" },
            "2": { number: "2", name: "K", net: "GND" },
          },
        },
      },
    }),
  );

  assert.equal(contract.semantics.gpio[0].activeLevel, null);
  assert.ok(
    contract.diagnostics.some(
      (diagnostic) => diagnostic.code === "UNKNOWN_ACTIVE_LEVEL",
    ),
  );
});
