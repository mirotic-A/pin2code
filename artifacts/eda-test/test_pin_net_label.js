const pageUuid = "60c5d28d975b2530";
const tabId = await eda.dmt_EditorControl.openDocument(pageUuid);
if (!tabId || !(await eda.dmt_EditorControl.waitForDocumentReady(tabId, 120000))) {
  throw new Error("555 test schematic page did not become ready");
}

const wires = await eda.sch_PrimitiveWire.getAll();
if (wires.length > 0) {
  await eda.sch_PrimitiveWire.delete(
    wires.map((wire) => wire.getState_PrimitiveId()),
  );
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

const label = await eda.sch_PrimitiveAttribute.createNetLabel(
  pin.getState_X(),
  pin.getState_Y(),
  "TIMER_CONT",
);
if (!label) throw new Error("createNetLabel returned undefined");

await eda.sch_Document.save();
return {
  wiresDeleted: wires.length,
  labelId: label.getState_PrimitiveId(),
  key: label.getState_Key(),
  value: label.getState_Value(),
  x: pin.getState_X(),
  y: pin.getState_Y(),
};
