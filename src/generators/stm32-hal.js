import { assertBoardCanGenerate } from '../board-validation.js';

export class BoardGenerationError extends Error {
  constructor(code, message, details = undefined) {
    super(message);
    this.name = "BoardGenerationError";
    this.code = code;
    this.details = details;
  }
}

function sanitizeToken(value) {
  const token = String(value ?? "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (!token) {
    throw new BoardGenerationError(
      "INVALID_IDENTIFIER",
      `Cannot create a C identifier from "${value}"`,
    );
  }
  return token;
}

function parseStm32Pin(pinName, context) {
  const match = /^P([A-K])(\d{1,2})$/i.exec(pinName ?? "");
  if (!match) {
    throw new BoardGenerationError(
      "INVALID_STM32_PIN",
      `Pin "${pinName}" in ${context} is not a supported STM32 pin name`,
      { pinName, context },
    );
  }

  const number = Number(match[2]);
  if (!Number.isInteger(number) || number < 0 || number > 15) {
    throw new BoardGenerationError(
      "INVALID_STM32_PIN_NUMBER",
      `Pin "${pinName}" in ${context} is outside STM32 GPIO range 0-15`,
      { pinName, context },
    );
  }

  return {
    port: `GPIO${match[1].toUpperCase()}`,
    pin: number,
    macro: `GPIO_PIN_${number}`,
    name: `P${match[1].toUpperCase()}${number}`,
  };
}

function normalizeI2cAddress(address) {
  const text = String(address ?? "").trim();
  if (!text) return null;

  const value = /^0x[0-9a-f]+$/i.test(text)
    ? Number.parseInt(text.slice(2), 16)
    : /^\d+$/.test(text)
      ? Number.parseInt(text, 10)
      : Number.NaN;

  if (!Number.isInteger(value) || value < 0 || value > 0x7f) {
    throw new BoardGenerationError(
      "INVALID_I2C_ADDRESS",
      `I2C address "${text}" is not a valid 7-bit address`,
      { address: text },
    );
  }

  return `0x${value.toString(16).toUpperCase().padStart(2, "0")}U`;
}

function requireSingleMcuPin(pins, context) {
  if (!pins || pins.length !== 1) {
    throw new BoardGenerationError(
      "AMBIGUOUS_MCU_PIN",
      `${context} must resolve to exactly one MCU pin`,
      { mcuPins: pins ?? [] },
    );
  }
  return pins[0];
}

function validateContract(contract) {
  if (!contract || contract.schemaVersion !== "0.1") {
    throw new BoardGenerationError(
      "UNSUPPORTED_CONTRACT",
      "Expected a Board Contract with schemaVersion 0.1",
    );
  }

  assertBoardCanGenerate(contract);
  const mcus = (contract.components ?? []).filter(
    (component) => component.role === "mcu",
  );
  if (mcus.length !== 1) {
    throw new BoardGenerationError(
      "MCU_SELECTION_REQUIRED",
      `Expected exactly one MCU, found ${mcus.length}`,
      {
        mcus: mcus.map((mcu) => ({
          designator: mcu.designator,
          device: mcu.device,
        })),
      },
    );
  }

  if (!/^STM32/i.test(mcus[0].device ?? "")) {
    throw new BoardGenerationError(
      "UNSUPPORTED_MCU",
      `STM32 HAL generation does not support "${mcus[0].device ?? "unknown"}"`,
      { mcu: mcus[0].device ?? null },
    );
  }

  for (const bus of contract.semantics?.buses ?? []) {
    if (bus.kind !== "i2c") continue;
    requireSingleMcuPin(bus.scl?.mcuPins, `${bus.id} SCL`);
    requireSingleMcuPin(bus.sda?.mcuPins, `${bus.id} SDA`);
  }

  for (const signal of contract.semantics?.gpio ?? []) {
    if (signal.activeLevel !== "high" && signal.activeLevel !== "low") {
      throw new BoardGenerationError(
        "ACTIVE_LEVEL_REQUIRED",
        `${signal.designator ?? signal.componentId} has no declared active level`,
        { signal: signal.id ?? null },
      );
    }
    requireSingleMcuPin(
      signal.mcuPins,
      `${signal.designator ?? signal.componentId} GPIO`,
    );
  }

  return mcus[0];
}

