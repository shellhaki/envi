import { expect, test } from "bun:test";
import { call, newProject, newUser, testDeps } from "./helpers";

test("session lifecycle, project-isolated requests and approved Vercel queueing", async () => {
  const deps = await testDeps();
  const user = await newUser(deps);
  const {project,env} = await newProject(deps,user);
  const other = await newProject(deps,user);
  const admin = (action:string, body:object) => call(deps,"/agents",{
    token:user.token, method:"POST",body:{action,org:user.orgId,...body}
  });
  const {id:agent,key}=(await admin("create",{name:"worker",projects:[{project:project.ID,runtime:true}]})).json;
  const session=crypto.randomUUID();
  const invoke = (action:string,body:object={})=>call(deps,"/agent/"+action,{
    method:"POST",token:key,headers:{"X-Envi-Session":session},body
  });
  expect((await invoke("heartbeat")).status).toBe(403);
  expect((await invoke("whoami")).status).toBe(200);
  expect((await invoke("heartbeat")).status).toBe(200);
  expect((await call(deps,"/agents",{token:user.token})).json.sessions[0].id).toBe(session);
  expect((await invoke("workflows",{environment:other.env.ID})).status).toBe(403);
  const body={environment:env.ID,reason:"Preview test"};
  expect((await invoke("deploy",body)).status).toBe(403);
  const cap={...body,capability:"github.token",resource:"BUILD"};
  const request=(await invoke("capability",cap)).json.request;
  expect(request).toBeTruthy();
  expect((await invoke("capability",cap)).json.request).toBe(request);
  expect((await admin("approve",{agent,request,project:other.project.ID})).status).toBe(400);
  expect((await admin("approve",{agent,request,project:project.ID})).status).toBe(200);
  expect((await invoke("workflows",body)).json.mint).toEqual([]);
  const install=await deps.db.one("INSERT INTO vercel_installations(org_id,installation_id) VALUES($1,$2) RETURNING id",[user.orgId,crypto.randomUUID()]);
  await deps.db.exec("INSERT INTO vercel_projects(installation_id,remote_project_id,project_id) VALUES($1,'demo',$2)",[install!.id,project.ID]);
  await deps.db.exec("INSERT INTO vercel_environments(project_id,environment_id,target,enabled,redeploy) VALUES($1,$2,'preview',true,true)",[project.ID,env.ID]);
  expect((await invoke("workflows",body)).json.vercel.target).toBe("preview");
  const deployment=(await invoke("deploy",body)).json.request;
  expect(deployment).toBeTruthy();
  const approve=()=>admin("approve",{agent,request:deployment,project:project.ID});
  await deps.db.exec("UPDATE vercel_environments SET redeploy=false WHERE environment_id=$1",[env.ID]);
  expect((await approve()).status).toBe(409);
  await deps.db.exec("UPDATE vercel_environments SET redeploy=true WHERE environment_id=$1",[env.ID]);
  expect((await approve()).status).toBe(200);
  expect((await approve()).status).toBe(400);
  expect((await deps.db.one("SELECT needs_redeploy FROM vercel_environments WHERE environment_id=$1",[env.ID]))?.needs_redeploy).toBe(true);
  expect((await invoke("task_result",{...body,task:"build",result:"completed"})).status).toBe(200);
  const second = crypto.randomUUID();
  const otherSession = () => call(deps,"/agent/whoami",{token:key,method:"POST",body:{},headers:{"X-Envi-Session":second}});
  expect((await otherSession()).status).toBe(200);
  expect((await admin("end_session",{agent,session:second})).status).toBe(200);
  expect((await otherSession()).status).toBe(403);
  expect((await invoke("heartbeat")).status).toBe(200);
  expect((await admin("suspend",{agent})).status).toBe(200);
  expect((await invoke("heartbeat")).status).toBe(403);
  await admin("resume",{agent});
  expect((await invoke("whoami")).status).toBe(403);
});
