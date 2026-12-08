const ROLE_RULES = [
  {
    role: "mcu",
    pattern:
      /\b(STM32|ESP32|ESP8266|RP2040|GD32|CH32|ATmega|ATtiny|SAMD|NRF5|MSP430|PIC\d|RA\d)/i,
  },
  {
    role: "sensor",
    pattern:
      /\b(BME\d+|BMP\d+|SHT\d+|AHT\d+|INA\d+|MPU\d+|ICM\d+|APDS\d+|VL53|DHT\d+)/i,
  },
  {
    role: "display",
    pattern: /\b(SSD1306|SSD1315|SH1106|OLED|LCD|ST7735|ST7789)/i,
  },
  {
    role: "led",
    pattern: /(LED|WS2812|SK6812)/i,
  },
  {
    role: "button",
    pattern: /\b(SW_|SWITCH|BUTTON|KEY|TACT)/i,
  },
  {
    role: "regulator",
    pattern: /\b(AMS1117|LM1117|TLV\d+|AP2112|LDO|REGULATOR)/i,
  },
  {
    role: "connector",
    pattern: /\b(HEADER|CONN|USB|TYPE-C|TYPE_C)\b/i,
  },
];

const PASSIVE_ROLES = [
  { role: "resistor", pattern: /^(R_|RES_|RESISTOR)/i },
  { role: "capacitor", pattern: /^(C_|CAP_|CAPACITOR)/i },
  { role: "inductor", pattern: /^(L_|IND_|INDUCTOR)/i },
];

const POWER_NET_RULES = [
  {
    category: "ground",
    pattern: /^(A|D|P|SIG|CHASSIS)?GND$|^(VSS|0V)$/i,
  },
  {
    category: "positive",
    nominalVoltage: 3.3,
    pattern: /^(3V3|3\.3V|VCC_3V3|VDD_3V3)$/i,
  },
  {
    category: "positive",
    nominalVoltage: 5,
    pattern: /^(5V|5\.0V|VBUS|VCC_5V|VDD_5V)$/i,
  },
  {
    category: "positive",
    nominalVoltage: null,
    pattern: /^(VCC|VDD|VIN|VBAT)$/i,
  },
];

function normalize(value) {
  return typeof value === "string" ? value.trim() : "";
}

function compareText(left, right) {
  return left.localeCompare(right, "en", {
    numeric: true,
    sensitivity: "base",
  });
}

function componentRole(component) {
  const device = component.device ?? "";
  for (const rule of ROLE_RULES) {
    if (rule.pattern.test(device)) {
      return {
        role: rule.role,
        confidence: "high",
        evidence: [
          {
            kind: "device-name",
            property: "DeviceName",
            value: device,
          },
        ],
      };
    }
  }

  for (const rule of PASSIVE_ROLES) {
    if (rule.pattern.test(device)) {
      return {
        role: rule.role,
        confidence: "high",
        evidence: [
          {
            kind: "device-name",
            property: "DeviceName",
            value: device,
          },
        ],
      };
    }
  }

  return {
    role: "unknown",
    confidence: "low",
    evidence: device
      ? [
          {
            kind: "device-name",
            property: "DeviceName",
            value: device,
          },
        ]
      : [],
  };
}

function activeLevelFromProperties(properties) {
  const value =
    normalize(properties["Active Level"]) ||
    normalize(properties.Polarity) ||
    normalize(properties["Active State"]);

  if (!value) return null;
  if (/active[\s_-]*low|\blow\b|\binverted\b/i.test(value)) return "low";
  if (/active[\s_-]*high|\bhigh\b|\bnormal\b/i.test(value)) return "high";
  return null;
}

function addressFromProperties(properties) {
  return (
    normalize(properties["I2C Address"]) ||
    normalize(properties["I²C Address"]) ||
    normalize(properties.Address) ||
    null
  );
}

function pinMatches(pin, pattern) {
  return pattern.test(pin.pinName) || pattern.test(pin.net ?? "");
}

function classifyPowerNets(nets) {
  const rails = [];
  for (const net of nets) {
    for (const rule of POWER_NET_RULES) {
      if (!rule.pattern.test(net.name)) continue;
      rails.push({
        name: net.name,
        category: rule.category,
        nominalVoltage: rule.nominalVoltage ?? null,
        pins: net.pins,
        evidence: [
          {
            kind: "net-name",
            net: net.name,
            value: net.name,
          },
        ],
      });
      break;
    }
  }
  return rails.sort((left, right) => compareText(left.name, right.name));
}

function findMcuPins(net, componentsById) {
  return net.pins
    .filter(
      (pin) => componentsById.get(pin.componentId)?.role === "mcu",
    )
    .map((pin) => ({
      componentId: pin.componentId,
      designator: pin.designator,
      pinNumber: pin.pinNumber,
      pinName: pin.pinName,
    }));
}