function validateDeviceProfile(contract, profile) {
  const mcu = validateContract(contract);
  if (!profile || profile.schemaVersion !== "0.1") {
    throw new BoardGenerationError(
      "DEVICE_PROFILE_REQUIRED",
      "A device capability profile is required for board initialization",
    );
  }
  if (profile.device !== mcu.device) {
    throw new BoardGenerationError(
      "DEVICE_PROFILE_MISMATCH",
      `Profile is for "${profile.device}", contract MCU is "${mcu.device}"`,
      { profileDevice: profile.device, contractDevice: mcu.device },
    );
  }

  const buses = (contract.semantics?.buses ?? []).filter(
    (bus) => bus.kind === "i2c",
  );
  for (const bus of buses) {
    if (!bus.controller) {
      throw new BoardGenerationError(
        "I2C_CONTROLLER_REQUIRED",
        `${bus.id} does not identify an I2C controller`,
      );
    }
    const controller = profile.controllers?.[bus.controller];
    if (!controller) {
      throw new BoardGenerationError(
        "CONTROLLER_NOT_IN_PROFILE",
        `Profile has no capability entry for ${bus.controller}`,
        { controller: bus.controller },
      );
    }
    if (!/^__HAL_RCC_[A-Z0-9]+_CLK_ENABLE$/.test(controller.clockMacro ?? "")) {
      throw new BoardGenerationError(
        "INVALID_CLOCK_MACRO",
        `Invalid clock macro for ${bus.controller}`,
        { controller: bus.controller, clockMacro: controller.clockMacro },
      );
    }
    if (!/^[A-Z_][A-Z0-9_]*$/.test(controller.timingMacro ?? "")) {
      throw new BoardGenerationError(
        "INVALID_TIMING_MACRO",
        `Invalid I2C timing macro for ${bus.controller}`,
        { controller: bus.controller, timingMacro: controller.timingMacro },
      );
    }

    const sclPin = requireSingleMcuPin(bus.scl?.mcuPins, `${bus.id} SCL`);
    const sdaPin = requireSingleMcuPin(bus.sda?.mcuPins, `${bus.id} SDA`);
    for (const [signal, pin] of [
      ["SCL", sclPin],
      ["SDA", sdaPin],
    ]) {
      const capability = controller.pins?.[signal];
      if (!capability) {
        throw new BoardGenerationError(
          "PIN_CAPABILITY_NOT_FOUND",
          `Profile has no ${signal} capability for ${bus.controller}`,
          { controller: bus.controller, signal },
        );
      }
      if (capability.pin !== pin.pinName) {
        throw new BoardGenerationError(
          "PROFILE_PIN_MISMATCH",
          `${bus.controller} ${signal} profile expects ${capability.pin}, contract uses ${pin.pinName}`,
          {
            controller: bus.controller,
            signal,
            expected: capability.pin,
            actual: pin.pinName,
          },
        );
      }
      if (
        !/^GPIO_AF[0-9]+_[A-Z0-9_]+$/.test(
          capability.alternateFunctionMacro ?? "",
        )
      ) {
        throw new BoardGenerationError(
          "INVALID_AF_MACRO",
          `Invalid alternate-function macro for ${bus.controller} ${signal}`,
          {
            controller: bus.controller,
            signal,
            alternateFunctionMacro: capability.alternateFunctionMacro,
          },
        );
      }
    }
  }

  return { mcu, buses };
}

