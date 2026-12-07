const ids = [
  "03d3cf7e2908d5c2",
  "49cde6a318bfb8e5",
  "53c5376535c273fc",
  "c14a04f885bc1f49",
  "9cb5207d879404d7",
];

const wires = await eda.sch_PrimitiveWire.get(ids);
return wires.map((wire) => ({
  id: wire.getState_PrimitiveId(),
  net: wire.getState_Net(),
  line: wire.getState_Line(),
}));
