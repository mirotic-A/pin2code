const project = await eda.dmt_Project.getCurrentProjectInfo();
if (!project) {
  throw new Error("no current project");
}

const pages = await eda.dmt_Schematic.getAllSchematicPagesInfo();
if (!pages.length) {
  throw new Error("project has no schematic page");
}

const page = pages[0];
const tabId = await eda.dmt_EditorControl.openDocument(page.uuid);
if (!tabId || !(await eda.dmt_EditorControl.waitForDocumentReady(tabId, 120000))) {
  throw new Error("schematic page did not become ready");
}

async function exportNetlist(type) {
  const file = await eda.sch_ManufactureData.getNetlistFile(
    `pin2code_fixture_${type}`,
    type,
  );

  if (!file) {
    throw new Error(`${type} netlist export returned no file`);
  }

  return {
    name: file.name,
    size: file.size,
    type: file.type,
    content: await file.text(),
  };
}

const componentIds = await eda.sch_PrimitiveComponent.getAllPrimitiveId();

return {
  project: {
    uuid: project.uuid,
    friendlyName: project.friendlyName,
  },
  page: {
    schematicName: page.parentSchematicUuid,
    pageName: page.name,
    uuid: page.uuid,
  },
  componentIds,
  jlceda: await exportNetlist("JLCEDA"),
  protel2: await exportNetlist("Protel2"),
};