function renderI2cBus(bus, index) {
  const lines = [];
  const sclPin = parseStm32Pin(
    requireSingleMcuPin(bus.scl?.mcuPins, `${bus.id} SCL`).pinName,
    `${bus.id} SCL`,
  );
  const sdaPin = parseStm32Pin(
    requireSingleMcuPin(bus.sda?.mcuPins, `${bus.id} SDA`).pinName,
    `${bus.id} SDA`,
  );
  const prefix = `BOARD_I2C_${index}`;

  lines.push(`/* ${bus.id}; evidence: ${bus.evidence?.length ?? 0} item(s) */`);
  lines.push(`#define ${prefix}_SCL_PORT ${sclPin.port}`);
  lines.push(`#define ${prefix}_SCL_PIN ${sclPin.macro}`);
  lines.push(`#define ${prefix}_SDA_PORT ${sdaPin.port}`);
  lines.push(`#define ${prefix}_SDA_PIN ${sdaPin.macro}`);
  lines.push(`#define ${prefix}_SCL_NET "${bus.scl.net}"`);
  lines.push(`#define ${prefix}_SDA_NET "${bus.sda.net}"`);

  for (const endpoint of bus.endpoints ?? []) {
    const endpointToken = sanitizeToken(
      endpoint.designator ?? endpoint.componentId,
    );
    const address = normalizeI2cAddress(endpoint.address);
    if (address) {
      lines.push(
        `#define ${prefix}_${endpointToken}_I2C_7BIT_ADDRESS ${address}`,
      );
    }
  }
  return lines;
}

function renderGpioSignal(signal) {
  const lines = [];
  const role = sanitizeToken(signal.kind);
  const designator = sanitizeToken(
    signal.designator ?? signal.componentId,
  );
  const pin = parseStm32Pin(
    requireSingleMcuPin(
      signal.mcuPins,
      `${signal.designator ?? signal.componentId} GPIO`,
    ).pinName,
    `${signal.designator ?? signal.componentId} GPIO`,
  );
  const prefix = `BOARD_${role}_${designator}`;

  lines.push(
    `/* ${signal.net}; evidence: ${signal.evidence?.length ?? 0} item(s) */`,
  );
  lines.push(`#define ${prefix}_PORT ${pin.port}`);
  lines.push(`#define ${prefix}_PIN ${pin.macro}`);
  lines.push(`#define ${prefix}_NET "${signal.net}"`);
  lines.push(
    `#define ${prefix}_ACTIVE_LOW ${signal.activeLevel === "low" ? "1" : "0"}`,
  );
  return { lines, prefix };
}

