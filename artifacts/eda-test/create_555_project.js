const projectUuid = await eda.dmt_Project.createProject(
  "PIN2CODE CLI Test 555 Breathing LED",
  "pin2code-cli-555-test-20261207",
  undefined,
  undefined,
  "Official JLCEDA CLI exercise: Type-C charging, Li-ion battery and 555 breathing LED",
  "eprj3",
);

if (!projectUuid) {
  throw new Error("createProject returned no project UUID");
}

if (!(await eda.dmt_Project.openProject(projectUuid))) {
  throw new Error("created project could not be opened");
}

if (!(await eda.dmt_Project.waitForReady(projectUuid, 120000))) {
  throw new Error("created project did not become ready");
}

const boardName = await eda.dmt_Board.createBoard();
if (!boardName) {
  throw new Error("createBoard returned no board name");
}

if (!(await eda.dmt_Project.waitForReady(projectUuid, 120000))) {
  throw new Error("created board did not become ready");
}

return {
  projectUuid,
  boardName,
  project: await eda.dmt_Project.getCurrentProjectInfo(),
};