function inferI2cBuses(components, nets, componentsById, diagnostics) {
  const netsByName = new Map(nets.map((net) => [net.name, net]));
  const groups = new Map();

  for (const component of components) {
    if (component.role === "mcu") continue;

    const sclPins = component.pins.filter((pin) =>
      pinMatches(pin, /(^|_)(SCL|SCK|I2C.*CLK)($|_)/i),
    );
    const sdaPins = component.pins.filter((pin) =>
      pinMatches(pin, /(^|_)(SDA|I2C.*DATA)($|_)/i),
    );

    if (sclPins.length !== sdaPins.length) {
      diagnostics.push({
        severity: "warning",
        code: "INCOMPLETE_I2C_PINS",
        message: `Component ${component.designator ?? component.id} has unmatched I2C pins`,
        componentId: component.id,
      });
    }

    const count = Math.min(sclPins.length, sdaPins.length);
    for (let index = 0; index < count; index += 1) {
      const sclPin = sclPins[index];
      const sdaPin = sdaPins[index];
      if (!sclPin.net || !sdaPin.net) {
        diagnostics.push({
          severity: "warning",
          code: "UNCONNECTED_I2C_PIN",
          message: `Component ${component.designator ?? component.id} has an unconnected I2C pin`,
          componentId: component.id,
          pins: [sclPin.pinName, sdaPin.pinName],
        });
        continue;
      }

      const key = `${sclPin.net}\u0000${sdaPin.net}`;
      const group = groups.get(key) ?? {
        sclNet: sclPin.net,
        sdaNet: sdaPin.net,
        endpoints: [],
      };
      group.endpoints.push({
        componentId: component.id,
        designator: component.designator,
        device: component.device,
        role: component.role,
        address: addressFromProperties(component.properties ?? {}),
        sclPin: sclPin.pinName,
        sdaPin: sdaPin.pinName,
      });
      groups.set(key, group);
    }
  }

  const buses = [];
  for (const group of groups.values()) {
    const sclNet = netsByName.get(group.sclNet);
    const sdaNet = netsByName.get(group.sdaNet);
    if (!sclNet || !sdaNet) continue;
    const controllerMatch =
      `${group.sclNet} ${group.sdaNet}`.match(/\bI2C\d+/i) ??
      null;

    const sclMcuPins = findMcuPins(sclNet, componentsById);
    const sdaMcuPins = findMcuPins(sdaNet, componentsById);
    if (!sclMcuPins.length || !sdaMcuPins.length) {
      diagnostics.push({
        severity: "warning",
        code: "I2C_WITHOUT_MCU_PINS",
        message: `I2C pair ${group.sclNet}/${group.sdaNet} has no complete MCU connection`,
        nets: [group.sclNet, group.sdaNet],
      });
    }

    buses.push({
      id: `i2c:${group.sclNet}:${group.sdaNet}`,
      kind: "i2c",
      controller: controllerMatch?.[0].toUpperCase() ?? null,
      scl: {
        net: group.sclNet,
        mcuPins: sclMcuPins,
      },
      sda: {
        net: group.sdaNet,
        mcuPins: sdaMcuPins,
      },
      endpoints: group.endpoints.sort((left, right) =>
        compareText(left.designator ?? left.componentId, right.designator ?? right.componentId),
      ),
      confidence:
        sclMcuPins.length && sdaMcuPins.length ? "high" : "medium",
      evidence: [
        {
          kind: "connected-pins",
          net: group.sclNet,
          pins: sclNet.pins.map(
            (pin) => `${pin.designator ?? pin.componentId}:${pin.pinName}`,
          ),
        },
        {
          kind: "connected-pins",
          net: group.sdaNet,
          pins: sdaNet.pins.map(
            (pin) => `${pin.designator ?? pin.componentId}:${pin.pinName}`,
          ),
        },
      ],
    });
  }

  return buses.sort((left, right) => compareText(left.id, right.id));
}

function inferGpio(components, nets, componentsById, diagnostics) {
  const netsByName = new Map(nets.map((net) => [net.name, net]));
  const powerNames = new Set(
    classifyPowerNets(nets).map((rail) => rail.name),
  );
  const signals = [];

  for (const component of components) {
    if (component.role !== "button" && component.role !== "led") continue;

    const candidatePins = component.pins.filter(
      (pin) => pin.net && !powerNames.has(pin.net),
    );
    if (candidatePins.length !== 1) {
      diagnostics.push({
        severity: "warning",
        code: "AMBIGUOUS_GPIO_PERIPHERAL",
        message: `Component ${component.designator ?? component.id} does not have exactly one signal net`,
        componentId: component.id,
        signalNets: candidatePins.map((pin) => pin.net),
      });
      continue;
    }

    const pin = candidatePins[0];
    const mcuPins = findMcuPins(
      netsByName.get(pin.net),
      componentsById,
    );
    const activeLevel = activeLevelFromProperties(
      component.properties ?? {},
    );

    if (!mcuPins.length) {
      diagnostics.push({
        severity: "warning",
        code: "GPIO_WITHOUT_MCU_PIN",
        message: `Signal ${pin.net} for ${component.designator ?? component.id} has no MCU pin`,
        net: pin.net,
      });
    }
    if (!activeLevel) {
      diagnostics.push({
        severity: "warning",
        code: "UNKNOWN_ACTIVE_LEVEL",
        message: `Active level for ${component.designator ?? component.id} is not declared`,
        componentId: component.id,
      });
    }

    signals.push({
      id: `${component.role}:${component.designator ?? component.id}`,
      kind: component.role,
      componentId: component.id,
      designator: component.designator,
      net: pin.net,
      mcuPins,
      activeLevel,
      confidence:
        activeLevel && mcuPins.length ? "high" : "medium",
      evidence: [
        {
          kind: "peripheral-pin",
          componentId: component.id,
          designator: component.designator,
          pinNumber: pin.pinNumber,
          pinName: pin.pinName,
          net: pin.net,
        },
        {
          kind: "property",
          componentId: component.id,
          property: "Active Level",
          value: activeLevel,
        },
      ],
    });
  }

  return signals.sort((left, right) => compareText(left.id, right.id));
}

