import { spawn } from "node:child_process";
import {
  mkdtemp,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";

export const DEFAULT_LCEDA_EXECUTABLE =
  "D:/EDA/lceda-pro/lceda-pro.exe";

export class EdaCliError extends Error {
  constructor(code, message, details = undefined) {
    super(message);
    this.name = "EdaCliError";
    this.code = code;
    this.details = details;
  }
}

export async function resolveProjectFile(inputPath) {
  const absolutePath = resolve(inputPath);
  const info = await stat(absolutePath);

  if (info.isFile()) {
    return absolutePath;
  }

  if (!info.isDirectory()) {
    throw new EdaCliError(
      "PROJECT_NOT_FOUND",
      `Unsupported project path: ${absolutePath}`,
    );
  }

  const preferredPath = join(
    absolutePath,
    `${basename(absolutePath)}.eprj3`,
  );
  try {
    if ((await stat(preferredPath)).isFile()) {
      return preferredPath;
    }
  } catch {
    // Fall back to scanning the project directory.
  }

  const candidates = [];
  for (const entry of await readdir(absolutePath, {
    withFileTypes: true,
  })) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith(".eprj3")) {
      continue;
    }
    candidates.push(join(absolutePath, entry.name));
  }

  if (candidates.length === 1) {
    return candidates[0];
  }

  throw new EdaCliError(
    candidates.length === 0
      ? "PROJECT_FILE_NOT_FOUND"
      : "AMBIGUOUS_PROJECT_FILE",
    candidates.length === 0
      ? `No .eprj3 project file was found in ${absolutePath}`
      : `Multiple .eprj3 project files were found in ${absolutePath}`,
    { candidates },
  );
}

function parseEnvelope(stdout) {
  const text = stdout.trim();
  if (!text) {
    throw new EdaCliError("EMPTY_RESPONSE", "EDA CLI returned no output");
  }

  try {
    return JSON.parse(text);
  } catch {
    const lines = text.split(/\r?\n/).reverse();
    for (const line of lines) {
      const candidate = line.trim();
      if (!candidate.startsWith("{")) continue;
      try {
        return JSON.parse(candidate);
      } catch {
        // Keep looking for the JSON envelope.
      }
    }
  }

  throw new EdaCliError(
    "INVALID_RESPONSE",
    "EDA CLI did not return a JSON envelope",
    { output: text.slice(0, 1000) },
  );
}

async function runExecutable(executable, args, timeoutMs) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeoutMs);

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });

    child.once("error", (error) => {
      clearTimeout(timer);
      reject(
        new EdaCliError(
          "CLI_SPAWN_FAILED",
          `Failed to start EDA CLI: ${error.message}`,
        ),
      );
    });
    child.once("close", (exitCode) => {
      clearTimeout(timer);
      if (timedOut) {
        reject(
          new EdaCliError(
            "CLI_TIMEOUT",
            `EDA CLI exceeded ${timeoutMs} ms`,
            { stderr },
          ),
        );
        return;
      }

      let envelope;
      try {
        envelope = parseEnvelope(stdout);
      } catch (error) {
        reject(
          new EdaCliError(
            "INVALID_RESPONSE",
            error instanceof Error
              ? error.message
              : "EDA CLI response could not be parsed",
            { exitCode, stdout, stderr },
          ),
        );
        return;
      }

      if (exitCode !== 0 || envelope.ok !== true) {
        reject(
          new EdaCliError(
            envelope.error?.code ?? "CLI_FAILED",
            envelope.error?.message ??
              stderr.trim() ??
              `EDA CLI exited with code ${exitCode}`,
            { exitCode, envelope, stderr },
          ),
        );
        return;
      }

      resolve(envelope.value);
    });
  });
}

