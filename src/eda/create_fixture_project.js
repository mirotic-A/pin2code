const args = __CLI__.args ?? {
  friendlyName: "PIN2CODE Basic Fixture",
  projectName: "pin2code-fixture-basic",
  description: "PIN2CODE isolated fixture project",
};

if (!args.friendlyName || !args.projectName) {
  throw new Error("friendlyName and projectName are required");
}

const projectUuid = await eda.dmt_Project.createProject(
  args.friendlyName,
  args.projectName,
  undefined,
  undefined,
  args.description ?? "PIN2CODE isolated fixture project",
  "eprj3",
);

if (!projectUuid) {
  throw new Error("createProject returned no project UUID");
}

if (!(await eda.dmt_Project.waitForReady())) {
  throw new Error("project did not become ready");
}

const project = await eda.dmt_Project.getProjectInfo(projectUuid);

if (!project) {
  throw new Error("created project could not be read back");
}

return {
  projectUuid,
  project,
};
