#!/usr/bin/env node

import { readFile, stat, writeFile, mkdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { buildBoardContract } from "./board-contract.js";
import { assertBoardCanGenerate } from "./board-validation.js";
import { formatBoardSummary } from "./board-summary.js";
import { captureNetlistFromProject } from "./eda-client.js";
import { analyzeEco, formatEcoSummary } from "./eco.js";
import {
  generateBme280Driver,
} from "./generators/bme280.js";
import {
  generateApplication,
} from "./generators/application.js";
import {
  generateSsd1306Driver,
} from "./generators/ssd1306.js";
import {
  generateStm32HalBoardHeader,
  generateStm32HalBoardInit,
  generateStm32HalI2cInit,
} from "./generators/stm32-hal.js";

const USAGE = `PIN2CODE 0.1.0

Usage:
  pin2code inspect <project-dir | netlist-file> [options]
  pin2code generate <project-dir | netlist-file | contract-json> [options]
  pin2code eco <old-project-or-contract> <new-project-or-contract> [options]
  pin2code agent <project-or-netlist> --task <text> --provider <name> --model <id> --output-dir <dir>
  pin2code --help
  pin2code --version

Commands:
  inspect   Read a JLCEDA netlist and print a Board Contract as JSON.
  generate  Generate firmware source files from board facts.
  eco       Compare two board contracts and report code impact.
  agent     Run a model-driven tool loop. See: pin2code agent --help

Options for inspect:
  --schematic <name>   Select a schematic when inspecting an .eprj3 project.
  --page <name>        Select a schematic page.

Options for eco:
  --generated-root <dir> Scan generated or handwritten source files for impact.
  --output <file>        Write the ECO report as JSON.
  --summary              Print a human-readable impact summary.
  --output <file>      Write the Board Contract to a file.
  --compact            Print compact JSON instead of formatted JSON.
  --summary            Print a human-readable board summary.

Options for generate:
  --target <name>      Generator target: stm32-hal (default) or f103-oled.
  --app <text>         F103 only, e.g. "LED每隔1秒翻转一次，OLED显示运行时间".
  --output-dir <dir>   Required output directory for generated files.
  --profile <file>     Override the default device capability profile.
  --i2c-timing <id=val> Provide I2C timing, e.g. I2C1=0x10000000.
  --schematic <name>   Select a schematic when reading an .eprj3 project.
  --page <name>        Select a schematic page.

Examples:
  pin2code inspect fixtures/board-contract/minimal-netlist.json
  pin2code inspect "C:/boards/example.eprj3" --page P1 --output board.json
  pin2code generate board-contract.json --target stm32-hal --output-dir generated
  pin2code eco old.json new.json --generated-root generated --summary
`;

function failUsage(message) {
  const error = new Error(message);
  error.exitCode = 2;
  throw error;
}

function parseInspectArgs(args) {
  const options = {
    input: null,
    schematicName: null,
    pageName: null,
    output: null,
    compact: false,
    summary: false,
  };

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === "--help" || argument === "-h") {
      options.help = true;
      continue;
    }
    if (argument === "--compact") {
      options.compact = true;
      continue;
    }
    if (argument === "--summary") {
      options.summary = true;
      continue;
    }
    if (
      argument === "--schematic" ||
      argument === "--page" ||
      argument === "--output"
    ) {
      const value = args[index + 1];
      if (!value || value.startsWith("--")) {
        failUsage(`${argument} requires a value`);
      }
      index += 1;
      if (argument === "--schematic") options.schematicName = value;
      if (argument === "--page") options.pageName = value;
      if (argument === "--output") options.output = value;
      continue;
    }
    if (argument.startsWith("-")) {
      failUsage(`Unknown option: ${argument}`);
    }
    if (options.input) {
      failUsage(`Unexpected argument: ${argument}`);
    }
    options.input = argument;
  }

  return options;
}

async function pathInfo(inputPath) {
  try {
    return await stat(inputPath);
  } catch (error) {
    failUsage(
      `Input path does not exist or cannot be read: ${inputPath}`,
    );
  }
}