export function generateStm32HalBoardHeader(contract, { profile = null } = {}) {
  const mcu = validateContract(contract);
  const buses = (contract.semantics?.buses ?? []).filter(
    (bus) => bus.kind === "i2c",
  );
  const gpio = contract.semantics?.gpio ?? [];
  const lines = [];
  const gpioDefinitions = [];

  lines.push("/*");
  lines.push(" * Generated by PIN2CODE.");
  lines.push(" * This file is derived from the EDA Board Contract.");
  lines.push(" * Review the source evidence before production use.");
  lines.push(" */");
  lines.push("#ifndef PIN2CODE_BOARD_GENERATED_H");
  lines.push("#define PIN2CODE_BOARD_GENERATED_H");
  lines.push("");
  lines.push("#include <stdbool.h>");
  lines.push("#include <stdint.h>");
  lines.push('#include "main.h"');
  lines.push("");
  lines.push(
    `#define BOARD_MCU_DEVICE "${(mcu.device ?? "").replaceAll('"', '\\"')}"`,
  );
  lines.push(
    `#define BOARD_MCU_DESIGNATOR "${mcu.designator ?? mcu.id}"`,
  );
  lines.push("");

  for (let index = 0; index < buses.length; index += 1) {
    lines.push(...renderI2cBus(buses[index], index + 1));
    lines.push("");
  }

  for (const signal of gpio) {
    const rendered = renderGpioSignal(signal);
    lines.push(...rendered.lines);
    lines.push("");
    gpioDefinitions.push({ signal, prefix: rendered.prefix });
  }

  lines.push("#ifdef __cplusplus");
  lines.push('extern "C" {');
  lines.push("#endif");
  lines.push("");

  if (profile) {
    lines.push("void PIN2CODE_Board_Init(void);");
    lines.push("");
    for (const bus of buses) {
      lines.push(
        `HAL_StatusTypeDef PIN2CODE_${bus.controller}_Init(void);`,
      );
      lines.push(
        `I2C_HandleTypeDef *PIN2CODE_${bus.controller}_GetHandle(void);`,
      );
    }
    if (buses.length) lines.push("");
  }

  for (const definition of gpioDefinitions) {
    const { signal, prefix } = definition;
    if (signal.kind === "led") {
      lines.push(
        `static inline void ${prefix}_SetActive(bool active) {`,
      );
      lines.push(
        `    HAL_GPIO_WritePin(${prefix}_PORT, ${prefix}_PIN, ` +
          "active ? GPIO_PIN_SET : GPIO_PIN_RESET);",
      );
      lines.push("}");
      lines.push("");
    } else if (signal.kind === "button") {
      lines.push(
        `static inline bool ${prefix}_IsPressed(void) {`,
      );
      lines.push(
        `    const GPIO_PinState state = HAL_GPIO_ReadPin(${prefix}_PORT, ${prefix}_PIN);`,
      );
      lines.push(
        `    return ${prefix}_ACTIVE_LOW ? state == GPIO_PIN_RESET : state == GPIO_PIN_SET;`,
      );
      lines.push("}");
      lines.push("");
    }
  }

  lines.push("#ifdef __cplusplus");
  lines.push("}");
  lines.push("#endif");
  lines.push("");
  lines.push("#endif /* PIN2CODE_BOARD_GENERATED_H */");
  lines.push("");

  return {
    content: lines.join("\n"),
    report: {
      schemaVersion: "0.1",
      generator: "stm32-hal-board-header",
      sourceProjectId: contract.source?.projectId ?? null,
      mcu: {
        designator: mcu.designator ?? null,
        device: mcu.device ?? null,
      },
      generated: {
        i2cBusCount: buses.length,
        gpioSignalCount: gpio.length,
      },
      evidence: {
        mcuRole: mcu.roleEvidence ?? [],
      },
    },
  };
}

