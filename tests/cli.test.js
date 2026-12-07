import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const testDirectory = dirname(fileURLToPath(import.meta.url));
const projectDirectory = dirname(testDirectory);
const cliPath = join(projectDirectory, "src", "cli.js");
const fixturePath = join(
  projectDirectory,
  "fixtures",
  "board-contract",
  "minimal-netlist.json",
);

function runCli(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cliPath, ...args], {
      cwd: projectDirectory,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.once("error", reject);
    child.once("close", (exitCode) => {
      resolve({ exitCode, stdout, stderr });
    });
  });
}

test("inspect prints a Board Contract for a netlist file", async () => {
  const result = await runCli(["inspect", fixturePath]);

  assert.equal(result.exitCode, 0, result.stderr);
  const contract = JSON.parse(result.stdout);
  assert.equal(contract.stats.componentCount, 2);
  assert.equal(contract.stats.netCount, 2);
  assert.equal(contract.nets[0].name, "PIN2CODE_NET_A");
});

test("inspect can write a compact Board Contract to a file", async () => {
  const outputDirectory = await mkdtemp(
    join(tmpdir(), "pin2code-cli-test-"),
  );
  const outputPath = join(outputDirectory, "board.json");

  try {
    const result = await runCli([
      "inspect",
      fixturePath,
      "--output",
      outputPath,
      "--compact",
    ]);

    assert.equal(result.exitCode, 0, result.stderr);
    assert.match(result.stderr, /Board Contract written to/);
    const contract = JSON.parse(await readFile(outputPath, "utf8"));
    assert.equal(contract.stats.componentCount, 2);
    assert.equal(contract.source.projectPath, fixturePath);
  } finally {
    await rm(outputDirectory, { recursive: true, force: true });
  }
});

test("inspect returns a stable usage error for a missing input", async () => {
  const result = await runCli(["inspect"]);

  assert.equal(result.exitCode, 2);
  const error = JSON.parse(result.stderr);
  assert.equal(error.error.code, "INVALID_ARGS");
});

test("inspect prints a human-readable board summary", async () => {
  const semanticFixture = join(
    projectDirectory,
    "fixtures",
    "board-contract",
    "mcu-sensor-netlist.json",
  );
  const result = await runCli([
    "inspect",
    semanticFixture,
    "--summary",
  ]);

  assert.equal(result.exitCode, 0, result.stderr);
  assert.match(result.stdout, /PIN2CODE Board Contract Summary/);
  assert.match(result.stdout, /STM32G030F6P6/);
  assert.match(result.stdout, /I2C1_SCL \/ I2C1_SDA/);
  assert.match(result.stdout, /SW1 button -> U1\.PA0/);
  assert.match(result.stdout, /D1 led -> U1\.PA1/);
  assert.match(result.stdout, /3V3: positive 3\.3V/);
});

test("generate writes an STM32 HAL board header", async () => {
  const semanticFixture = join(
    projectDirectory,
    "fixtures",
    "board-contract",
    "mcu-sensor-netlist.json",
  );
  const outputDirectory = await mkdtemp(
    join(tmpdir(), "pin2code-generate-test-"),
  );

  try {
    const result = await runCli([
      "generate",
      semanticFixture,
      "--target",
      "stm32-hal",
      "--i2c-timing",
      "I2C1=0x10000000",
      "--output-dir",
      outputDirectory,
    ]);

    assert.equal(result.exitCode, 0, result.stderr);
    assert.match(result.stdout, /Generated STM32 HAL board sources/);
    const header = await readFile(
      join(outputDirectory, "pin2code_board.h"),
      "utf8",
    );
    assert.match(header, /BOARD_MCU_DEVICE "STM32G030F6P6"/);
    const implementation = await readFile(
      join(outputDirectory, "pin2code_board.c"),
      "utf8",
    );
    assert.match(implementation, /PIN2CODE_Board_Init/);
    const i2c = await readFile(
      join(outputDirectory, "pin2code_i2c.c"),
      "utf8",
    );
    assert.match(i2c, /PIN2CODE_I2C1_Init/);
    assert.match(i2c, /0x10000000UL/);
    const bme280 = await readFile(
      join(outputDirectory, "pin2code_bme280.c"),
      "utf8",
    );
    assert.match(bme280, /PIN2CODE_BME280_Read/);
    const ssd1306 = await readFile(
      join(outputDirectory, "pin2code_ssd1306.c"),
      "utf8",
    );
    assert.match(ssd1306, /PIN2CODE_SSD1306_Refresh/);
    const application = await readFile(
      join(outputDirectory, "pin2code_app.c"),
      "utf8",
    );
    assert.match(application, /PIN2CODE_App_Poll/);
    const report = JSON.parse(
      await readFile(
        join(outputDirectory, "pin2code_generation.json"),
        "utf8",
      ),
    );
    assert.equal(report.target, "stm32-hal");
    assert.equal(report.header.generator, "stm32-hal-board-header");
    assert.equal(report.boardInit.generator, "stm32-hal-board-init");
    assert.equal(report.i2cInit.generator, "stm32-hal-i2c-init");
    assert.equal(report.bme280.generator, "bme280-driver");
    assert.equal(report.ssd1306.generator, "ssd1306-driver");
    assert.equal(report.application.generator, "application-loop");
  } finally {
    await rm(outputDirectory, { recursive: true, force: true });
  }
});

test("eco prints file and line impact for two contracts", async () => {
  const oldFixture = join(
    projectDirectory,
    "fixtures",
    "board-contract",
    "mcu-sensor-netlist.json",
  );
  const newFixture = join(
    projectDirectory,
    "fixtures",
    "board-contract",
    "mcu-sensor-netlist-v2.json",
  );
  const generatedRoot = join(
    projectDirectory,
    "fixtures",
    "eco",
    "legacy",
  );
  const result = await runCli([
    "eco",
    oldFixture,
    newFixture,
    "--generated-root",
    generatedRoot,
    "--summary",
  ]);

  assert.equal(result.exitCode, 0, result.stderr);
  assert.match(result.stdout, /PIN2CODE ECO Impact/);
  assert.match(result.stdout, /board\.h:12/);
  assert.match(result.stdout, /main\.c:4/);
});
