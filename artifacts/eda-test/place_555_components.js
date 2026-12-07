const pageUuid = "60c5d28d975b2530";
const tabId = await eda.dmt_EditorControl.openDocument(pageUuid);
if (!tabId || !(await eda.dmt_EditorControl.waitForDocumentReady(tabId, 120000))) {
  throw new Error("555 test schematic page did not become ready");
}

const definitions = [
  {
    key: "type_c",
    search: "KH-TYPE-C-16P-T",
    preferred: "KH-TYPE-C-16P-T",
    designator: "J1",
    value: "USB Type-C 16P",
    x: 900,
    y: 3000,
  },
  {
    key: "charger",
    search: "TP4056-42-ESOP8",
    preferred: "TP4056-42-ESOP8",
    designator: "U1",
    value: "TP4056",
    x: 2100,
    y: 3000,
  },
  {
    key: "battery",
    search: "A2541HWV-2P",
    preferred: "A2541HWV-2P",
    designator: "J2",
    value: "Li-ion Battery",
    x: 3300,
    y: 3000,
  },
  {
    key: "timer",
    search: "TLC555IDR",
    preferred: "TLC555IDR",
    designator: "U2",
    value: "TLC555",
    x: 2000,
    y: 1500,
  },
  {
    key: "transistor",
    search: "SS8050",
    preferred: "SS8050",
    designator: "Q1",
    value: "SS8050",
    x: 3000,
    y: 1500,
  },
  {
    key: "led",
    search: "LED_0603-R",
    preferred: "LED_0603-R",
    designator: "D1",
    value: "Red LED",
    x: 3550,
    y: 1500,
  },
  {
    key: "cc1",
    search: "Res_0603",
    preferred: "Res_0603",
    designator: "R1",
    value: "5.1K",
    x: 1050,
    y: 2400,
  },
  {
    key: "cc2",
    search: "Res_0603",
    preferred: "Res_0603",
    designator: "R2",
    value: "5.1K",
    x: 1400,
    y: 2400,
  },
  {
    key: "prog",
    search: "Res_0603",
    preferred: "Res_0603",
    designator: "R3",
    value: "2K",
    x: 2500,
    y: 3000,
  },
  {
    key: "timer_ra",
    search: "Res_0603",
    preferred: "Res_0603",
    designator: "R4",
    value: "47K",
    x: 1350,
    y: 800,
  },
  {
    key: "timer_rb",
    search: "Res_0603",
    preferred: "Res_0603",
    designator: "R5",
    value: "10K",
    x: 2450,
    y: 800,
  },
  {
    key: "led_resistor",
    search: "Res_0603",
    preferred: "Res_0603",
    designator: "R6",
    value: "220R",
    x: 3400,
    y: 2100,
  },
  {
    key: "base_resistor",
    search: "Res_0603",
    preferred: "Res_0603",
    designator: "R7",
    value: "10K",
    x: 2600,
    y: 1100,
  },
  {
    key: "supply_cap",
    search: "CAP_0603",
    preferred: "CAP_0603",
    designator: "C1",
    value: "1uF",
    x: 2600,
    y: 3600,
  },
  {
    key: "timing_cap",
    search: "CAP_0603",
    preferred: "CAP_0603",
    designator: "C2",
    value: "10uF",
    x: 1800,
    y: 350,
  },
  {
    key: "filter_cap",
    search: "CAP_0603",
    preferred: "CAP_0603",
    designator: "C3",
    value: "10uF",
    x: 2800,
    y: 650,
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
  if (!item) {
    throw new Error(`Device not found: ${preferred}`);
  }
  return item;
}

const placed = [];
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
  if (!component) {
    throw new Error(`Failed to place ${definition.designator}`);
  }

  const primitiveId = component.getState_PrimitiveId();
  await eda.sch_PrimitiveComponent.modify(primitiveId, {
    designator: definition.designator,
    name: definition.value,
    otherProperty: {
      Value: definition.value,
    },
  });

  const updated =
    (await eda.sch_PrimitiveComponent.get(primitiveId)) ?? component;
  const pins = (await updated.getAllPins()) ?? [];
  placed.push({
    key: definition.key,
    primitiveId,
    designator: updated.getState_Designator(),
    name: updated.getState_Name(),
    symbol: updated.getState_Symbol(),
    x: updated.getState_X(),
    y: updated.getState_Y(),
    pins: pins.map((pin) => ({
      primitiveId: pin.getState_PrimitiveId(),
      pinNumber: pin.getState_PinNumber(),
      pinName: pin.getState_PinName(),
      x: pin.getState_X(),
      y: pin.getState_Y(),
      rotation: pin.getState_Rotation(),
    })),
  });
}

await eda.sch_Document.save();

return {
  pageUuid,
  placed,
};
