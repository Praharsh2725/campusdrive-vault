import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  HardDrive,
  ShieldCheck,
  GitBranch,
  Link2,
  Loader2,
  AlertCircle,
} from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { apiRequest } from "../lib/api.js";

const DEMO_ACCOUNTS = [
  { label: "Evaluator Admin", sub: "Super Admin · CSE Dept", email: "evaluator@abes.ac.in" },
  { label: "Dept Admin", sub: "Admin · CSE Dept", email: "cse.admin@abes.ac.in" },
  { label: "Robotics Lead", sub: "Member · Robotics Club", email: "robotics@abes.ac.in" },
  { label: "Coding Viewer", sub: "Viewer · Coding Club", email: "coding@abes.ac.in" },
];

export function LoginPage() {
  const { login, register } = useAuth();
  const navigate = useNavigate();

  const [mode, setMode] = useState("login"); // login | register
  const [tenants, setTenants] = useState([]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [tenantId, setTenantId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    apiRequest("/api/auth/tenants", { auth: false })
      .then((data) => {
        setTenants(data.tenants || []);
        if (data.tenants?.[0]?.id) setTenantId(data.tenants[0].id);
      })
      .catch(() => {
        // Non-fatal on login screen
      });
  }, []);

  async function handleSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (mode === "login") {
        await login(email, password);
      } else {
        await register({ name, email, password, tenantId });
      }
      navigate("/", { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function fillDemo(demoEmail) {
    setMode("login");
    setError("");
    setEmail(demoEmail);
    setPassword("CampusDrive@2026");
  }

  return (
    <div className="auth-layout">
      <aside className="auth-editorial">
        <div className="brand-mark">
          <div className="brand-icon">
            <HardDrive size={17} />
          </div>
          <span>CampusDrive</span>
        </div>

        <div className="auth-hero">
          <h1>Multi-tenant cloud file storage built for ABES clubs &amp; departments.</h1>
          <p>
            Private object storage, row-locked storage quotas, immutable file versioning,
            and cryptographically hashed expiring share links—running on a stateless REST API.
          </p>

          <div className="auth-pillars">
            <div className="auth-pillar">
              <div className="auth-pillar-icon">
                <ShieldCheck size={15} />
              </div>
              <div>
                <div className="auth-pillar-title">Strict tenant isolation</div>
                <div className="auth-pillar-desc">
                  Every query, bucket path, and quota lock is scoped to one workspace.
                </div>
              </div>
            </div>

            <div className="auth-pillar">
              <div className="auth-pillar-icon">
                <GitBranch size={15} />
              </div>
              <div>
                <div className="auth-pillar-title">Non-destructive versioning</div>
                <div className="auth-pillar-desc">
                  Browser-verified SHA-256 checksums and zero-duplication rollback to any version.
                </div>
              </div>
            </div>

            <div className="auth-pillar">
              <div className="auth-pillar-icon">
                <Link2 size={15} />
              </div>
              <div>
                <div className="auth-pillar-title">Leak-proof expiring links</div>
                <div className="auth-pillar-desc">
                  One-time raw tokens, TTL expiry, download limits, passcodes, and instant revocation.
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="auth-footer-note">
          Fundamental Cloud Computing (25VA302) · Problem 3: SaaS File Vault
        </div>
      </aside>

      <main className="auth-form-pane">
        <div className="auth-card">
          <h2>{mode === "login" ? "Sign in to your vault" : "Create workspace account"}</h2>
          <p className="auth-card-sub">
            {mode === "login"
              ? "Access your club or department files securely."
              : "Join an ABES club or department workspace."}
          </p>

          <div className="segmented" style={{ width: "100%", marginBottom: 18 }}>
            <button
              type="button"
              className={`seg-btn ${mode === "login" ? "active" : ""}`}
              style={{ flex: 1 }}
              onClick={() => {
                setMode("login");
                setError("");
              }}
            >
              Sign in
            </button>
            <button
              type="button"
              className={`seg-btn ${mode === "register" ? "active" : ""}`}
              style={{ flex: 1 }}
              onClick={() => {
                setMode("register");
                setError("");
              }}
            >
              Register
            </button>
          </div>

          {error && (
            <div className="alert alert-error" role="alert" style={{ marginBottom: 14 }}>
              <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>{error}</span>
            </div>
          )}

          <form className="auth-form" onSubmit={handleSubmit}>
            {mode === "register" && (
              <>
                <div className="field">
                  <label htmlFor="auth-name">Full name</label>
                  <input
                    id="auth-name"
                    className="input"
                    required
                    placeholder="e.g., Ananya Sharma"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="auth-tenant">ABES club / department</label>
                  <select
                    id="auth-tenant"
                    className="select"
                    required
                    value={tenantId}
                    onChange={(e) => setTenantId(e.target.value)}
                  >
                    {tenants.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.type === "DEPARTMENT" ? "Department" : "Club"})
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}

            <div className="field">
              <label htmlFor="auth-email">Email address</label>
              <input
                id="auth-email"
                className="input"
                type="email"
                required
                autoComplete="email"
                placeholder="name@abes.ac.in"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            <div className="field">
              <label htmlFor="auth-password">Password</label>
              <input
                id="auth-password"
                className="input"
                type="password"
                required
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                placeholder={mode === "login" ? "Enter your password" : "Minimum 8 characters"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>

            <button type="submit" className="btn btn-primary" style={{ width: "100%", marginTop: 4 }} disabled={busy}>
              {busy ? <Loader2 size={15} className="spin" /> : null}
              {mode === "login" ? "Sign in" : "Create account"}
            </button>
          </form>

          <div className="demo-accounts">
            <div className="demo-accounts-title">Quick demo login (click to fill)</div>
            <div className="demo-grid">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  className="demo-btn"
                  onClick={() => fillDemo(acc.email)}
                >
                  <strong>{acc.label}</strong>
                  <span>{acc.sub}</span>
                </button>
              ))}
            </div>
            <p className="field-hint" style={{ marginTop: 8 }}>
              Seed password: <span className="mono">CampusDrive@2026</span>
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
