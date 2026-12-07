import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";

const SOURCE_EXTENSIONS = new Set([
  ".c",
  ".cc",
  ".cpp",
  ".h",
  ".hh",
  ".hpp",
  ".py",
  ".rs",
  ".js",
  ".ts",
]);

function token(value) {
  return String(value ?? "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function indexBy(items, keyFunction) {
  const result = new Map();
  for (const [index, item] of (items ?? []).entries()) {
    const key = keyFunction(item, index);
    if (key !== null && key !== undefined) result.set(key, item);
  }
  return result;
}

function pinNames(pins) {
  return (pins ?? []).map((pin) => pin.pinName).join(", ") || "none";
}

function parsePin(pinName) {
  const match = /^P([A-K])(\d{1,2})$/i.exec(pinName ?? "");
  if (!match) return null;
  return {
    port: `GPIO${match[1].toUpperCase()}`,
    pin: `GPIO_PIN_${Number(match[2])}`,
  };
}

function makeChange({
  id,
  category,
  severity,
  path,
  message,
  before,
  after,
  tokens = [],
  oldPairs = [],
  actions = [],
}) {
  return {
    id,
    category,
    severity,
    path,
    message,
    before,
    after,
    requiresRegeneration: true,
    actions,
    search: {
      tokens: [...new Set(tokens.filter(Boolean))],
      oldPairs,
    },
    affected: [],
  };
}

function diffComponents(oldContract, newContract) {
  const changes = [];
  const oldComponents = indexBy(
    oldContract.components,
    (component) => component.designator ?? component.id,
  );
  const newComponents = indexBy(
    newContract.components,
    (component) => component.designator ?? component.id,
  );
  const keys = new Set([...oldComponents.keys(), ...newComponents.keys()]);

  for (const key of [...keys].sort()) {
    const before = oldComponents.get(key);
    const after = newComponents.get(key);
    if (!before) {
      changes.push(
        makeChange({
          id: `component.added:${key}`,
          category: "component",
          severity: "additive",
          path: `components.${key}`,
          message: `Component ${key} was added`,
          before: null,
          after: {
            device: after.device,
            role: after.role,
          },
          actions: ["Review whether the new component requires firmware support"],
        }),
      );
      continue;
    }
    if (!after) {
      changes.push(
        makeChange({
          id: `component.removed:${key}`,
          category: "component",
          severity: "breaking",
          path: `components.${key}`,
          message: `Component ${key} was removed`,
          before: {
            device: before.device,
            role: before.role,
          },
          after: null,
          tokens: [
            before.role && token(before.role)
              ? `BOARD_${token(before.role)}_${token(key)}_`
              : null,
          ],
          actions: [
            `Regenerate board sources and remove support for ${key}`,
          ],
        }),
      );
      continue;
    }

    for (const field of ["device", "role", "value", "footprint"]) {
      if ((before[field] ?? null) === (after[field] ?? null)) continue;
      const severity =
        field === "device" || field === "role" ? "breaking" : "warning";
      changes.push(
        makeChange({
          id: `component.${field}.changed:${key}`,
          category: "component",
          severity,
          path: `components.${key}.${field}`,
          message: `${key} ${field} changed: ${before[field] ?? "none"} -> ${after[field] ?? "none"}`,
          before: before[field] ?? null,
          after: after[field] ?? null,
          tokens:
            before.role || after.role
              ? [
                  before.role
                    ? `BOARD_${token(before.role)}_${token(key)}_`
                    : null,
                  after.role
                    ? `BOARD_${token(after.role)}_${token(key)}_`
                    : null,
                  before.role === "mcu" || after.role === "mcu"
                    ? "BOARD_MCU_"
                    : null,
                ]
              : [],
          actions: [
            "Regenerate board sources",
            "Review manual code that duplicates component metadata",
          ],
        }),
      );
    }
  }
  return changes;
}

function diffGpio(oldContract, newContract) {
  const changes = [];
  const oldSignals = indexBy(
    oldContract.semantics?.gpio,
    (signal) => signal.designator ?? signal.componentId,
  );
  const newSignals = indexBy(
    newContract.semantics?.gpio,
    (signal) => signal.designator ?? signal.componentId,
  );
  const keys = new Set([...oldSignals.keys(), ...newSignals.keys()]);

  for (const key of [...keys].sort()) {
    const before = oldSignals.get(key);
    const after = newSignals.get(key);
    if (!before || !after) {
      const signal = before ?? after;
      changes.push(
        makeChange({
          id: `gpio.${before ? "removed" : "added"}:${key}`,
          category: "gpio",
          severity: before ? "breaking" : "additive",
          path: `semantics.gpio.${key}`,
          message: `${key} GPIO signal was ${before ? "removed" : "added"}`,
          before: before ?? null,
          after: after ?? null,
          tokens: signal
            ? [`BOARD_${token(signal.kind)}_${token(key)}_`]
            : [],
          actions: ["Regenerate GPIO definitions and initialization"],
        }),
      );
      continue;
    }

    const fields = [
      ["kind", before.kind, after.kind, "breaking"],
      ["net", before.net, after.net, "breaking"],
      [
        "mcuPin",
        before.mcuPins?.[0]?.pinName ?? null,
        after.mcuPins?.[0]?.pinName ?? null,
        "breaking",
      ],
      ["activeLevel", before.activeLevel, after.activeLevel, "breaking"],
    ];
    const oldPin = parsePin(before.mcuPins?.[0]?.pinName);

    for (const [field, oldValue, newValue, severity] of fields) {
      if ((oldValue ?? null) === (newValue ?? null)) continue;
      changes.push(
        makeChange({
          id: `gpio.${field}.changed:${key}`,
          category: "gpio",
          severity,
          path: `semantics.gpio.${key}.${field}`,
          message: `${key} ${before.kind} ${field} changed: ${oldValue ?? "none"} -> ${newValue ?? "none"}`,
          before: oldValue ?? null,
          after: newValue ?? null,
          tokens: [
            `BOARD_${token(before.kind)}_${token(key)}_`,
            after.kind !== before.kind
              ? `BOARD_${token(after.kind)}_${token(key)}_`
              : null,
            before.kind === "led" ? "BOARD_LED_" : null,
            before.kind === "button" ? "BOARD_BUTTON_" : null,
          ],
          oldPairs: oldPin ? [[oldPin.port, oldPin.pin]] : [],
          actions: [
            "Regenerate board header and GPIO initialization",
            "Update or remove manual GPIO initialization using the old pin",
          ],
        }),
      );
    }
  }
  return changes;
}

function diffI2c(oldContract, newContract) {
  const changes = [];
  const oldBuses = indexBy(
    oldContract.semantics?.buses?.filter((bus) => bus.kind === "i2c"),
    (bus, index) => bus.controller ?? `index:${index}`,
  );
  const newBuses = indexBy(
    newContract.semantics?.buses?.filter((bus) => bus.kind === "i2c"),
    (bus, index) => bus.controller ?? `index:${index}`,
  );
  const keys = new Set([...oldBuses.keys(), ...newBuses.keys()]);
  const oldBusList = oldContract.semantics?.buses?.filter(
    (bus) => bus.kind === "i2c",
  ) ?? [];

  for (const key of [...keys].sort()) {
    const before = oldBuses.get(key);
    const after = newBuses.get(key);
    if (!before || !after) {
      const bus = before ?? after;
      changes.push(
        makeChange({
          id: `i2c.${before ? "removed" : "added"}:${key}`,
          category: "i2c",
          severity: before ? "breaking" : "additive",
          path: `semantics.buses.${key}`,
          message: `I2C controller ${key} was ${before ? "removed" : "added"}`,
          before: before ?? null,
          after: after ?? null,
          tokens: [`BOARD_${token(key)}_`],
          actions: ["Regenerate I2C initialization and driver bindings"],
        }),
      );
      continue;
    }

    const oldIndex = oldBusList.indexOf(before) + 1;
    const baseTokens = [
      `BOARD_I2C_${oldIndex}_`,
      `BOARD_I2C${oldIndex}_`,
    ];
    const fieldPairs = [
      ["SCL net", before.scl?.net, after.scl?.net, "breaking"],
      ["SDA net", before.sda?.net, after.sda?.net, "breaking"],
      [
        "SCL MCU pin",
        before.scl?.mcuPins?.[0]?.pinName ?? null,
        after.scl?.mcuPins?.[0]?.pinName ?? null,
        "breaking",
      ],
      [
        "SDA MCU pin",
        before.sda?.mcuPins?.[0]?.pinName ?? null,
        after.sda?.mcuPins?.[0]?.pinName ?? null,
        "breaking",
      ],
    ];
    const oldScl = parsePin(before.scl?.mcuPins?.[0]?.pinName);
    const oldSda = parsePin(before.sda?.mcuPins?.[0]?.pinName);

    for (const [label, oldValue, newValue, severity] of fieldPairs) {
      if ((oldValue ?? null) === (newValue ?? null)) continue;
      changes.push(
        makeChange({
          id: `i2c.${token(label)}.changed:${key}`,
          category: "i2c",
          severity,
          path: `semantics.buses.${key}.${label}`,
          message: `${key} ${label} changed: ${oldValue ?? "none"} -> ${newValue ?? "none"}`,
          before: oldValue ?? null,
          after: newValue ?? null,
          tokens: baseTokens,
          oldPairs: [
            oldScl ? [oldScl.port, oldScl.pin] : null,
            oldSda ? [oldSda.port, oldSda.pin] : null,
          ].filter(Boolean),
          actions: [
            "Regenerate I2C pin initialization",
            "Rebuild all drivers bound to this controller",
          ],
        }),
      );
    }

    const oldEndpoints = indexBy(
      before.endpoints,
      (endpoint) => endpoint.designator ?? endpoint.componentId,
    );
    const newEndpoints = indexBy(
      after.endpoints,
      (endpoint) => endpoint.designator ?? endpoint.componentId,
    );
    for (const endpointKey of new Set([
      ...oldEndpoints.keys(),
      ...newEndpoints.keys(),
    ])) {
      const oldEndpoint = oldEndpoints.get(endpointKey);
      const newEndpoint = newEndpoints.get(endpointKey);
      if (
        (oldEndpoint?.address ?? null) === (newEndpoint?.address ?? null)
      ) {
        continue;
      }
      changes.push(
        makeChange({
          id: `i2c.address.changed:${key}:${endpointKey}`,
          category: "i2c",
          severity: "breaking",
          path: `semantics.buses.${key}.endpoints.${endpointKey}.address`,
          message: `${endpointKey} I2C address changed: ${oldEndpoint?.address ?? "none"} -> ${newEndpoint?.address ?? "none"}`,
          before: oldEndpoint?.address ?? null,
          after: newEndpoint?.address ?? null,
          tokens: [
            `BOARD_I2C_${oldIndex}_${token(endpointKey)}_I2C_7BIT_ADDRESS`,
          ],
          actions: [
            "Regenerate I2C address macros",
            "Review driver initialization that caches the old address",
          ],
        }),
      );
    }
  }
  return changes;
}

function diffPower(oldContract, newContract) {
  const changes = [];
  const oldRails = indexBy(
    oldContract.semantics?.powerRails,
    (rail) => rail.name,
  );
  const newRails = indexBy(
    newContract.semantics?.powerRails,
    (rail) => rail.name,
  );
  for (const key of new Set([...oldRails.keys(), ...newRails.keys()])) {
    const before = oldRails.get(key);
    const after = newRails.get(key);
    const beforeValue = before
      ? `${before.category}:${before.nominalVoltage ?? "unknown"}`
      : null;
    const afterValue = after
      ? `${after.category}:${after.nominalVoltage ?? "unknown"}`
      : null;
    if (beforeValue === afterValue) continue;
    changes.push(
      makeChange({
        id: `power.changed:${key}`,
        category: "power",
        severity: "breaking",
        path: `semantics.powerRails.${key}`,
        message: `Power rail ${key} changed: ${beforeValue ?? "removed"} -> ${afterValue ?? "removed"}`,
        before: beforeValue,
        after: afterValue,
        actions: ["Review electrical assumptions and regenerate the board contract"],
      }),
    );
  }
  return changes;
}

function changeSummary(changes) {
  return {
    total: changes.length,
    breaking: changes.filter((change) => change.severity === "breaking")
      .length,
    warning: changes.filter((change) => change.severity === "warning")
      .length,
    additive: changes.filter((change) => change.severity === "additive")
      .length,
  };
}

async function collectSourceFiles(root) {
  const files = [];
  async function walk(directory) {
    for (const entry of await readdir(directory, {
      withFileTypes: true,
    })) {
      if (entry.name === ".git" || entry.name === "node_modules") continue;
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        await walk(path);
      } else if (
        entry.isFile() &&
        SOURCE_EXTENSIONS.has(
          entry.name.slice(entry.name.lastIndexOf(".")).toLowerCase(),
        )
      ) {
        files.push(path);
      }
    }
  }
  await walk(root);
  return files;
}

