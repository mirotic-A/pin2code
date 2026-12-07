const terms = [
  "TP4056",
  "TLC555",
  "NE555",
  "USB Type-C 16P",
  "Type-C",
  "SS8050",
  "S8050",
  "LED_0603",
  "Res_0603",
  "CAP_0603",
  "Header 2P",
  "SW_Push",
];

const results = {};
for (const term of terms) {
  try {
    const items = await eda.lib_Device.search(
      term,
      undefined,
      undefined,
      undefined,
      5,
      1,
    );
    results[term] = items.map((item) => ({
      name: item.name,
      uuid: item.uuid,
      libraryUuid: item.libraryUuid,
      symbol: item.symbol,
      footprint: item.footprint,
      description: item.description,
    }));
  } catch (error) {
    results[term] = {
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

return results;