export function generateStm32HalBoardInit(contract, profile) {
  const { mcu, buses } = validateDeviceProfile(contract, profile);
  const gpio = contract.semantics?.gpio ?? [];
  const usedPorts = new Set();

  for (const bus of buses) {
    const scl = parseStm32Pin(bus.scl.mcuPins[0].pinName, `${bus.id} SCL`);
    const sda = parseStm32Pin(bus.sda.mcuPins[0].pinName, `${bus.id} SDA`);
    usedPorts.add(scl.port);
    usedPorts.add(sda.port);
  }
  for (const signal of gpio) {
    const pin = parseStm32Pin(
      signal.mcuPins[0].pinName,
      `${signal.designator ?? signal.componentId} GPIO`,
    );
    usedPorts.add(pin.port);
  }

  const lines = [];
  lines.push("/*");
  lines.push(" * Generated by PIN2CODE.");
  lines.push(" * GPIO and alternate-function setup derived from EDA constraints.");
  lines.push(" */");
  lines.push('#include "pin2code_board.h"');
  lines.push("");
  lines.push("void PIN2CODE_Board_Init(void) {");
  lines.push("    GPIO_InitTypeDef gpio_init = {0};");
  lines.push("");

  for (const port of [...usedPorts].sort()) {
    lines.push(`    __HAL_RCC_${port}_CLK_ENABLE();`);
  }
  lines.push("");

  for (let index = 0; index < buses.length; index += 1) {
    const bus = buses[index];
    const busNumber = index + 1;
    const controller = profile.controllers[bus.controller];
    const sclProfile = controller.pins.SCL;
    const sdaProfile = controller.pins.SDA;
    const scl = parseStm32Pin(sclProfile.pin, `${bus.controller} SCL`);
    const sda = parseStm32Pin(sdaProfile.pin, `${bus.controller} SDA`);

    lines.push(`    ${controller.clockMacro}();`);
    lines.push(`    gpio_init.Mode = GPIO_MODE_AF_OD;`);
    lines.push(`    gpio_init.Pull = GPIO_PULLUP;`);
    lines.push(`    gpio_init.Speed = GPIO_SPEED_FREQ_LOW;`);
    lines.push(`    gpio_init.Alternate = ${sclProfile.alternateFunctionMacro};`);

    if (scl.port === sda.port) {
      lines.push(
        `    gpio_init.Pin = BOARD_I2C_${busNumber}_SCL_PIN | BOARD_I2C_${busNumber}_SDA_PIN;`,
      );
      lines.push(
        `    HAL_GPIO_Init(BOARD_I2C_${busNumber}_SCL_PORT, &gpio_init);`,
      );
    } else {
      lines.push(`    gpio_init.Pin = BOARD_I2C_${busNumber}_SCL_PIN;`);
      lines.push(
        `    HAL_GPIO_Init(BOARD_I2C_${busNumber}_SCL_PORT, &gpio_init);`,
      );
      lines.push(`    gpio_init.Alternate = ${sdaProfile.alternateFunctionMacro};`);
      lines.push(`    gpio_init.Pin = BOARD_I2C_${busNumber}_SDA_PIN;`);
      lines.push(
        `    HAL_GPIO_Init(BOARD_I2C_${busNumber}_SDA_PORT, &gpio_init);`,
      );
    }
    lines.push("");
  }

  for (const signal of gpio) {
    const role = sanitizeToken(signal.kind);
    const designator = sanitizeToken(
      signal.designator ?? signal.componentId,
    );
    const prefix = `BOARD_${role}_${designator}`;

    if (signal.kind === "led") {
      lines.push(
        `    HAL_GPIO_WritePin(${prefix}_PORT, ${prefix}_PIN, ` +
          `${prefix}_ACTIVE_LOW ? GPIO_PIN_SET : GPIO_PIN_RESET);`,
      );
      lines.push("    gpio_init.Mode = GPIO_MODE_OUTPUT_PP;");
      lines.push("    gpio_init.Pull = GPIO_NOPULL;");
      lines.push("    gpio_init.Speed = GPIO_SPEED_FREQ_LOW;");
      lines.push(`    gpio_init.Pin = ${prefix}_PIN;`);
      lines.push(`    HAL_GPIO_Init(${prefix}_PORT, &gpio_init);`);
      lines.push("");
    } else if (signal.kind === "button") {
      lines.push("    gpio_init.Mode = GPIO_MODE_INPUT;");
      lines.push(
        `    gpio_init.Pull = ${prefix}_ACTIVE_LOW ? GPIO_PULLUP : GPIO_PULLDOWN;`,
      );
      lines.push(`    gpio_init.Pin = ${prefix}_PIN;`);
      lines.push(`    HAL_GPIO_Init(${prefix}_PORT, &gpio_init);`);
      lines.push("");
    }
  }

  lines.push("}");
  lines.push("");

  return {
    content: lines.join("\n"),
    report: {
      schemaVersion: "0.1",
      generator: "stm32-hal-board-init",
      profileDevice: profile.device,
      mcu: {
        designator: mcu.designator ?? null,
        device: mcu.device ?? null,
      },
      initialized: {
        i2cControllers: buses.map((bus) => bus.controller),
        gpioSignals: gpio.map((signal) => signal.id),
      },
    },
  };
}