function lineMatches(line, change) {
  const upper = line.toUpperCase();
  for (const searchToken of change.search.tokens) {
    if (upper.includes(searchToken.toUpperCase())) return true;
  }
  for (const pair of change.search.oldPairs) {
    if (pair.every((part) => upper.includes(part.toUpperCase()))) return true;
  }
  return false;
}

export async function scanEcoImpact(changes, root) {
  const files = await collectSourceFiles(root);
  const fileMap = new Map();
  for (const file of files) {
    const lines = (await readFile(file, "utf8")).split(/\r?\n/);
    const relativePath = relative(root, file).replaceAll("\\", "/");
    for (const change of changes) {
      for (let index = 0; index < lines.length; index += 1) {
        if (!lineMatches(lines[index], change)) continue;
        const affected = {
          file: relativePath,
          line: index + 1,
          code: lines[index].trim().slice(0, 200),
        };
        if (
          !change.affected.some(
            (item) =>
              item.file === affected.file && item.line === affected.line,
          )
        ) {
          change.affected.push(affected);
        }
        const fileEntry = fileMap.get(relativePath) ?? {
          file: relativePath,
          changes: new Set(),
          lines: new Set(),
        };
        fileEntry.changes.add(change.id);
        fileEntry.lines.add(index + 1);
        fileMap.set(relativePath, fileEntry);
      }
    }
  }

  return [...fileMap.values()]
    .map((entry) => ({
      file: entry.file,
      changes: [...entry.changes].sort(),
      lines: [...entry.lines].sort((left, right) => left - right),
    }))
    .sort((left, right) => left.file.localeCompare(right.file));
}

