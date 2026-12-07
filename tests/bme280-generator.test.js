import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { buildBoardContract } from "../src/board-contract.js";
import {
  generateBme280Driver,
} from "../src/generators/bme280.js";
import { generateStm32HalBoardHeader } from "../src/generators/stm32-hal.js";

const fixturePath = new URL(
  "../fixtures/board-contract/mcu-sensor-netlist.json",
  import.meta.url,
);
const profilePath = new URL(
  "../profiles/devices/stm32g030f6p6.json",
  import.meta.url,
);

async function loadInputs() {
  return {
    contract: buildBoardContract(await readFile(fixturePath, "utf8")),
    profile: JSON.parse(await readFile(profilePath, "utf8")),
  };
}

test("generates a BME280 driver bound to the contract controller and address", async () => {
  const { contract } = await loadInputs();
  const driver = generateBme280Driver(contract);

  assert.match(driver.header, /PIN2CODE_BME280_Init/);
  assert.match(driver.header, /PIN2CODE_BME280_Read/);
  assert.match(driver.source, /BOARD_I2C_1_U2_I2C_7BIT_ADDRESS/);
  assert.match(driver.source, /PIN2CODE_I2C1_GetHandle/);
  assert.match(driver.source, /compensate_temperature/);
  assert.match(driver.source, /compensate_pressure/);
  assert.match(driver.source, /compensate_humidity/);
  assert.equal(driver.report.controller, "I2C1");
  assert.equal(driver.report.address, "0x76");
});

test("generated BME280 driver passes a C syntax check", async () => {
  const { contract, profile } = await loadInputs();
  const board = generateStm32HalBoardHeader(contract, { profile });
  const driver = generateBme280Driver(contract);
  const directory = await mkdtemp(join(tmpdir(), "pin2code-bme280-"));

  try {
    await writeFile(
      join(directory, "main.h"),
      `#ifndef MAIN_H
#define MAIN_H
#include <stdint.h>
typedef struct { int unused; } GPIO_TypeDef;
typedef enum { GPIO_PIN_RESET = 0, GPIO_PIN_SET = 1 } GPIO_PinState;
typedef struct { int unused; } I2C_HandleTypeDef;
typedef enum { HAL_OK = 0, HAL_ERROR = 1, HAL_BUSY = 2 } HAL_StatusTypeDef;
#define GPIOA ((GPIO_TypeDef *)0)
#define GPIOB ((GPIO_TypeDef *)0)
#define GPIO_PIN_0 0U
#define GPIO_PIN_1 0U
#define GPIO_PIN_6 0U
#define GPIO_PIN_7 0U
#define I2C_MEMADD_SIZE_8BIT 1U
void HAL_GPIO_WritePin(GPIO_TypeDef *, uint16_t, GPIO_PinState);
GPIO_PinState HAL_GPIO_ReadPin(GPIO_TypeDef *, uint16_t);
HAL_StatusTypeDef HAL_I2C_Mem_Read(I2C_HandleTypeDef *, uint16_t, uint16_t, uint16_t, uint8_t *, uint16_t, uint32_t);
HAL_StatusTypeDef HAL_I2C_Mem_Write(I2C_HandleTypeDef *, uint16_t, uint16_t, uint16_t, uint8_t *, uint16_t, uint32_t);
void HAL_Delay(uint32_t);
#endif
`,
      "utf8",
    );
    await writeFile(
      join(directory, "pin2code_board.h"),
      board.content,
      "utf8",
    );
    await writeFile(
      join(directory, "pin2code_bme280.h"),
      driver.header,
      "utf8",
    );
    await writeFile(
      join(directory, "pin2code_bme280.c"),
      driver.source,
      "utf8",
    );
    await writeFile(
      join(directory, "check.c"),
      `#include "pin2code_bme280.h"
int main(void) {
    PIN2CODE_BME280_Data data;
    (void)PIN2CODE_BME280_Init();
    (void)PIN2CODE_BME280_Read(&data);
    return 0;
}
`,
      "utf8",
    );

    const compiler = spawnSync(
      "gcc",
      [
        "-std=c11",
        "-Wall",
        "-Wextra",
        "-Werror",
        "-fsyntax-only",
        "-I",
        directory,
        join(directory, "check.c"),
        join(directory, "pin2code_bme280.c"),
      ],
      { encoding: "utf8", windowsHide: true },
    );
    assert.equal(
      compiler.status,
      0,
      `${compiler.stdout}\n${compiler.stderr}`,
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
