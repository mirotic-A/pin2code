const projectId = "e1127fa34c07698bfa2cf049fe2854f450260bf6c8182f870ff4341006fc4733";
const schematicName = "Schematic1";
const pageName = "P1";
const outputDirectory =
  "C:/Users/32954/Documents/LCEDA-Pro/projects/PIN2CODE CLI Test 555 Breathing LED";

const renderResult = await eda.sch_Document.renderRegion({
  projectId,
  schematicName,
  pageName,
  region: {
    minX: 0,
    minY: 0,
    maxX: 1170,
    maxY: 825,
  },
  width: 1800,
  format: "png",
});
if (!renderResult.ok) {
  throw new Error(
    "renderRegion failed: " + JSON.stringify(renderResult.error),
  );
}
const imageSaved = await eda.sys_FileSystem.saveFileToFileSystem(
  `${outputDirectory}/555-schematic.png`,
  renderResult.value,
);

const netlistFile = await eda.sch_ManufactureData.getNetlistFile(
  "pin2code_555_test",
  "JLCEDA",
);
if (!netlistFile) throw new Error("netlist export failed");
const netlistSaved = await eda.sys_FileSystem.saveFileToFileSystem(
  `${outputDirectory}/555-netlist.json`,
  netlistFile,
);

return {
  imageSaved,
  netlistSaved,
  imageSize: renderResult.value.size,
  netlistSize: netlistFile.size,
};
