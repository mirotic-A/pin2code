import { inferBoardSemantics } from "./board-semantics.js";

export class BoardContractError extends Error {
  constructor(code, message, details = undefined) {
    super(message);
    this.name = "BoardContractError";
    this.code = code;
    this.details = details;
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function requirePlainObject(value, field) {
  if (!isPlainObject(value)) {
    throw new BoardContractError(
      "SCHEMA_ERROR",
      `Expected "${field}" to be an object`,
      { field, actualType: Array.isArray(value) ? "array" : typeof value },
    );
  }
  return value;
}

function normalizeString(value) {
  return typeof value === "string" ? value.trim() : "";
}

function compareText(left, right) {
  return left.localeCompare(right, "en", {
    numeric: true,
    sensitivity: "base",
  });
}

function comparePins(left, right) {
  return (
    compareText(left.designator, right.designator) ||
    compareText(left.pinNumber, right.pinNumber)
  );
}

export function buildBoardContract(netlistText, context = {}) {
  if (typeof netlistText !== "string" || !netlistText.trim()) {
    throw new BoardContractError(
      "EMPTY_NETLIST",
      "Netlist text is empty",
    );
  }

  let netlist;
  try {
    netlist = JSON.parse(netlistText);
  } catch (error) {
    throw new BoardContractError(
      "INVALID_JSON",
      "Netlist is not valid JSON",
      { cause: error instanceof Error ? error.message : String(error) },
    );
  }

  requirePlainObject(netlist, "root");
  const rawComponents = requirePlainObject(netlist.components, "components");
  const diagnostics = [];
  const components = [];
  const allPins = [];

  for (const [componentKey, rawComponent] of Object.entries(rawComponents)) {
    const component = requirePlainObject(
      rawComponent,
      `components.${componentKey}`,
    );
    const properties = isPlainObject(component.props)
      ? component.props
      : {};
    const designator = normalizeString(properties.Designator);
    const uniqueId =
      normalizeString(properties["Unique ID"]) || componentKey;

    if (!designator) {
      diagnostics.push({
        severity: "warning",
        code: "MISSING_DESIGNATOR",
        message: `Component "${componentKey}" has no designator`,
        componentId: uniqueId,
      });
    }

    const pinInfoMap = isPlainObject(component.pinInfoMap)
      ? component.pinInfoMap
      : {};
    const pins = [];

    for (const [pinKey, rawPin] of Object.entries(pinInfoMap)) {
      const pin = isPlainObject(rawPin) ? rawPin : {};
      const pinNumber =
        normalizeString(pin.number) || normalizeString(pinKey);
      const pinName = normalizeString(pin.name) || pinNumber;
      const net = normalizeString(pin.net);

      if (!pinNumber) {
        diagnostics.push({
          severity: "error",
          code: "MISSING_PIN_NUMBER",
          message: `Component "${designator || componentKey}" has a pin without a number`,
          componentId: uniqueId,
        });
      }

      pins.push({
        pinNumber,
        pinName,
        net: net || null,
        pinClass: normalizeString(pin.pinClass) || null,
      });
    }

    pins.sort((left, right) =>
      compareText(left.pinNumber, right.pinNumber),
    );

    const normalizedComponent = {
      id: uniqueId,
      designator: designator || null,
      device: normalizeString(properties.DeviceName) || null,
      value: normalizeString(properties.Value) || null,
      footprint: normalizeString(properties.FootprintName) || null,
      symbol: normalizeString(properties.Symbol) || null,
      addIntoBom:
        normalizeString(properties["Add into BOM"]).toLowerCase() === "yes",
      convertToPcb:
        normalizeString(properties["Convert to PCB"]).toLowerCase() === "yes",
      properties: Object.fromEntries(
        Object.entries(properties)
          .filter(([, value]) => typeof value === "string")
          .sort(([left], [right]) => compareText(left, right)),
      ),
      pins,
    };

    components.push(normalizedComponent);
    for (const pin of pins) {
      allPins.push({
        componentId: uniqueId,
        designator: normalizedComponent.designator,
        device: normalizedComponent.device,
        ...pin,
      });
    }
  }

  components.sort((left, right) =>
    compareText(left.designator ?? left.id, right.designator ?? right.id),
  );

  const designatorCounts = new Map();
  for (const component of components) {
    if (!component.designator) continue;
    designatorCounts.set(
      component.designator,
      (designatorCounts.get(component.designator) ?? 0) + 1,
    );
  }

  for (const [designator, count] of designatorCounts) {
    if (count > 1) {
      diagnostics.push({
        severity: "error",
        code: "DUPLICATE_DESIGNATOR",
        message: `Designator "${designator}" is used ${count} times`,
        designator,
      });
    }
  }

  const netsByName = new Map();
  for (const pin of allPins) {
    if (!pin.net) continue;
    const net = netsByName.get(pin.net) ?? {
      name: pin.net,
      pins: [],
    };
    net.pins.push({
      componentId: pin.componentId,
      designator: pin.designator,
      device: pin.device,
      pinNumber: pin.pinNumber,
      pinName: pin.pinName,
    });
    netsByName.set(pin.net, net);
  }

  const nets = [...netsByName.values()]
    .map((net) => ({
      ...net,
      pins: net.pins.sort(comparePins),
    }))
    .sort((left, right) => compareText(left.name, right.name));

  for (const net of nets) {
    if (net.pins.length < 2) {
      diagnostics.push({
        severity: "warning",
        code: "SINGLE_PIN_NET",
        message: `Net "${net.name}" has only one connected pin`,
        net: net.name,
      });
    }
  }

  const inferred = inferBoardSemantics({
    components,
    nets,
    diagnostics,
  });

  return {
    schemaVersion: "0.1",
    source: {
      format: "jlc-eda-netlist",
      version: normalizeString(netlist.version) || null,
      projectId: normalizeString(netlist.projectId) || null,
      projectPath: normalizeString(context.projectPath) || null,
      schematicName: normalizeString(context.schematicName) || null,
      pageName: normalizeString(context.pageName) || null,
    },
    components: inferred.components,
    nets,
    semantics: inferred.semantics,
    diagnostics,
    stats: {
      componentCount: components.length,
      pinCount: allPins.length,
      connectedPinCount: allPins.filter((pin) => pin.net).length,
      netCount: nets.length,
      busCount: inferred.semantics.buses.length,
      gpioSignalCount: inferred.semantics.gpio.length,
      powerRailCount: inferred.semantics.powerRails.length,
      errorCount: diagnostics.filter((item) => item.severity === "error")
        .length,
      warningCount: diagnostics.filter(
        (item) => item.severity === "warning",
      ).length,
    },
  };
}
