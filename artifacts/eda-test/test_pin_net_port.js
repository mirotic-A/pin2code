const pageUuid = "60c5d28d975b2530";
const tabId = await eda.dmt_EditorControl.openDocument(pageUuid);
if (!tabId || !(await eda.dmt_EditorControl.waitForDocumentReady(tabId, 120000))) {
  throw new Error("555 test schematic page did not become ready");
}

const components = await eda.sch_PrimitiveComponent.getAll("part");
const c4 = components.find(
  (component) => component.getState_Designator() === "C4",
);
if (!c4) throw new Error("C4 not found");
const pin = ((await c4.getAllPins()) ?? []).find(
  (candidate) => candidate.getState_PinNumber() === "1",
);
if (!pin) throw new Error("C4 pin 1 not found");

const port = await eda.sch_PrimitiveComponent.createNetPort(
  "BI",
  "TIMER_CONT",
  pin.getState_X(),
  pin.getState_Y(),
  0,
  false,
);
if (!port) throw new Error("createNetPort returned undefined");

await eda.sch_Document.save();
return {
  portId: port.getState_PrimitiveId(),
  portNet: port.getState_Net(),
  c4Pin: {
    x: pin.getState_X(),
    y: pin.getState_Y(),
    rotation: pin.getState_Rotation(),
  },
  portPins: ((await port.getAllPins()) ?? []).map((portPin) => ({
    x: portPin.getState_X(),
    y: portPin.getState_Y(),
    rotation: portPin.getState_Rotation(),
  })),
};
