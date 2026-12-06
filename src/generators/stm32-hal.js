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

export function generateStm32HalBoardHeader(contract) {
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