async function loadInspection(input, options) {
  const absoluteInput = resolve(input);
  const info = await pathInfo(absoluteInput);

  if (info.isDirectory() || absoluteInput.toLowerCase().endsWith(".eprj3")) {
    const captured = await captureNetlistFromProject(absoluteInput, {
      schematicName: options.schematicName,
      pageName: options.pageName,
    });
    return {
      contract: buildBoardContract(captured.netlist.content, {
        projectPath: absoluteInput,
        schematicName:
          captured.page?.schematicName ?? options.schematicName,
        pageName: captured.page?.name ?? options.pageName,
      }),
      captured,
    };
  }

  return {
    contract: buildBoardContract(await readFile(absoluteInput, "utf8"), {
      projectPath: absoluteInput,
      schematicName: options.schematicName,
      pageName: options.pageName,
    }),
    captured: null,
  };
}

export async function loadBoardContract(input, options = {}) {
  const absoluteInput = resolve(input);
  const info = await pathInfo(absoluteInput);

  if (info.isDirectory() || absoluteInput.toLowerCase().endsWith(".eprj3")) {
    return (await loadInspection(absoluteInput, options)).contract;
  }

  const content = await readFile(absoluteInput, "utf8");
  try {
    const parsed = JSON.parse(content);
    if (
      parsed?.schemaVersion === "0.1" &&
      Array.isArray(parsed.components) &&
      Array.isArray(parsed.nets)
    ) {
      return parsed;
    }
  } catch {
    // Raw netlist parsing below provides the useful error.
  }

  return buildBoardContract(content, {
    projectPath: absoluteInput,
    schematicName: options.schematicName,
    pageName: options.pageName,
  });
}

async function inspect(args) {
  const options = parseInspectArgs(args);
  if (options.help) {
    process.stdout.write(USAGE);
    return;
  }
  if (!options.input) {
    failUsage("inspect requires a project directory or netlist file");
  }

  const result = await loadInspection(options.input, options);
  if (options.summary) {
    const summary = formatBoardSummary(result.contract);
    if (options.output) {
      const outputPath = resolve(options.output);
      await mkdir(dirname(outputPath), { recursive: true });
      await writeFile(outputPath, summary, "utf8");
      process.stderr.write(`Board summary written to ${outputPath}\n`);
      return;
    }
    process.stdout.write(summary);
    return;
  }

  const json = JSON.stringify(
    result.contract,
    null,
    options.compact ? 0 : 2,
  );

  if (options.output) {
    const outputPath = resolve(options.output);
    await mkdir(dirname(outputPath), { recursive: true });
    await writeFile(outputPath, `${json}\n`, "utf8");
    process.stderr.write(
      `Board Contract written to ${outputPath}\n` +
        `${result.contract.stats.componentCount} components, ` +
        `${result.contract.stats.netCount} nets, ` +
        `${result.contract.stats.errorCount} errors\n`,
    );
    return;
  }

  process.stdout.write(`${json}\n`);
}

function parseGenerateArgs(args) {
  const options = {
    input: null,
    outputDir: null,
    target: "stm32-hal",
    profilePath: null,
    i2cTimings: {},
    schematicName: null,
    pageName: null,
  };

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === "--help" || argument === "-h") {
      options.help = true;
      continue;
    }
    if (
      argument === "--target" ||
      argument === "--app" ||
      argument === "--output-dir" ||
      argument === "--profile" ||
      argument === "--i2c-timing" ||
      argument === "--schematic" ||
      argument === "--page"
    ) {
      const value = args[index + 1];
      if (!value || value.startsWith("--")) {
        failUsage(`${argument} requires a value`);
      }
      index += 1;
      if (argument === "--target") options.target = value;
      if (argument === "--app") options.app = value;
      if (argument === "--output-dir") options.outputDir = value;
      if (argument === "--profile") options.profilePath = value;
      if (argument === "--i2c-timing") {
        const separator = value.indexOf("=");
        if (separator <= 0 || separator === value.length - 1) {
          failUsage(
            "--i2c-timing requires a value such as I2C1=0x10000000",
          );
        }
        options.i2cTimings[value.slice(0, separator)] = value.slice(
          separator + 1,
        );
      }
      if (argument === "--schematic") options.schematicName = value;
      if (argument === "--page") options.pageName = value;
      continue;
    }
    if (argument.startsWith("-")) {
      failUsage(`Unknown option: ${argument}`);
    }
    if (options.input) {
      failUsage(`Unexpected argument: ${argument}`);
    }
    options.input = argument;
  }

  return options;
}

