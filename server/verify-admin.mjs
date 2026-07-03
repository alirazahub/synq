/* One-off verification of the profile + admin endpoints. Run: node verify-admin.mjs */
const API = "http://localhost:4000";
let pass = 0, fail = 0;
const check = (name, ok, extra = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? ` — ${extra}` : ""}`);
  ok ? pass++ : fail++;
};

async function req(method, path, body, token) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

// 1. Ali (earliest acme.dev account) should be bootstrapped as superadmin on login
const ali = await req("POST", "/api/auth/login", { email: "ali@acme.dev", password: "password123" });
check("login works", ali.status === 200, `status ${ali.status}`);
check("ali is superadmin", ali.json.account?.role === "superadmin", `role=${ali.json.account?.role}`);
check("account has profile fields", "status" in (ali.json.account ?? {}) && "avatarUrl" in (ali.json.account ?? {}));
const aliTok = ali.json.token;

// 2. A regular member is not superadmin and is denied /api/admin/users
const sara = await req("POST", "/api/auth/login", { email: "sara@acme.dev", password: "password123" });
check("sara is member", sara.json.account?.role === "member", `role=${sara.json.account?.role}`);
const denied = await req("GET", "/api/admin/users", null, sara.json.token);
check("member denied admin list", denied.status === 403, `status ${denied.status}`);

// 3. Superadmin can list org users
const list = await req("GET", "/api/admin/users", null, aliTok);
check("admin can list users", list.status === 200 && Array.isArray(list.json.users), `count=${list.json.users?.length}`);
const saraRow = list.json.users?.find((u) => u.email === "sara@acme.dev");
check("list has role/disabled/online fields", !!saraRow && "disabled" in saraRow && "online" in saraRow);

// 4. Profile update: title + status + statusText
const patched = await req("PATCH", "/api/me", { title: "Founding Engineer", status: "busy", statusText: "Heads-down until 3pm" }, aliTok);
check("profile patch works", patched.status === 200 && patched.json.account?.title === "Founding Engineer" && patched.json.account?.status === "busy");
check("patch reissues token", typeof patched.json.token === "string");

// 5. Avatar must be an /uploads/ path
const badAvatar = await req("PATCH", "/api/me", { avatarUrl: "https://evil.example/x.png" }, aliTok);
check("external avatar url rejected", badAvatar.status === 400);

// 6. Admin: promote sara, then demote back
const saraId = sara.json.account.id;
const promo = await req("PATCH", `/api/admin/users/${saraId}`, { role: "superadmin" }, aliTok);
check("admin can promote", promo.status === 200 && promo.json.user?.role === "superadmin");
const demo = await req("PATCH", `/api/admin/users/${saraId}`, { role: "member" }, aliTok);
check("admin can demote", demo.status === 200 && demo.json.user?.role === "member");

// 7. Cannot demote/deactivate yourself
const selfDemote = await req("PATCH", `/api/admin/users/${ali.json.account.id}`, { role: "member" }, aliTok);
check("self-demote blocked", selfDemote.status === 400);

// 8. Deactivate sara -> login blocked -> reactivate
const off = await req("PATCH", `/api/admin/users/${saraId}`, { disabled: true }, aliTok);
check("deactivate works", off.status === 200 && off.json.user?.disabled === true);
const blockedLogin = await req("POST", "/api/auth/login", { email: "sara@acme.dev", password: "password123" });
check("disabled login blocked", blockedLogin.status === 403, `status ${blockedLogin.status}`);
const on = await req("PATCH", `/api/admin/users/${saraId}`, { disabled: false }, aliTok);
check("reactivate works", on.status === 200 && on.json.user?.disabled === false);

// 9. Password change: wrong current rejected, correct roundtrip works
const badPw = await req("POST", "/api/me/password", { currentPassword: "nope-nope", newPassword: "newpassword123" }, aliTok);
check("wrong current password rejected", badPw.status === 403);
const okPw = await req("POST", "/api/me/password", { currentPassword: "password123", newPassword: "newpassword123" }, aliTok);
check("password change works", okPw.status === 200);
const relog = await req("POST", "/api/auth/login", { email: "ali@acme.dev", password: "newpassword123" });
check("login with new password", relog.status === 200);
// restore
const restore = await req("POST", "/api/me/password", { currentPassword: "newpassword123", newPassword: "password123" }, relog.json.token);
check("password restored", restore.status === 200);

// 10. Cleanup ali profile bits we set
await req("PATCH", "/api/me", { title: "", status: "active", statusText: "" }, aliTok);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
