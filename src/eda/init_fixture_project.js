const projectUuid = "121edceb11251e33e1fd045fe4ec59e2c6b22061fc5435aa8b33a3d70f157680";

const opened = await eda.dmt_Project.openProject(projectUuid);
if (!opened) {
  throw new Error("failed to open fixture project");
}

if (!(await eda.dmt_Project.waitForReady(projectUuid, 120000))) {
  throw new Error("fixture project did not become ready");
}

const schematicUuid = await eda.dmt_Schematic.createSchematic();
if (!schematicUuid) {
  throw new Error("failed to create fixture schematic");
}

if (!(await eda.dmt_Project.waitForReady(projectUuid, 120000))) {
  throw new Error("fixture schematic did not become ready");
}

const schematic = await eda.dmt_Schematic.getSchematicInfo(schematicUuid);
if (!schematic || !schematic.page?.length) {
  throw new Error("fixture schematic has no page");
}

return {
  projectUuid,
  currentProject: await eda.dmt_Project.getCurrentProjectInfo(),
  schematic,
};