async function loadDeviceProfile(contract, profilePath) {
  const mcu = (contract.components ?? []).find(
    (component) => component.role === "mcu",
  );
  if (!mcu?.device) {
    failUsage("generate could not identify an MCU");
  }

  const selectedPath = profilePath
    ? resolve(profilePath)
    : fileURLToPath(
        new URL(
          `../profiles/devices/${mcu.device.toLowerCase()}.json`,
          import.meta.url,
        ),
      );

  let content;
  try {
    content = await readFile(selectedPath, "utf8");
  } catch {
    failUsage(
      `No device capability profile found at ${selectedPath}`,
    );
  }

  try {
    return JSON.parse(content);
  } catch (error) {
    failUsage(
      `Device capability profile is not valid JSON: ${selectedPath}`,
    );
  }
}

async function generate(args) {
  const options = parseGenerateArgs(args);
  if (options.help) {
    process.stdout.write(USAGE);
    return;
  }
  if (!options.input) {
    failUsage("generate requires a board contract or source project");
  }
  if (!options.outputDir) {
    failUsage("generate requires --output-dir");
  }
  if (!["stm32-hal", "f103-oled"].includes(options.target)) {
    failUsage(`Unsupported generation target: ${options.target}`);
  }

  const contract = await loadBoardContract(options.input, options);
  assertBoardCanGenerate(contract);
  if (options.target === 'f103-oled') {
    if (options.profilePath || Object.keys(options.i2cTimings).length) {
      failUsage('f103-oled uses explicit deployment settings; HAL profile/timing overrides are unsupported');
    }
    const { generateF103Oled } = await import('./generators/f103-oled.js');
    const { files } = await generateF103Oled(contract, options.app);
    const outputDirectory = resolve(options.outputDir);
    // Reserve a new directory to avoid mixing source/build artifacts from older runs.
    await mkdir(dirname(outputDirectory), { recursive: true });
    await mkdir(outputDirectory);
    for (const [name, content] of Object.entries(files)) {
      await writeFile(join(outputDirectory, name), content, { encoding: 'utf8', flag: 'wx' });
    }
    process.stdout.write(`Generated F103 OLED project in ${outputDirectory}; not compiled or flashed\n`);
    return;
  }
  if (options.app !== undefined) failUsage('--app requires --target f103-oled');
  const profile = await loadDeviceProfile(contract, options.profilePath);
  const header = generateStm32HalBoardHeader(contract, { profile });
  const boardInit = generateStm32HalBoardInit(contract, profile);
  const i2cInit = generateStm32HalI2cInit(contract, profile, {
    timings: options.i2cTimings,
  });
  let bme280 = null;
  let ssd1306 = null;
  let application = null;
  try {
    bme280 = generateBme280Driver(contract);
  } catch (error) {
    if (error?.code !== "BME280_NOT_FOUND") throw error;
  }
  try {
    ssd1306 = generateSsd1306Driver(contract);
  } catch (error) {
    if (error?.code !== "SSD1306_NOT_FOUND") throw error;
  }
  try {
    application = generateApplication(contract);
  } catch (error) {
    if (
      error?.code !== "APP_PREREQUISITE_MISSING" &&
      error?.code !== "APP_PREREQUISITE_AMBIGUOUS" &&
      error?.code !== "APP_MULTIPLE_I2C_CONTROLLERS"
    ) {
      throw error;
    }
  }
  const outputDirectory = resolve(options.outputDir);
  await mkdir(outputDirectory, { recursive: true });
  await writeFile(
    join(outputDirectory, "pin2code_board.h"),
    header.content,
    "utf8",
  );
  await writeFile(
    join(outputDirectory, "pin2code_board.c"),
    boardInit.content,
    "utf8",
  );
  await writeFile(
    join(outputDirectory, "pin2code_i2c.c"),
    i2cInit.content,
    "utf8",
  );
  if (bme280) {
    await writeFile(
      join(outputDirectory, "pin2code_bme280.h"),
      bme280.header,
      "utf8",
    );
    await writeFile(
      join(outputDirectory, "pin2code_bme280.c"),
      bme280.source,
      "utf8",
    );
  }
  if (ssd1306) {
    await writeFile(
      join(outputDirectory, "pin2code_ssd1306.h"),
      ssd1306.header,
      "utf8",
    );
    await writeFile(
      join(outputDirectory, "pin2code_ssd1306.c"),
      ssd1306.source,
      "utf8",
    );
  }
  if (application) {
    await writeFile(
      join(outputDirectory, "pin2code_app.h"),
      application.header,
      "utf8",
    );
    await writeFile(
      join(outputDirectory, "pin2code_app.c"),
      application.source,
      "utf8",
    );
  }
  await writeFile(
    join(outputDirectory, "pin2code_generation.json"),
    `${JSON.stringify(
      {
        schemaVersion: "0.1",
        target: "stm32-hal",
        files: [
          "pin2code_board.h",
          "pin2code_board.c",
          "pin2code_i2c.c",
          ...(bme280 ? ["pin2code_bme280.h", "pin2code_bme280.c"] : []),
          ...(ssd1306 ? ["pin2code_ssd1306.h", "pin2code_ssd1306.c"] : []),
          ...(application ? ["pin2code_app.h", "pin2code_app.c"] : []),
        ],
        header: header.report,
        boardInit: boardInit.report,
        i2cInit: i2cInit.report,
        bme280: bme280?.report ?? null,
        ssd1306: ssd1306?.report ?? null,
        application: application?.report ?? null,
      },
      null,
      2,
    )}\n`,
    "utf8",
  );
  process.stdout.write(
    `Generated STM32 HAL board sources in ${outputDirectory}\n` +
      `${header.report.generated.i2cBusCount} I2C buses, ` +
      `${header.report.generated.gpioSignalCount} GPIO signals\n`,
  );
}