export async function analyzeEco(
  oldContract,
  newContract,
  { generatedRoot = null } = {},
) {
  const changes = [
    ...diffComponents(oldContract, newContract),
    ...diffI2c(oldContract, newContract),
    ...diffGpio(oldContract, newContract),
    ...diffPower(oldContract, newContract),
  ].sort((left, right) => left.id.localeCompare(right.id));
  const impactedFiles = generatedRoot
    ? await scanEcoImpact(changes, generatedRoot)
    : [];

  return {
    schemaVersion: "0.1",
    kind: "eco-impact",
    generatedRoot,
    summary: {
      ...changeSummary(changes),
      impactedFileCount: impactedFiles.length,
      impactedLineCount: impactedFiles.reduce(
        (total, file) => total + file.lines.length,
        0,
      ),
    },
    changes,
    impactedFiles,
  };
}

export function formatEcoSummary(report) {
  const lines = [];
  lines.push("PIN2CODE ECO Impact");
  lines.push("===================");
  lines.push(
    `Changes: ${report.summary.total}; breaking: ${report.summary.breaking}; ` +
      `warnings: ${report.summary.warning}; additive: ${report.summary.additive}`,
  );
  lines.push(
    `Affected files: ${report.summary.impactedFileCount}; ` +
      `lines: ${report.summary.impactedLineCount}`,
  );
  lines.push("");

  report.changes.forEach((change, index) => {
    lines.push(
      `${index + 1}. [${change.severity.toUpperCase()}] ${change.message}`,
    );
    lines.push(`   ${change.path}`);
    for (const action of change.actions) {
      lines.push(`   Action: ${action}`);
    }
    for (const affected of change.affected) {
      lines.push(
        `   ${affected.file}:${affected.line}  ${affected.code}`,
      );
    }
    lines.push("");
  });

  if (!report.changes.length) {
    lines.push("No board-contract changes detected.");
  }
  if (report.generatedRoot && !report.summary.impactedFileCount) {
    lines.push(
      "No source references were found in the scanned generated root.",
    );
  }
  return `${lines.join("\n")}\n`;
}
