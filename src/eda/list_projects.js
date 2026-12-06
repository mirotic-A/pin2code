const uuids = await eda.dmt_Project.getAllProjectsUuid();
const projects = [];

for (const uuid of uuids) {
  projects.push(await eda.dmt_Project.getProjectInfo(uuid));
}

return {
  uuids,
  projects,
  current: await eda.dmt_Project.getCurrentProjectInfo(),
};
