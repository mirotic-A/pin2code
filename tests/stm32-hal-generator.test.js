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
  generateStm32HalBoardInit,
  generateStm32HalI2cInit,
} from "../src/generators/stm32-hal.js";

const fixturePath = new URL(
  "../fixtures/board-contract/mcu-sensor-netlist.json",
  import.meta.url,
);
const profilePath = new URL(
  "../profiles/devices/stm32g030f6p6.json",
  import.meta.url,
);

async function loadContract() {
  return buildBoardContract(await readFile(fixturePath, "utf8"));
}

async function loadProfile() {
  return JSON.parse(await readFile(profilePath, "utf8"));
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
  const contract = await loadContract();
  const profile = await loadProfile();
  const result = generateStm32HalBoardHeader(contract, { profile });
  const implementation = generateStm32HalBoardInit(contract, profile);
  const i2cInit = generateStm32HalI2cInit(contract, profile, {
    timings: { I2C1: "0x10000000" },
  });
  const directory = await mkdtemp(join(tmpdir(), "pin2code-c-"));

  try {
    await writeFile(
      join(directory, "main.h"),
      `#ifndef MAIN_H
#define MAIN_H
#include <stdint.h>
typedef struct { int unused; } GPIO_TypeDef;
typedef enum { GPIO_PIN_RESET = 0, GPIO_PIN_SET = 1 } GPIO_PinState;
typedef struct {
    uint32_t Pin;
    uint32_t Mode;
    uint32_t Pull;
    uint32_t Speed;
    uint32_t Alternate;
} GPIO_InitTypeDef;
typedef struct {
    uint32_t Timing;
    uint32_t OwnAddress1;
    uint32_t AddressingMode;
    uint32_t DualAddressMode;
    uint32_t OwnAddress2;
    uint32_t OwnAddress2Masks;
    uint32_t GeneralCallMode;
    uint32_t NoStretchMode;
} I2C_InitTypeDef;
typedef struct {
    void *Instance;
    I2C_InitTypeDef Init;
} I2C_HandleTypeDef;
typedef enum { HAL_OK = 0, HAL_ERROR = 1 } HAL_StatusTypeDef;
extern GPIO_TypeDef pin2code_gpio_a;
extern GPIO_TypeDef pin2code_gpio_b;
#define GPIOA (&pin2code_gpio_a)
#define GPIOB (&pin2code_gpio_b)
#define GPIO_PIN_0 (1U << 0)
#define GPIO_PIN_1 (1U << 1)
#define GPIO_PIN_6 (1U << 6)
#define GPIO_PIN_7 (1U << 7)
#define GPIO_MODE_INPUT 0U
#define GPIO_MODE_OUTPUT_PP 1U
#define GPIO_MODE_AF_OD 2U
#define GPIO_PULLUP 1U
#define GPIO_PULLDOWN 2U
#define GPIO_NOPULL 0U
#define GPIO_SPEED_FREQ_LOW 0U
#define GPIO_AF6_I2C1 6U
#define __HAL_RCC_GPIOA_CLK_ENABLE() ((void)0)
#define __HAL_RCC_GPIOB_CLK_ENABLE() ((void)0)
#define __HAL_RCC_I2C1_CLK_ENABLE() ((void)0)
#define I2C1 ((void *)1)
#define I2C_ADDRESSINGMODE_7BIT 0U
#define I2C_DUALADDRESS_DISABLE 0U
#define I2C_OA2_NOMASK 0U
#define I2C_GENERALCALL_DISABLE 0U
#define I2C_NOSTRETCH_DISABLE 0U
HAL_StatusTypeDef HAL_I2C_Init(I2C_HandleTypeDef *);
void HAL_GPIO_Init(GPIO_TypeDef *, GPIO_InitTypeDef *);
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
      join(directory, "pin2code_board.c"),
      implementation.content,
      "utf8",
    );
    await writeFile(
      join(directory, "pin2code_i2c.c"),
      i2cInit.content,
      "utf8",
    );
    await writeFile(
      join(directory, "check.c"),
      `#include "pin2code_board.h"
int main(void) {
    PIN2CODE_Board_Init();
    (void)PIN2CODE_I2C1_Init();
    (void)PIN2CODE_I2C1_GetHandle();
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
        join(directory, "pin2code_board.c"),
        join(directory, "pin2code_i2c.c"),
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

test("generates GPIO and I2C pin initialization from an explicit profile", async () => {
  const contract = await loadContract();
  const result = generateStm32HalBoardInit(
    contract,
    await loadProfile(),
  );

  assert.match(result.content, /void PIN2CODE_Board_Init\(void\)/);
  assert.match(result.content, /__HAL_RCC_GPIOB_CLK_ENABLE\(\)/);
  assert.match(result.content, /__HAL_RCC_I2C1_CLK_ENABLE\(\)/);
  assert.match(result.content, /gpio_init\.Alternate = GPIO_AF6_I2C1/);
  assert.match(
    result.content,
    /gpio_init\.Pull = BOARD_BUTTON_SW1_ACTIVE_LOW \? GPIO_PULLUP : GPIO_PULLDOWN/,
  );
  assert.deepEqual(result.report.initialized.i2cControllers, ["I2C1"]);
});

test("rejects a profile whose I2C pin mapping disagrees with the contract", async () => {
  const contract = await loadContract();
  const profile = await loadProfile();
  profile.controllers.I2C1.pins.SCL.pin = "PB8";

  assert.throws(
    () => generateStm32HalBoardInit(contract, profile),
    (error) =>
      error instanceof BoardGenerationError &&
      error.code === "PROFILE_PIN_MISMATCH",
  );
});

test("generates an I2C handle initialization with explicit timing", async () => {
  const contract = await loadContract();
  const result = generateStm32HalI2cInit(
    contract,
    await loadProfile(),
    { timings: { I2C1: "0x10000000" } },
  );

  assert.match(result.content, /#define PIN2CODE_I2C1_TIMING 0x10000000UL/);
  assert.match(result.content, /static I2C_HandleTypeDef pin2code_hi2c_i2c1/);
  assert.match(result.content, /\.Instance = I2C1/);
  assert.match(result.content, /HAL_I2C_Init/);
  assert.equal(result.report.controllers[0].timing, "0x10000000");
});

test("requires external timing data when no timing register is supplied", async () => {
  const result = generateStm32HalI2cInit(
    await loadContract(),
    await loadProfile(),
  );

  assert.match(result.content, /#ifndef PIN2CODE_I2C1_TIMING/);
  assert.match(result.content, /#error "PIN2CODE_I2C1_TIMING/);
  assert.equal(
    result.report.controllers[0].timing,
    "external:PIN2CODE_I2C1_TIMING",
  );
});
