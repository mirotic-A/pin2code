function pinLabel(pin) {
  if (!pin) return "unknown";
  const designator = pin.designator ?? pin.componentId ?? "?";
  return `${designator}.${pin.pinName ?? pin.pinNumber ?? "?"}`;
}

function endpointLabel(endpoint) {
  const address = endpoint.address ? ` @ ${endpoint.address}` : "";
  return `${endpoint.designator ?? endpoint.componentId} ${endpoint.device ?? "unknown"}${address}`;
}

export function formatBoardSummary(contract) {
  const lines = [];
  const components = contract.components ?? [];
  const buses = contract.semantics?.buses ?? [];
  const gpio = contract.semantics?.gpio ?? [];
  const powerRails = contract.semantics?.powerRails ?? [];
  const diagnostics = contract.diagnostics ?? [];

  lines.push("PIN2CODE Board Contract Summary");
  lines.push("===============================");
  if (contract.source?.schematicName || contract.source?.pageName) {
    lines.push(
      `Source: ${contract.source.schematicName ?? "?"} / ${contract.source.pageName ?? "?"}`,
    );
  }
  if (contract.source?.projectId) {
    lines.push(`Project ID: ${contract.source.projectId}`);
  }

  const mcus = components.filter((component) => component.role === "mcu");
  lines.push("");
  lines.push(`MCU: ${mcus.length}`);
  for (const mcu of mcus) {
    lines.push(
      `  ${mcu.designator ?? mcu.id}: ${mcu.device ?? "unknown MCU"}`,
    );
  }

  lines.push("");
  lines.push(`Buses: ${buses.length}`);
  for (const bus of buses) {
    if (bus.kind === "i2c") {
      lines.push(
        `  I2C ${bus.scl.net} / ${bus.sda.net}`,
      );
      lines.push(
        `    SCL -> ${bus.scl.mcuPins.map(pinLabel).join(", ") || "no MCU pin"}`,
      );
      lines.push(
        `    SDA -> ${bus.sda.mcuPins.map(pinLabel).join(", ") || "no MCU pin"}`,
      );
      for (const endpoint of bus.endpoints) {
        lines.push(`    - ${endpointLabel(endpoint)}`);
      }
    } else {
      lines.push(`  ${bus.kind ?? "unknown"} ${bus.id ?? ""}`.trimEnd());
    }
  }

  lines.push("");
  lines.push(`GPIO signals: ${gpio.length}`);
  for (const signal of gpio) {
    const mcuPins = signal.mcuPins.map(pinLabel).join(", ") || "no MCU pin";
    lines.push(
      `  ${signal.designator ?? signal.componentId} ${signal.kind} -> ${mcuPins}; ` +
        `net=${signal.net}; active=${signal.activeLevel ?? "unknown"}`,
    );
  }

  lines.push("");
  lines.push(`Power rails: ${powerRails.length}`);
  for (const rail of powerRails) {
    const voltage =
      rail.nominalVoltage === null
        ? ""
        : ` ${rail.nominalVoltage}V`;
    lines.push(
      `  ${rail.name}: ${rail.category}${voltage}; ${rail.pins.length} pins`,
    );
  }

  lines.push("");
  lines.push(
    `Components: ${contract.stats.componentCount}; ` +
      `Pins: ${contract.stats.pinCount}; ` +
      `Nets: ${contract.stats.netCount}`,
  );

  lines.push("");
  if (diagnostics.length === 0) {
    lines.push("Diagnostics: none");
  } else {
    lines.push(`Diagnostics: ${diagnostics.length}`);
    for (const diagnostic of diagnostics) {
      lines.push(
        `  [${diagnostic.severity}] ${diagnostic.code}: ${diagnostic.message}`,
      );
    }
  }

  return `${lines.join("\n")}\n`;
}
