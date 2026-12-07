const before = await eda.dmt_Board.getAllBoardsInfo();
const duplicateCount = before.filter((board) => board.name === "Board1").length;
let renamed = false;
let deleted = false;

if (duplicateCount === 2) {
  renamed = await eda.dmt_Board.modifyBoardName(
    "Board1",
    "555 Breathing LED",
  );
  if (!renamed) {
    throw new Error("failed to rename primary board");
  }
  if (!(await eda.dmt_Project.waitForReady())) {
    throw new Error("project did not become ready after rename");
  }
  deleted = await eda.dmt_Board.deleteBoard("Board1");
  if (!deleted) {
    throw new Error("failed to delete duplicate board");
  }
  if (!(await eda.dmt_Project.waitForReady())) {
    throw new Error("project did not become ready after board cleanup");
  }
}

return {
  before: before.map((board) => ({
    name: board.name,
    schematic: board.schematic?.name,
    page: board.schematic?.page?.[0]?.name,
    pcb: board.pcb?.name,
  })),
  renamed,
  deleted,
  after: (await eda.dmt_Board.getAllBoardsInfo()).map((board) => ({
    name: board.name,
    schematic: board.schematic?.name,
    schematicUuid: board.schematic?.uuid,
    page: board.schematic?.page?.[0]?.name,
    pageUuid: board.schematic?.page?.[0]?.uuid,
    pcb: board.pcb?.name,
    pcbUuid: board.pcb?.uuid,
  })),
};
