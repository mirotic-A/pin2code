const projectUuid = await eda.dmt_Project.createProject(
  "PIN2CODE Fixture Probe A",
  "pin2code-fixture-probe-a",
  undefined,
  undefined,
  "PIN2CODE isolated fixture probe",
  "eprj3",
);

const project = projectUuid
  ? await eda.dmt_Project.getProjectInfo(projectUuid)
  : undefined;
const readyState = await eda.dmt_Project.getReadyState();
const allProjectUuids = await eda.dmt_Project.getAllProjectsUuid();

return {
  projectUuid,
  project,
  readyState,
  allProjectUuids,
};