// Deliberately narrow: two-terminal LEDs and normally-open SW_Push symbols,
// directly connected to one MCU pin and one named supply rail. No traversal
// through transistors, modules, resistors or other unverified circuitry.
export function findGpioPolarityConflicts({ components, nets }) {
  const rails = new Map(classifyPowerNets(nets).map(rail => [rail.name, rail]));
  const netsByName = new Map(nets.map(net => [net.name, net]));
  const componentsById = new Map(components.map(component => [component.id, component]));
  const conflicts = [];
  for (const component of components) {
    const declared = activeLevelFromProperties(component.properties ?? {});
    if (!declared || component.pins.length !== 2) continue;
    const signalPins = component.pins.filter(pin => pin.net && !rails.has(pin.net));
    if (signalPins.length !== 1) continue;
    const signal = signalPins[0];
    const other = component.pins.find(pin => pin !== signal);
    const rail = rails.get(other.net);
    const net = netsByName.get(signal.net);
    if (!rail || !net || findMcuPins(net, componentsById).length !== 1) continue;
    let expected = null;
    let rule = null;
    if (component.role === 'led') {
      if (/^(A|ANODE)$/i.test(signal.pinName) && /^(K|CATHODE)$/i.test(other.pinName) && rail.category === 'ground') {
        expected = 'high'; rule = 'led-cathode-ground';
      } else if (/^(K|CATHODE)$/i.test(signal.pinName) && /^(A|ANODE)$/i.test(other.pinName) && rail.category === 'positive') {
        expected = 'low'; rule = 'led-anode-supply';
      }
    } else if (component.role === 'button' && /^SW_Push$/i.test(component.device ?? '')) {
      // SW_Push describes a normally-open momentary contact. Other switch
      // symbols may be NC or modules; their pressed polarity is not inferred.
      expected = rail.category === 'ground' ? 'low' : rail.category === 'positive' ? 'high' : null;
      rule = 'normally-open-button-to-rail';
    }
    if (!expected || expected === declared) continue;
    conflicts.push({
      severity: 'error', code: 'GPIO_ACTIVE_LEVEL_CONFLICT',
      message: `${component.designator ?? component.id}: declared active level ${declared} conflicts with direct wiring (${expected})`,
      componentId: component.id, designator: component.designator,
      net: signal.net, declaredActiveLevel: declared, expectedActiveLevel: expected,
      evidence: {
        rule, properties: component.properties,
        signalPin: { ...signal }, railPin: { ...other },
        rail: { name: rail.name, category: rail.category },
        mcuPins: findMcuPins(net, componentsById),
      },
    });
  }
  return conflicts;
}

export function inferBoardSemantics({
  components,
  nets,
  diagnostics,
}) {
  const enrichedComponents = components.map((component) => {
    const inferred = componentRole(component);
    return {
      ...component,
      role: inferred.role,
      roleConfidence: inferred.confidence,
      roleEvidence: inferred.evidence,
    };
  });
  const componentsById = new Map(
    enrichedComponents.map((component) => [component.id, component]),
  );

  if (
    enrichedComponents.length > 0 &&
    !enrichedComponents.some((component) => component.role === "mcu")
  ) {
    diagnostics.push({
      severity: "warning",
      code: "NO_MCU_DETECTED",
      message: "No MCU could be identified from the component device names",
    });
  }

  const buses = inferI2cBuses(
    enrichedComponents,
    nets,
    componentsById,
    diagnostics,
  );
  const gpio = inferGpio(
    enrichedComponents,
    nets,
    componentsById,
    diagnostics,
  );
  const powerRails = classifyPowerNets(nets);
  const conflicts = findGpioPolarityConflicts({ components: enrichedComponents, nets });
  diagnostics.push(...conflicts);
  for (const signal of gpio) {
    if (conflicts.some(item => item.componentId === signal.componentId)) signal.confidence = 'low';
  }

  return {
    components: enrichedComponents,
    semantics: {
      buses,
      gpio,
      powerRails,
    },
  };
}
