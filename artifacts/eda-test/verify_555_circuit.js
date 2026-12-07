const pageUuid = "60c5d28d975b2530";
const tabId = await eda.dmt_EditorControl.openDocument(pageUuid);
if (!tabId || !(await eda.dmt_EditorControl.waitForDocumentReady(tabId, 120000))) {
  throw new Error("555 test schematic page did not become ready");
}

await eda.sch_Document.save();
await new Promise((resolve) =>
  eda.sys_Timer.setTimeoutTimer(
    "pin2code-555-settle-" + Math.random(),
    1200,
    resolve,
  ),
);

const netlistFile = await eda.sch_ManufactureData.getNetlistFile(
  "pin2code_555_test",
  "JLCEDA",
);
if (!netlistFile) {
  throw new Error("JLCEDA netlist export returned no file");
}
const netlistText = await netlistFile.text();
const netlist = JSON.parse(netlistText);
const componentEntries = Object.entries(netlist.components ?? {});
const nets = new Map();
for (const [componentId, component] of componentEntries) {
  for (const pin of Object.values(component.pinInfoMap ?? {})) {
    if (!pin?.net) continue;
    const list = nets.get(pin.net) ?? [];
    list.push(`${component.props?.Designator ?? componentId}.${pin.number}`);
    nets.set(pin.net, list);
  }
}

let violations = [];
try {
  violations = await eda.sch_Drc.check(true, false, true);
} catch (error) {
  violations = [
    {
      error: error instanceof Error ? error.message : String(error),
    },
  ];
}

return {
  project: await eda.dmt_Project.getCurrentProjectInfo(),
  componentCount: componentEntries.length,
  components: componentEntries.map(([id, component]) => ({
    id,
    designator: component.props?.Designator,
    deviceName: component.props?.DeviceName,
    value: component.props?.Value,
  })),
  nets: [...nets.entries()]
    .map(([name, pins]) => ({ name, pins }))
    .sort((left, right) => left.name.localeCompare(right.name)),
  violations,
};