function parseEcoArgs(args) {
  const options = {
    inputs: [],
    generatedRoot: null,
    output: null,
    summary: false,
    compact: false,
  };

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === "--help" || argument === "-h") {
      options.help = true;
      continue;
    }
    if (argument === "--summary") {
      options.summary = true;
      continue;
    }
    if (argument === "--compact") {
      options.compact = true;
      continue;
    }
    if (
      argument === "--generated-root" ||
      argument === "--output"
    ) {
      const value = args[index + 1];
      if (!value || value.startsWith("--")) {
        failUsage(`${argument} requires a value`);
      }
      index += 1;
      if (argument === "--generated-root") options.generatedRoot = value;
      if (argument === "--output") options.output = value;
      continue;
    }
    if (argument.startsWith("-")) {
      failUsage(`Unknown option: ${argument}`);
    }
    options.inputs.push(argument);
  }

  if (!options.help && options.inputs.length !== 2) {
    failUsage("eco requires old and new board inputs");
  }
  return options;
}

async function eco(args) {
  const options = parseEcoArgs(args);
  if (options.help) {
    process.stdout.write(USAGE);
    return;
  }

  const [oldInput, newInput] = options.inputs;
  const oldContract = await loadBoardContract(oldInput, {});
  const newContract = await loadBoardContract(newInput, {});
  const report = await analyzeEco(oldContract, newContract, {
    generatedRoot: options.generatedRoot
      ? resolve(options.generatedRoot)
      : null,
  });

  if (options.summary) {
    const summary = formatEcoSummary(report);
    if (options.output) {
      const outputPath = resolve(options.output);
      await mkdir(dirname(outputPath), { recursive: true });
      await writeFile(outputPath, summary, "utf8");
      process.stderr.write(`ECO summary written to ${outputPath}\n`);
    } else {
      process.stdout.write(summary);
    }
    return;
  }

  const json = JSON.stringify(
    report,
    null,
    options.compact ? 0 : 2,
  );
  if (options.output) {
    const outputPath = resolve(options.output);
    await mkdir(dirname(outputPath), { recursive: true });
    await writeFile(outputPath, `${json}\n`, "utf8");
    process.stderr.write(`ECO report written to ${outputPath}\n`);
  } else {
    process.stdout.write(`${json}\n`);
  }
}

async function main(argv) {
  const [command, ...args] = argv;

  if (command === "agent") {
    const { agentCommand } = await import("./agent/runner.js");
    await agentCommand(args);
    return;
  }

  if (!command || command === "--help" || command === "-h" || command === "help") {
    process.stdout.write(USAGE);
    return;
  }
  if (command === "--version" || command === "-v") {
    process.stdout.write("0.1.0\n");
    return;
  }
  if (command === "inspect") {
    await inspect(args);
    return;
  }
  if (command === "generate") {
    await generate(args);
    return;
  }
  if (command === "eco") {
    await eco(args);
    return;
  }

  failUsage(`Unknown command: ${command}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2)).catch((error) => {
  const exitCode = error?.exitCode ?? 1;
  const payload = {
    ok: false,
    error: {
      code: error?.code ?? (exitCode === 2 ? "INVALID_ARGS" : "ERROR"),
      message: error instanceof Error ? error.message : String(error),
      ...(error?.details ? { details: error.details } : {}),
    },
  };
  process.stderr.write(`${JSON.stringify(payload, null, 2)}\n`);
  process.exitCode = exitCode;
});
