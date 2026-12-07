import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { buildBoardContract } from "../src/board-contract.js";
import {
  generateSsd1306Driver,
} from "../src/generators/ssd1306.js";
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

test("generates an SSD1306 driver bound to the contract", async () => {
  const { contract } = await loadInputs();
  const driver = generateSsd1306Driver(contract);

  assert.match(driver.header, /PIN2CODE_SSD1306_Init/);
  assert.match(driver.header, /PIN2CODE_SSD1306_DrawString/);
  assert.match(driver.source, /BOARD_I2C_1_U3_I2C_7BIT_ADDRESS/);
  assert.match(driver.source, /PIN2CODE_I2C1_GetHandle/);
  assert.match(driver.source, /PIN2CODE_SSD1306_Refresh/);
  assert.equal(driver.report.address, "0x3C");
  assert.equal(driver.report.width, 128);
  assert.equal(driver.report.height, 64);
});

test("generated SSD1306 driver passes a C syntax check", async () => {
  const { contract, profile } = await loadInputs();
  const board = generateStm32HalBoardHeader(contract, { profile });
  const driver = generateSsd1306Driver(contract);
  const directory = await mkdtemp(join(tmpdir(), "pin2code-ssd1306-"));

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
void HAL_GPIO_WritePin(GPIO_TypeDef *, uint16_t, GPIO_PinState);
GPIO_PinState HAL_GPIO_ReadPin(GPIO_TypeDef *, uint16_t);
HAL_StatusTypeDef HAL_I2C_Master_Transmit(I2C_HandleTypeDef *, uint16_t, uint8_t *, uint16_t, uint32_t);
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
      join(directory, "pin2code_ssd1306.h"),
      driver.header,
      "utf8",
    );
    await writeFile(
      join(directory, "pin2code_ssd1306.c"),
      driver.source,
      "utf8",
    );
    await writeFile(
      join(directory, "check.c"),
      `#include "pin2code_ssd1306.h"
int main(void) {
    PIN2CODE_SSD1306_Clear();
    PIN2CODE_SSD1306_DrawString(0U, 0U, "T:23.5C H:45.2%");
    (void)PIN2CODE_SSD1306_Refresh();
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
        join(directory, "pin2code_ssd1306.c"),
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
