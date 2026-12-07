const pageUuid = "60c5d28d975b2530";
const tabId = await eda.dmt_EditorControl.openDocument(pageUuid);
if (!tabId || !(await eda.dmt_EditorControl.waitForDocumentReady(tabId, 120000))) {
  throw new Error("555 test schematic page did not become ready");
}

const definitions = [
  {
    search: "CAP_0603",
    preferred: "CAP_0603",
    designator: "C4",
    value: "10nF",
    x: 380,
    y: 100,
  },
  {
    search: "Res_0603",
    preferred: "Res_0603",
    designator: "R8",
    value: "1K",
    x: 680,
    y: 600,
  },
  {
    search: "LED_0603-R",
    preferred: "LED_0603-R",
    designator: "D2",
    value: "Charge Status",
    x: 680,
    y: 500,
  },
  {
    search: "Res_0603",
    preferred: "Res_0603",
    designator: "R9",
    value: "1K",
    x: 850,
    y: 600,
  },
  {
    search: "LED_0603-G",
    preferred: "LED_0603-G",
    designator: "D3",
    value: "Standby Status",
    x: 850,
    y: 500,
  },
];

async function findDevice(search, preferred) {
  const items = await eda.lib_Device.search(
    search,
    undefined,
    undefined,
    undefined,
    20,
    1,
  );
  const item =
    items.find((candidate) => candidate.name === preferred) ?? items[0];
  if (!item) throw new Error(`Device not found: ${preferred}`);
  return item;
}

const created = [];
for (const definition of definitions) {
  const device = await findDevice(definition.search, definition.preferred);
  const component = await eda.sch_PrimitiveComponent.create(
    device,
    definition.x,
    definition.y,
    undefined,
    0,
    false,
    true,
    true,
  );
  if (!component) throw new Error(`Failed to place ${definition.designator}`);
  const primitiveId = component.getState_PrimitiveId();
  await eda.sch_PrimitiveComponent.modify(primitiveId, {
    designator: definition.designator,
    name: definition.value,
    otherProperty: { Value: definition.value },
  });
  const updated =
    (await eda.sch_PrimitiveComponent.get(primitiveId)) ?? component;
  created.push({
    designator: updated.getState_Designator(),
    name: updated.getState_Name(),
    primitiveId,
    pins: ((await updated.getAllPins()) ?? []).map((pin) => ({
      pinNumber: pin.getState_PinNumber(),
      pinName: pin.getState_PinName(),
      x: pin.getState_X(),
      y: pin.getState_Y(),
      rotation: pin.getState_Rotation(),
    })),
  });
}

await eda.sch_Document.save();
return created;
