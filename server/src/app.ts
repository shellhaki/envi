import * as vercel from "./routes/vercel";
import * as connections from "./routes/connections";
import * as proxy from "./routes/proxy";
import * as minted from "./routes/minted";
import * as agents from "./routes/agents";
import { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";
import type { AppEnv } from "./deps";
import { announceChanges, canAnnounce, canManage, operator, signedIn } from "./middleware";
import * as account from "./routes/account";
import * as admin from "./routes/admin";
import * as auth from "./routes/auth";
import * as instance from "./routes/instance";
import * as keyRoutes from "./routes/keys";
import * as billing from "./routes/billing";
import * as projects from "./routes/projects";
import * as secrets from "./routes/secrets";
import * as sharing from "./routes/sharing";
import * as vault from "./routes/vault";
import * as vaultPortal from "./routes/vaultPortal";
import * as vaultLogins from "./routes/vaultLogins";
import * as vaultActivity from "./routes/vaultActivity";
import * as vaultPersonal from "./routes/vaultPersonal";
import * as personalShared from "./routes/vaultPersonalShared";
import * as vaultBusiness from "./routes/vaultBusiness";

// Every route, in one place. Handlers get their dependencies from c.env.deps.
export const app = new Hono<AppEnv>();

// No CORS headers on purpose: browsers reach the API only through the web app's server-side proxy, and
// the CLI isn't a browser, so a page on another origin can't read a reply.
app.use(secureHeaders());
app.use(announceChanges);

app.get("/health", (c) => c.json({ status: "ok" }));
app.get("/instance", instance.about);

app.get("/environments/:id/placeholders", signedIn, connections.pending);
app.post("/environments/:id/placeholders", signedIn, connections.fill);
app.get("/environments/:id/task-approvals", signedIn, connections.taskApprovals);
app.post("/environments/:id/task-approvals", signedIn, connections.decideTaskApproval);
app.get("/environments/:id/proxy", signedIn, proxy.listProxy);
app.post("/environments/:id/proxy", signedIn, proxy.manageProxy);
app.get("/environments/:id/minted", signedIn, minted.listMinted);
app.post("/environments/:id/minted", signedIn, minted.manageMinted);
app.get("/integrations/vercel", signedIn, vercel.dashboard);
app.post("/integrations/vercel", signedIn, vercel.manage);
app.get("/agents", signedIn, agents.dashboard);
app.post("/agents", signedIn, agents.manage);
app.post("/agent/:action", agents.invoke);

// Sign-in
app.post("/auth/start", auth.oldSignIn, auth.startLogin);
app.post("/auth/sign-up", auth.oldSignIn, auth.signUp);
app.post("/auth/sign-up/verify", auth.oldSignIn, auth.verifySignUp);
app.post("/auth/sign-up/totp", auth.oldSignIn, auth.confirmSignUpTotp);
app.post("/auth/request-otp", auth.oldSignIn, auth.requestLoginCode);
app.post("/auth/verify-otp", auth.oldSignIn, auth.verifyLoginCode);
app.post("/auth/verify-totp", auth.oldSignIn, auth.verifyLoginTotp);
app.post("/auth/password-login", auth.oldSignIn, auth.passwordLogin);
app.post("/auth/envi/start", auth.startEnviAuth);
app.post("/auth/envi/finish", auth.finishEnviAuth);
app.post("/auth/envi/step", auth.answerEnviAuth);
app.post("/auth/refresh", auth.refresh);
app.post("/auth/logout", auth.logout);
app.post("/auth/api-key", auth.exchangeApiKey);
app.post("/auth/password", instance.signIn);
app.post("/auth/github/start", auth.oldSignIn, auth.startGitHub);
app.post("/auth/github/callback", auth.oldSignIn, auth.finishGitHub);
app.post("/auth/password-setup", auth.oldSignIn, auth.openPasswordLink);
app.post("/auth/password-setup/new-link", auth.oldSignIn, auth.newPasswordLink);
app.post("/auth/recover/start", auth.oldSignIn, auth.startRecovery);
app.post("/auth/recover", auth.oldSignIn, auth.recover);

// CLI sign-in through the browser
app.post("/auth/device/code", auth.startDevice);
app.post("/auth/device/token", auth.finishDevice);
app.post("/auth/device/approve", signedIn, auth.approveDevice);
app.post("/auth/device/deny", signedIn, auth.denyDevice);

// Account and API keys
app.get("/me", signedIn, account.me);
app.get("/me/salt", signedIn, account.mySalt);
app.post("/me/api-keys", signedIn, account.createApiKey);
app.get("/me/api-keys", signedIn, account.listApiKeys);
app.delete("/me/api-keys/:id", signedIn, account.revokeApiKey);
app.post("/me/onboarded", signedIn, account.completeOnboarding);
app.post("/me/password", signedIn, auth.oldSignIn, (c) => (c.env.deps.users ? instance.changePassword(c) : auth.setAccountPassword(c)));
app.post("/me/recovery-key", signedIn, account.replaceRecoveryKey);
app.post("/me/totp/start", signedIn, account.startTotp);
app.post("/me/totp/confirm", signedIn, account.confirmTotp);
app.post("/me/totp/disable", signedIn, account.disableTotp);
app.put("/me/agent-tasks", signedIn, account.agentTasks);
app.put("/me/security", signedIn, account.updateSecurity);
app.put("/me/username", signedIn, account.setUsername);
app.put("/me/picture", signedIn, account.setPicture);
app.delete("/me/picture", signedIn, account.removePicture);

// Vault personal workspace
app.get("/vault/personal/items", signedIn, vault.vaultOwner, vaultPersonal.list);
app.post("/vault/personal/items", signedIn, vault.vaultOwner, vaultPersonal.create);
app.get("/vault/personal/items/:id", signedIn, vault.vaultOwner, vaultPersonal.detail);
app.post("/vault/personal/items/:id/reveal", signedIn, vault.vaultOwner, vaultPersonal.reveal);
app.delete("/vault/personal/items/:id", signedIn, vault.vaultOwner, vaultPersonal.remove);
app.get("/vault/personal/shared", signedIn, vault.vaultOwner, personalShared.list);
app.post("/vault/personal/shared", signedIn, vault.vaultOwner, personalShared.create);
app.get("/vault/personal/shared/:id", signedIn, vault.vaultOwner, personalShared.detail);
app.post("/vault/personal/shared/:id/invites", signedIn, vault.vaultOwner, personalShared.invite);
app.post("/vault/personal/shared/:id/accept", signedIn, vault.vaultOwner, personalShared.accept);
app.delete("/vault/personal/shared/:id/invites/:invite", signedIn, vault.vaultOwner, personalShared.revoke);
app.post("/vault/personal/shared/:id/items", signedIn, vault.vaultOwner, personalShared.shareItem);
app.get("/vault/personal/shared/:id/items/:item", signedIn, vault.vaultOwner, personalShared.item);
app.post("/vault/personal/shared/:id/items/:item/reveal", signedIn, vault.vaultOwner, personalShared.reveal);
app.delete("/vault/personal/shared/:id/items/:item", signedIn, vault.vaultOwner, personalShared.remove);

// Vault business workspace
app.get("/vault/business/companies", signedIn, vault.vaultOwner, vaultBusiness.list);
app.post("/vault/business/companies", signedIn, vault.vaultOwner, vaultBusiness.create);
app.get("/vault/business/companies/:company", signedIn, vault.vaultOwner, vaultBusiness.detail);
app.get("/vault/business/companies/:company/activity", signedIn, vault.vaultOwner, vaultBusiness.activity);
app.post("/vault/business/companies/:company/invites", signedIn, vault.vaultOwner, vaultBusiness.invitePerson);
app.get("/vault/business/companies/:company/invitation", signedIn, vault.vaultOwner, vaultBusiness.pendingInvite);
app.post("/vault/business/companies/:company/invites/accept", signedIn, vault.vaultOwner, vaultBusiness.acceptInvite);
app.delete("/vault/business/companies/:company/invites/:invite", signedIn, vault.vaultOwner, vaultBusiness.cancelInvite);
app.delete("/vault/business/companies/:company/people/:person", signedIn, vault.vaultOwner, vaultBusiness.removePerson);
app.post("/vault/business/companies/:company/groups", signedIn, vault.vaultOwner, vaultBusiness.addGroup);
app.put("/vault/business/companies/:company/groups/:group/people/:person", signedIn, vault.vaultOwner, vaultBusiness.groupPerson);
app.delete("/vault/business/companies/:company/groups/:group/people/:person", signedIn, vault.vaultOwner, vaultBusiness.groupPerson);
app.post("/vault/business/companies/:company/vaults", signedIn, vault.vaultOwner, vaultBusiness.addVault);
app.get("/vault/business/companies/:company/vaults/:vault", signedIn, vault.vaultOwner, vaultBusiness.readVault);
app.post("/vault/business/companies/:company/vaults/:vault/grants", signedIn, vault.vaultOwner, vaultBusiness.grant);
app.delete("/vault/business/companies/:company/vaults/:vault/grants/:grant", signedIn, vault.vaultOwner, vaultBusiness.revoke);
app.post("/vault/business/companies/:company/vaults/:vault/items", signedIn, vault.vaultOwner, vaultBusiness.addItem);
app.get("/vault/business/companies/:company/vaults/:vault/items/:item", signedIn, vault.vaultOwner, vaultBusiness.item);
app.post("/vault/business/companies/:company/vaults/:vault/items/:item/reveal", signedIn, vault.vaultOwner, vaultBusiness.reveal);
app.delete("/vault/business/companies/:company/vaults/:vault/items/:item", signedIn, vault.vaultOwner, vaultBusiness.item);

// Vault agency workspace
app.get("/vault/activity", signedIn, vault.vaultOwner, vaultActivity.list);
app.get("/vault/clients", signedIn, vault.vaultOwner, vault.list);
app.post("/vault/clients", signedIn, vault.vaultOwner, vault.createClient);
app.post("/vault/clients/:id/websites", signedIn, vault.vaultOwner, vault.createWebsite);
app.get("/vault/websites/:id", signedIn, vault.vaultOwner, vault.getWebsite);
app.put("/vault/websites/:id", signedIn, vault.vaultOwner, vault.updateWebsite);
app.post("/vault/websites/:id/publish", signedIn, vault.vaultOwner, vault.publishWebsite);
app.get("/vault/websites/:id/invites", signedIn, vault.vaultOwner, vaultPortal.listInvites);
app.post("/vault/websites/:id/invites", signedIn, vault.vaultOwner, vaultPortal.invite);
app.delete("/vault/websites/:id/invites/:invite", signedIn, vault.vaultOwner, vaultPortal.revoke);
app.post("/vault/portals/:id/code", vaultPortal.requestCode);
app.post("/vault/portals/:id/verify", vaultPortal.verify);
app.get("/vault/portals/:id", vaultPortal.read);
app.delete("/vault/portals/:id/session", vaultPortal.logout);
app.get("/vault/websites/:id/logins", signedIn, vault.vaultOwner, vaultLogins.list);
app.post("/vault/websites/:id/logins", signedIn, vault.vaultOwner, vaultLogins.create);
app.post("/vault/websites/:id/logins/:login/shares", signedIn, vault.vaultOwner, vaultLogins.share);
app.delete("/vault/websites/:id/logins/:login/shares/:invite", signedIn, vault.vaultOwner, vaultLogins.revoke);
app.post("/vault/portals/:id/logins/:login/code", vaultLogins.requestCode);
app.post("/vault/portals/:id/logins/:login/confirm", vaultLogins.confirm);

// Projects and environments
app.post("/projects", signedIn, projects.createProject);
app.get("/projects", signedIn, projects.listProjects);
app.patch("/projects/:id", signedIn, projects.updateProject);
app.delete("/projects/:id", signedIn, projects.deleteProject);
app.post("/projects/:id/environments", signedIn, projects.createEnvironment);
app.get("/projects/:id/environments", signedIn, projects.listEnvironments);
app.get("/projects/:id/keys", signedIn, projects.listKeys);
app.get("/projects/:id/audit-events", signedIn, account.projectAuditEvents);
app.get("/projects/:id/file-key", signedIn, projects.fileKey);
app.post("/projects/:id/file-key", signedIn, projects.createFileKey);
app.get("/projects/:id/live", signedIn, projects.live);
app.patch("/environments/:id", signedIn, projects.updateEnvironment);
app.delete("/environments/:id", signedIn, projects.deleteEnvironment);

// Secrets
app.get("/environments/:id/secrets", signedIn, secrets.getSecrets);
app.get("/environments/:id/secrets/snapshot", signedIn, secrets.getSnapshot);
app.get("/environments/:id/secrets/client-snapshot", signedIn, secrets.getClientSnapshot);
app.put("/environments/:id/secrets", signedIn, secrets.putSecrets);
app.put("/environments/:id/secrets/snapshot", signedIn, secrets.putSnapshot);
app.put("/environments/:id/secrets/client-snapshot", signedIn, secrets.putClientSnapshot);
app.post("/environments/:id/secrets/:key/rotate", signedIn, secrets.rotateSecret);
app.get("/environments/:id/rotations", signedIn, secrets.listRotations);
app.get("/environments/:id/secrets/:key/rotation", signedIn, secrets.getRotation);
app.put("/environments/:id/secrets/:key/rotation", signedIn, secrets.putRotation);
app.get("/environments/:id/key-recipients", signedIn, keyRoutes.keyRecipients);
app.post("/environments/:id/key-envelopes", signedIn, keyRoutes.keyEnvelopes);
app.delete("/environments/:id/secrets/:key", signedIn, secrets.deleteSecret);
app.get("/values", signedIn, secrets.getValues);

// Key-value store
app.get("/kv", signedIn, secrets.listKv);
app.put("/kv", signedIn, secrets.setKv);
app.delete("/kv", signedIn, secrets.deleteKv);

// Service tokens
app.post("/projects/:id/environments/:env/service-tokens", signedIn, sharing.createServiceToken);
app.delete("/service-tokens", signedIn, sharing.revokeServiceToken);

// Invitations and collaborators
app.get("/invitations/:token", sharing.previewInvitation);
app.post("/projects/:id/invitations", signedIn, sharing.createInvitation);
app.post("/invitations/accept", signedIn, sharing.acceptInvitation);
app.get("/projects/:id/collaborators", signedIn, sharing.listCollaborators);
app.post("/projects/:id/collaborators", signedIn, instance.grantAccess);
app.patch("/projects/:id/collaborators/:grantID", signedIn, sharing.updateCollaborator);
app.delete("/projects/:id/invitations/:invitationID", signedIn, sharing.revokeInvitation);
app.delete("/projects/:id/collaborators/:grantID", signedIn, sharing.removeCollaborator);
app.post("/projects/:id/access-requests", signedIn, sharing.requestAccess);
app.get("/access-requests", signedIn, sharing.listAccessRequests);
app.post("/access-requests/:requestID/approve", signedIn, sharing.approveAccessRequest);
app.post("/access-requests/:requestID/deny", signedIn, sharing.denyAccessRequest);

// A self-hosted instance's users (the users file)
app.get("/instance/users", signedIn, instance.instanceAdmin, instance.listUsers);
app.post("/instance/users", signedIn, instance.instanceAdmin, instance.addUser);
app.post("/instance/users/:id/password", signedIn, instance.instanceAdmin, instance.resetPassword);
app.delete("/instance/users/:id", signedIn, instance.instanceAdmin, instance.removeUser);

// Audit log
app.get("/orgs/:id/audit-events", signedIn, account.listAuditEvents);

// Billing (the caller's own organization)
app.get("/billing", signedIn, billing.overview);
app.post("/billing/invoices/:id/pay", signedIn, billing.payInvoice);
app.post("/billing/team", signedIn, billing.startTeam);
app.post("/webhooks/paystack", billing.webhook);

// Operators (answers 404 to everyone else)
app.get("/admin/whoami", signedIn, operator, admin.whoami);
app.get("/admin/stats", signedIn, operator, canManage, admin.stats);
app.post("/admin/expenses", signedIn, operator, canManage, admin.addExpense);
app.delete("/admin/expenses/:id", signedIn, operator, canManage, admin.deleteExpense);
app.get("/admin/operators", signedIn, operator, canManage, admin.listOperators);
app.post("/admin/operators", signedIn, operator, canManage, admin.addOperator);
app.delete("/admin/operators/:id", signedIn, operator, canManage, admin.removeOperator);
app.get("/admin/announcements", signedIn, operator, canAnnounce, admin.listAnnouncements);
app.post("/admin/announcements", signedIn, operator, canAnnounce, admin.sendAnnouncement);

app.notFound((c) => c.text("404 page not found", 404));

app.onError((err, c) => {
  console.error(`${c.req.method} ${c.req.path}: ${err.stack ?? err.message}`);
  return c.json({ code: "internal", error: "internal error" }, 500);
});
