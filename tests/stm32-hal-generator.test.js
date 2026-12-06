import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { buildBoardContract } from "../src/board-contract.js";
import {
  BoardGenerationError,
  generateStm32HalBoardHeader,
} from "../src/generators/stm32-hal.js";

const fixturePath = new URL(
  "../fixtures/board-contract/mcu-sensor-netlist.json",
  import.meta.url,
);

async function loadContract() {
  return buildBoardContract(await readFile(fixturePath, "utf8"));
}

test("generates STM32 HAL pin, address and accessor definitions", async () => {
  const result = generateStm32HalBoardHeader(await loadContract());

  assert.match(result.content, /#define BOARD_MCU_DEVICE "STM32G030F6P6"/);
  assert.match(result.content, /#define BOARD_I2C_1_SCL_PORT GPIOB/);
  assert.match(result.content, /#define BOARD_I2C_1_SCL_PIN GPIO_PIN_6/);
  assert.match(result.content, /#define BOARD_I2C_1_SDA_PIN GPIO_PIN_7/);
  assert.match(
    result.content,
    /#define BOARD_I2C_1_U2_I2C_7BIT_ADDRESS 0x76U/,
  );
  assert.match(result.content, /#define BOARD_BUTTON_SW1_ACTIVE_LOW 1/);
  assert.match(result.content, /BOARD_BUTTON_SW1_IsPressed/);
  assert.match(result.content, /BOARD_LED_D1_SetActive/);
  assert.equal(result.report.generated.i2cBusCount, 1);
  assert.equal(result.report.generated.gpioSignalCount, 2);
});

test("refuses GPIO generation when active level is missing", async () => {
  const contract = await loadContract();
  contract.semantics.gpio[0].activeLevel = null;

  assert.throws(
    () => generateStm32HalBoardHeader(contract),
    (error) =>
      error instanceof BoardGenerationError &&
      error.code === "ACTIVE_LEVEL_REQUIRED",
  );
});

test("refuses non-STM32 MCU targets", async () => {
  const contract = await loadContract();
  const mcu = contract.components.find(
    (component) => component.role === "mcu",
  );
  mcu.device = "ESP32-C3";

  assert.throws(
    () => generateStm32HalBoardHeader(contract),
    (error) =>
      error instanceof BoardGenerationError &&
      error.code === "UNSUPPORTED_MCU",
  );
});

test("generated header passes a C syntax check with a HAL stub", async () => {
  const result = generateStm32HalBoardHeader(await loadContract());
  const directory = await mkdtemp(join(tmpdir(), "pin2code-c-"));

  try {
    await writeFile(
      join(directory, "main.h"),
      `#ifndef MAIN_H
#define MAIN_H
#include <stdint.h>
typedef struct { int unused; } GPIO_TypeDef;
typedef enum { GPIO_PIN_RESET = 0, GPIO_PIN_SET = 1 } GPIO_PinState;
extern GPIO_TypeDef pin2code_gpio_a;
extern GPIO_TypeDef pin2code_gpio_b;
#define GPIOA (&pin2code_gpio_a)
#define GPIOB (&pin2code_gpio_b)
#define GPIO_PIN_0 (1U << 0)
#define GPIO_PIN_1 (1U << 1)
#define GPIO_PIN_6 (1U << 6)
#define GPIO_PIN_7 (1U << 7)
void HAL_GPIO_WritePin(GPIO_TypeDef *, uint16_t, GPIO_PinState);
GPIO_PinState HAL_GPIO_ReadPin(GPIO_TypeDef *, uint16_t);
#endif
`,
      "utf8",
    );
    await writeFile(
      join(directory, "pin2code_board.h"),
      result.content,
      "utf8",
    );
    await writeFile(
      join(directory, "check.c"),
      `#include "pin2code_board.h"
int main(void) {
    BOARD_LED_D1_SetActive(true);
    (void)BOARD_BUTTON_SW1_IsPressed();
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
