const results = await eda.lib_Device.search("Res_0603", undefined, undefined, undefined, 5, 1);

return results.map((item) => ({
  uuid: item.uuid,
  libraryUuid: item.libraryUuid,
  name: item.name,
  symbol: item.symbol,
  footprint: item.footprint,
  description: item.description,
  otherProperty: item.otherProperty,
}));
