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

let components = await eda.sch_PrimitiveComponent.getAll("part");

if (components.length === 0) {
  const devices = await eda.lib_Device.search("Res_0603", undefined, undefined, undefined, 10, 1);
  const resistor = devices.find((item) => item.name === "Res_0603") ?? devices[0];
  if (!resistor) {
    throw new Error("Res_0603 was not found in the device library");
  }

  const positions = [
    { x: 3000, y: 3000 },
    { x: 3000, y: 4500 },
  ];

  for (const position of positions) {
    const component = await eda.sch_PrimitiveComponent.create(
      resistor,
      position.x,
      position.y,
      undefined,
      0,
      false,
      true,
      true,
    );
    if (!component) {
      throw new Error(`failed to place resistor at ${position.x},${position.y}`);
    }
  }

  components = await eda.sch_PrimitiveComponent.getAll("part");
}

if (components.length < 2) {
  throw new Error(`expected at least 2 components, received ${components.length}`);
}

const summaries = [];
const wires = [];

for (const component of components.slice(0, 2)) {
  const anchorX = component.getState_X();
  const pins = (await component.getAllPins()) ?? [];
  const pinSummaries = [];

  for (const pin of pins) {
    const pinX = pin.getState_X();
    const pinY = pin.getState_Y();
    const pinNumber = pin.getState_PinNumber();
    const direction = pinX < anchorX ? -1 : 1;
    const net =
      pinNumber === "1"
        ? "PIN2CODE_NET_A"
        : "PIN2CODE_NET_B";

    const wire = await eda.sch_PrimitiveWire.create(
      [pinX, pinY, pinX + direction * 100, pinY],
      net,
      null,
      null,
      null,
    );

    if (!wire) {
      throw new Error(`failed to create ${net} wire for pin ${pinNumber}`);
    }

    wires.push({
      primitiveId: wire.getState_PrimitiveId(),
      net,
    });
    pinSummaries.push({
      primitiveId: pin.getState_PrimitiveId(),
      pinNumber,
      pinName: pin.getState_PinName(),
      pinType: pin.getState_PinType?.(),
      x: pinX,
      y: pinY,
    });
  }

  summaries.push({
    primitiveId: component.getState_PrimitiveId(),
    designator: component.getState_Designator(),
    name: component.getState_Name(),
    x: component.getState_X(),
    y: component.getState_Y(),
    pins: pinSummaries,
  });
}

await new Promise((resolve) =>
  eda.sys_Timer.setTimeoutTimer("pin2code-netlist-settle", 1500, resolve),
);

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
    content: await file.text(),
  };
}

return {
  project: {
    uuid: project.uuid,
    friendlyName: project.friendlyName,
  },
  page: {
    uuid: page.uuid,
    name: page.name,
  },
  components: summaries,
  wires,
  jlceda: await exportNetlist("JLCEDA"),
  protel2: await exportNetlist("Protel2"),
};
