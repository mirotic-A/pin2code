const pageUuid = "60c5d28d975b2530";
const tabId = await eda.dmt_EditorControl.openDocument(pageUuid);
if (!tabId || !(await eda.dmt_EditorControl.waitForDocumentReady(tabId, 120000))) {
  throw new Error("555 test schematic page did not become ready");
}

const positions = {
  J1: { x: 150, y: 500 },
  U1: { x: 380, y: 570 },
  J2: { x: 930, y: 570 },
  U2: { x: 310, y: 300 },
  Q1: { x: 580, y: 300 },
  D1: { x: 760, y: 300 },
  R1: { x: 170, y: 400 },
  R2: { x: 270, y: 400 },
  R3: { x: 930, y: 420 },
  R4: { x: 150, y: 180 },
  R5: { x: 420, y: 180 },
  R6: { x: 760, y: 410 },
  R7: { x: 500, y: 240 },
  C1: { x: 520, y: 650 },
  C2: { x: 270, y: 100 },
  C3: { x: 500, y: 120 },
};

const wires = await eda.sch_PrimitiveWire.getAll();
if (wires.length > 0) {
  await eda.sch_PrimitiveWire.delete(
    wires.map((wire) => wire.getState_PrimitiveId()),
  );
}

const components = await eda.sch_PrimitiveComponent.getAll("part");
const moved = [];
for (const component of components) {
  const designator = component.getState_Designator();
  const position = positions[designator];
  if (!position) continue;
  await eda.sch_PrimitiveComponent.modify(
    component.getState_PrimitiveId(),
    {
      x: position.x,
      y: position.y,
    },
  );
  moved.push({ designator, ...position });
}

await eda.sch_Document.save();
return { moved, wiresDeleted: wires.length };