export function createNetlistExtractionSource({
  schematicName = null,
  pageName = null,
} = {}) {
  const selection = JSON.stringify({ schematicName, pageName });

  return `
const selection = ${selection};
let project;
const projectDeadline = Date.now() + 120000;
while (Date.now() < projectDeadline) {
  project = await eda.dmt_Project.getCurrentProjectInfo();
  if (project) break;
  await new Promise((resolve) =>
    eda.sys_Timer.setTimeoutTimer(
      "pin2code-project-wait-" + Math.random(),
      100,
      resolve
    )
  );
}
if (!project) throw new Error("No project became active");
if (!(await eda.dmt_Project.waitForReady(project.uuid, 120000))) {
  throw new Error("Project did not become ready");
}

const schematics = await eda.dmt_Schematic.getAllSchematicsInfo();
const pages = await eda.dmt_Schematic.getAllSchematicPagesInfo();
if (!pages.length) throw new Error("The project has no schematic page");

let page;
if (selection.schematicName) {
  const schematic = schematics.find((item) => item.name === selection.schematicName);
  if (!schematic) {
    throw new Error(
      "Schematic not found: " + selection.schematicName +
      ". Available: " + schematics.map((item) => item.name).join(", ")
    );
  }
  const matchingPages = pages.filter(
    (item) =>
      item.parentSchematicUuid === schematic.uuid &&
      (!selection.pageName || item.name === selection.pageName)
  );
  if (matchingPages.length > 1) {
    throw new Error("Page name is ambiguous; provide both schematicName and pageName");
  }
  page = matchingPages[0];
} else if (selection.pageName) {
  const matchingPages = pages.filter((item) => item.name === selection.pageName);
  if (matchingPages.length > 1) {
    throw new Error("Page name exists in multiple schematics; provide schematicName too");
  }
  page = matchingPages[0];
} else {
  page = pages[0];
}

if (!page) throw new Error("Requested schematic page was not found");

const tabId = await eda.dmt_EditorControl.openDocument(page.uuid);
if (!tabId || !(await eda.dmt_EditorControl.waitForDocumentReady(tabId, 120000))) {
  throw new Error("Schematic page did not become ready");
}

const schematic = await eda.dmt_Schematic.getSchematicInfo(page.parentSchematicUuid);
const netlistFile = await eda.sch_ManufactureData.getNetlistFile(
  "pin2code_netlist",
  "JLCEDA"
);
if (!netlistFile) throw new Error("JLCEDA netlist export returned no file");

return {
  project: {
    uuid: project.uuid,
    friendlyName: project.friendlyName
  },
  page: {
    uuid: page.uuid,
    name: page.name,
    schematicName: schematic?.name ?? null
  },
  netlist: {
    name: netlistFile.name,
    size: netlistFile.size,
    content: await netlistFile.text()
  }
};
`.trimStart();
}

export async function captureNetlistFromProject(
  projectPath,
  {
    schematicName = null,
    pageName = null,
    executable = process.env.LCEDA_PRO_EXE ??
      DEFAULT_LCEDA_EXECUTABLE,
    openTimeoutMs = 120000,
    invokeTimeoutMs = 180000,
  } = {},
) {
  const projectFile = await resolveProjectFile(projectPath);
  const session = await runExecutable(
    executable,
    ["open", "--path", projectFile, "--headless", "true"],
    openTimeoutMs,
  );
  const sessionId = session?.sessionId;
  if (!sessionId) {
    throw new EdaCliError(
      "SESSION_NOT_CREATED",
      "EDA CLI opened no session",
      { response: session },
    );
  }

  const tempDirectory = await mkdtemp(join(tmpdir(), "pin2code-"));
  const sourcePath = join(tempDirectory, "extract-netlist.js");

  try {
    await writeFile(
      sourcePath,
      createNetlistExtractionSource({ schematicName, pageName }),
      "utf8",
    );

    return await runExecutable(
      executable,
      [
        "invoke",
        "--session",
        sessionId,
        "--code-file",
        sourcePath,
        "--timeout",
        String(invokeTimeoutMs),
      ],
      invokeTimeoutMs + 5000,
    );
  } finally {
    await rm(tempDirectory, { recursive: true, force: true });
    await runExecutable(
      executable,
      [
        "session",
        "close",
        "--session",
        sessionId,
        "--destroy",
        "true",
      ],
      30000,
    ).catch(() => undefined);
  }
}
