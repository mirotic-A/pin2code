import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { buildBoardContract } from "../src/board-contract.js";
import { generateApplication } from "../src/generators/application.js";
import { generateBme280Driver } from "../src/generators/bme280.js";
import {
  generateStm32HalBoardHeader,
  generateStm32HalBoardInit,
  generateStm32HalI2cInit,
} from "../src/generators/stm32-hal.js";
import { generateSsd1306Driver } from "../src/generators/ssd1306.js";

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

test("generates a two-page sensor application loop", async () => {
  const { contract } = await loadInputs();
  const application = generateApplication(contract);

  assert.match(application.header, /PIN2CODE_App_Init/);
  assert.match(application.header, /PIN2CODE_App_Poll/);
  assert.match(application.source, /PIN2CODE_BME280_Read/);
  assert.match(application.source, /PIN2CODE_SSD1306_Refresh/);
  assert.match(application.source, /BOARD_BUTTON_SW1_IsPressed/);
  assert.match(application.source, /BOARD_LED_D1_SetActive/);
  assert.match(application.source, /PAGE 1\/2/);
  assert.match(application.source, /PAGE 2\/2/);
  assert.equal(application.report.refreshPeriodMs, 1000);
  assert.equal(application.report.buttonDebounceMs, 20);
  assert.equal(application.report.pages, 2);
});

test("complete generated STM32 application passes C syntax checking", async () => {
  const { contract, profile } = await loadInputs();
  const files = {
    "pin2code_board.h": generateStm32HalBoardHeader(contract, { profile })
      .content,
    "pin2code_board.c": generateStm32HalBoardInit(contract, profile).content,
    "pin2code_i2c.c": generateStm32HalI2cInit(contract, profile, {
      timings: { I2C1: "0x10000000" },
    }).content,
    "pin2code_bme280.h": generateBme280Driver(contract).header,
    "pin2code_bme280.c": generateBme280Driver(contract).source,
    "pin2code_ssd1306.h": generateSsd1306Driver(contract).header,
    "pin2code_ssd1306.c": generateSsd1306Driver(contract).source,
    "pin2code_app.h": generateApplication(contract).header,
    "pin2code_app.c": generateApplication(contract).source,
  };
  const directory = await mkdtemp(join(tmpdir(), "pin2code-app-"));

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
typedef enum { HAL_OK = 0, HAL_ERROR = 1, HAL_BUSY = 2 } HAL_StatusTypeDef;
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
#define GPIO_PIN_SET_STATE 1U
#define I2C1 ((void *)1)
#define I2C_ADDRESSINGMODE_7BIT 0U
#define I2C_DUALADDRESS_DISABLE 0U
#define I2C_OA2_NOMASK 0U
#define I2C_GENERALCALL_DISABLE 0U
#define I2C_NOSTRETCH_DISABLE 0U
#define I2C_MEMADD_SIZE_8BIT 1U
#define __HAL_RCC_GPIOA_CLK_ENABLE() ((void)0)
#define __HAL_RCC_GPIOB_CLK_ENABLE() ((void)0)
#define __HAL_RCC_I2C1_CLK_ENABLE() ((void)0)
void HAL_GPIO_Init(GPIO_TypeDef *, GPIO_InitTypeDef *);
void HAL_GPIO_WritePin(GPIO_TypeDef *, uint16_t, GPIO_PinState);
GPIO_PinState HAL_GPIO_ReadPin(GPIO_TypeDef *, uint16_t);
HAL_StatusTypeDef HAL_I2C_Init(I2C_HandleTypeDef *);
HAL_StatusTypeDef HAL_I2C_Mem_Read(I2C_HandleTypeDef *, uint16_t, uint16_t, uint16_t, uint8_t *, uint16_t, uint32_t);
HAL_StatusTypeDef HAL_I2C_Mem_Write(I2C_HandleTypeDef *, uint16_t, uint16_t, uint16_t, uint8_t *, uint16_t, uint32_t);
HAL_StatusTypeDef HAL_I2C_Master_Transmit(I2C_HandleTypeDef *, uint16_t, uint8_t *, uint16_t, uint32_t);
void HAL_Delay(uint32_t);
#endif
`,
      "utf8",
    );
    for (const [name, content] of Object.entries(files)) {
      await writeFile(join(directory, name), content, "utf8");
    }
    await writeFile(
      join(directory, "check.c"),
      `#include "pin2code_app.h"
int main(void) {
    if (PIN2CODE_App_Init() != HAL_OK) {
        return 1;
    }
    PIN2CODE_App_Poll(0U);
    PIN2CODE_App_Poll(1000U);
    return 0;
}
`,
      "utf8",
    );

    const cSources = Object.keys(files).filter((name) =>
      name.endsWith(".c"),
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
        ...cSources.map((name) => join(directory, name)),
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