function normalizeTimingRegister(value, controller) {
  const text = String(value ?? "").trim();
  const valueNumber = /^0x[0-9a-f]+$/i.test(text)
    ? Number.parseInt(text.slice(2), 16)
    : /^\d+$/.test(text)
      ? Number.parseInt(text, 10)
      : Number.NaN;
  if (
    !Number.isInteger(valueNumber) ||
    valueNumber < 0 ||
    valueNumber > 0xffffffff
  ) {
    throw new BoardGenerationError(
      "INVALID_I2C_TIMING",
      `I2C timing for ${controller} must be a 32-bit integer`,
      { controller, value: text },
    );
  }
  return `0x${valueNumber.toString(16).toUpperCase().padStart(8, "0")}UL`;
}

export function generateStm32HalI2cInit(
  contract,
  profile,
  { timings = {} } = {},
) {
  const { buses } = validateDeviceProfile(contract, profile);
  const lines = [];

  lines.push("/*");
  lines.push(" * Generated by PIN2CODE.");
  lines.push(" * I2C peripheral setup derived from explicit target configuration.");
  lines.push(" */");
  lines.push('#include "pin2code_board.h"');
  lines.push("");

  for (const bus of buses) {
    const controller = profile.controllers[bus.controller];
    const timing = timings[bus.controller];
    if (timing) {
      lines.push(
        `#define ${controller.timingMacro} ${normalizeTimingRegister(timing, bus.controller)}`,
      );
    } else {
      lines.push(`#ifndef ${controller.timingMacro}`);
      lines.push(
        `#error "${controller.timingMacro} must be defined from the verified system clock configuration"`,
      );
      lines.push("#endif");
    }
    lines.push(
      `static I2C_HandleTypeDef pin2code_hi2c_${bus.controller.toLowerCase()};`,
    );
    lines.push("");
    lines.push(
      `I2C_HandleTypeDef *PIN2CODE_${bus.controller}_GetHandle(void) {`,
    );
    lines.push(
      `    return &pin2code_hi2c_${bus.controller.toLowerCase()};`,
    );
    lines.push("}");
    lines.push("");
    lines.push(
      `HAL_StatusTypeDef PIN2CODE_${bus.controller}_Init(void) {`,
    );
    lines.push(
      `    pin2code_hi2c_${bus.controller.toLowerCase()}.Instance = ${bus.controller};`,
    );
    lines.push(
      `    pin2code_hi2c_${bus.controller.toLowerCase()}.Init.Timing = ${controller.timingMacro};`,
    );
    lines.push(
      `    pin2code_hi2c_${bus.controller.toLowerCase()}.Init.OwnAddress1 = 0;`,
    );
    lines.push(
      `    pin2code_hi2c_${bus.controller.toLowerCase()}.Init.AddressingMode = I2C_ADDRESSINGMODE_7BIT;`,
    );
    lines.push(
      `    pin2code_hi2c_${bus.controller.toLowerCase()}.Init.DualAddressMode = I2C_DUALADDRESS_DISABLE;`,
    );
    lines.push(
      `    pin2code_hi2c_${bus.controller.toLowerCase()}.Init.OwnAddress2 = 0;`,
    );
    lines.push(
      `    pin2code_hi2c_${bus.controller.toLowerCase()}.Init.OwnAddress2Masks = I2C_OA2_NOMASK;`,
    );
    lines.push(
      `    pin2code_hi2c_${bus.controller.toLowerCase()}.Init.GeneralCallMode = I2C_GENERALCALL_DISABLE;`,
    );
    lines.push(
      `    pin2code_hi2c_${bus.controller.toLowerCase()}.Init.NoStretchMode = I2C_NOSTRETCH_DISABLE;`,
    );
    lines.push(
      `    return HAL_I2C_Init(&pin2code_hi2c_${bus.controller.toLowerCase()});`,
    );
    lines.push("}");
    lines.push("");
  }

  return {
    content: lines.join("\n"),
    report: {
      schemaVersion: "0.1",
      generator: "stm32-hal-i2c-init",
      controllers: buses.map((bus) => ({
        controller: bus.controller,
        timing:
          timings[bus.controller] ??
          `external:${profile.controllers[bus.controller].timingMacro}`,
      })),
    },
  };
}
