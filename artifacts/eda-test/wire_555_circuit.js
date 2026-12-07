const pageUuid = "60c5d28d975b2530";
const tabId = await eda.dmt_EditorControl.openDocument(pageUuid);
if (!tabId || !(await eda.dmt_EditorControl.waitForDocumentReady(tabId, 120000))) {
  throw new Error("555 test schematic page did not become ready");
}

const netMap = {
  J1: {
    "A4": "USB_5V",
    "A9": "USB_5V",
    "B4": "USB_5V",
    "B9": "USB_5V",
    "A1": "GND",
    "A12": "GND",
    "B1": "GND",
    "B12": "GND",
    "A5": "CC1",
    "B5": "CC2",
    "A6": "USB_D_PLUS",
    "B6": "USB_D_PLUS",
    "A7": "USB_D_MINUS",
    "B7": "USB_D_MINUS",
    "A8": "GND",
    "B8": "GND",
    "1": "GND",
    "2": "GND",
    "3": "GND",
    "4": "GND",
  },
  U1: {
    "1": "GND",
    "2": "CHG_PROG",
    "3": "GND",
    "4": "USB_5V",
    "5": "VBAT",
    "6": "STDBY_STATUS",
    "7": "CHRG_STATUS",
    "8": "USB_5V",
    "9": "GND",
  },
  J2: {
    "1": "VBAT",
    "2": "GND",
  },
  U2: {
    "1": "GND",
    "2": "TIMER_CAP",
    "3": "TIMER_OUT",
    "4": "VBAT",
    "5": "TIMER_CONT",
    "6": "TIMER_CAP",
    "7": "DISCHARGE",
    "8": "VBAT",
  },
  Q1: {
    "1": "BASE_DRIVE",
    "2": "GND",
    "3": "LED_CATHODE",
  },
  D1: {
    "1": "LED_CATHODE",
    "2": "LED_ANODE",
  },
  R1: {
    "1": "CC1",
    "2": "GND",
  },
  R2: {
    "1": "CC2",
    "2": "GND",
  },
  R3: {
    "1": "CHG_PROG",
    "2": "GND",
  },
  R4: {
    "1": "VBAT",
    "2": "DISCHARGE",
  },
  R5: {
    "1": "DISCHARGE",
    "2": "TIMER_CAP",
  },
  R6: {
    "1": "VBAT",
    "2": "LED_ANODE",
  },
  R7: {
    "1": "TIMER_OUT",
    "2": "BASE_DRIVE",
  },
  C1: {
    "1": "VBAT",
    "2": "GND",
  },
  C2: {
    "1": "TIMER_CAP",
    "2": "GND",
  },
  C3: {
    "1": "BASE_DRIVE",
    "2": "GND",
  },
  C4: {
    "1": "TIMER_CONT",
    "2": "GND",
  },
  R8: {
    "1": "USB_5V",
    "2": "CHRG_LED_A",
  },
  R9: {
    "1": "USB_5V",
    "2": "STDBY_LED_A",
  },
  D2: {
    "1": "CHRG_STATUS",
    "2": "CHRG_LED_A",
  },
  D3: {
    "1": "STDBY_STATUS",
    "2": "STDBY_LED_A",
  },
};

function directionForRotation(rotation) {
  const normalized = ((Number(rotation) % 360) + 360) % 360;
  if (normalized === 0) return { x: 80, y: 0 };
  if (normalized === 90) return { x: 0, y: 80 };
  if (normalized === 180) return { x: -80, y: 0 };
  return { x: 0, y: -80 };
}

const components = await eda.sch_PrimitiveComponent.getAll("part");
const byDesignator = new Map(
  components.map((component) => [
    component.getState_Designator(),
    component,
  ]),
);
const created = [];

const existingWires = await eda.sch_PrimitiveWire.getAll();
if (existingWires.length > 0) {
  await eda.sch_PrimitiveWire.delete(
    existingWires.map((wire) => wire.getState_PrimitiveId()),
  );
}
const existingNetPorts = await eda.sch_PrimitiveComponent.getAll("netport");
if (existingNetPorts.length > 0) {
  await eda.sch_PrimitiveComponent.delete(
    existingNetPorts.map((port) => port.getState_PrimitiveId()),
  );
}

for (const [designator, pinNets] of Object.entries(netMap)) {
  const component = byDesignator.get(designator);
  if (!component) {
    throw new Error(`Component not found: ${designator}`);
  }
  const pins = (await component.getAllPins()) ?? [];
  const pinsByNumber = new Map(
    pins.map((pin) => [String(pin.getState_PinNumber()), pin]),
  );

  for (const [pinNumber, net] of Object.entries(pinNets)) {
    const pin = pinsByNumber.get(pinNumber);
    if (!pin) {
      throw new Error(`Pin not found: ${designator}.${pinNumber}`);
    }
    const startX = pin.getState_X();
    const startY = pin.getState_Y();
    const port = await eda.sch_PrimitiveComponent.createNetPort(
      "BI",
      net,
      startX,
      startY,
      0,
      false,
    );
    if (!port) {
      throw new Error(`Failed to connect ${designator}.${pinNumber}`);
    }
    created.push({
      designator,
      pinNumber,
      net,
      netPortId: port.getState_PrimitiveId(),
    });
  }
}

await eda.sch_Document.save();

return {
  pageUuid,
  connectionCount: created.length,
  nets: [...new Set(created.map((item) => item.net))].sort(),
  created,
};
