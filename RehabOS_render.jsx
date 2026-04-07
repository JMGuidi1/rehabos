import { useState, useEffect, useRef } from "react";

// ── Persistence ─────────────────────────────────────────────────────────────
const LS = {
  getUsers:    () => JSON.parse(localStorage.getItem("rehabos_users")    || "[]"),
  saveUsers:   (u) => localStorage.setItem("rehabos_users",    JSON.stringify(u)),
  getPatients: () => JSON.parse(localStorage.getItem("rehabos_patients") || "[]"),
  savePatients:(p) => localStorage.setItem("rehabos_patients", JSON.stringify(p)),
  getSession:  () => JSON.parse(localStorage.getItem("rehabos_session")  || "null"),
  saveSession: (u) => localStorage.setItem("rehabos_session",  JSON.stringify(u)),
  clearSession:()  => localStorage.removeItem("rehabos_session"),
};

function genCode(len = 6) {
  return Math.random().toString(36).slice(2, 2 + len).toUpperCase();
}

// ── Admin credentials (hardcoded, never stored in LS) ──────────────────────
const ADMIN = { email: "admin@rehabos.com", password: "RehabOS2026!", role: "admin", id: "admin", name: "Admin" };

// ── Auto-computed patient stats ────────────────────────────────────────────
function calcStreak(checkins) {
  if (!checkins?.length) return 0;
  const dates = new Set(checkins.map((c) => c.date));
  let streak = 0;
  const d = new Date();
  if (!dates.has(d.toISOString().split("T")[0])) d.setDate(d.getDate() - 1);
  while (dates.has(d.toISOString().split("T")[0])) {
    streak++;
    d.setDate(d.getDate() - 1);
  }
  return streak;
}

function calcTrend(checkins) {
  if (!checkins?.length || checkins.length < 3) return null;
  const sorted = [...checkins].sort((a, b) => a.date.localeCompare(b.date));
  const half = Math.max(1, Math.floor(sorted.length / 2));
  const early = sorted.slice(0, half).reduce((s, c) => s + c.painLevel, 0) / half;
  const recent = sorted.slice(-half).reduce((s, c) => s + c.painLevel, 0) / half;
  if (early === 0) return null;
  return Math.round(((early - recent) / early) * 100); // positive = improving
}

function calcCompliance(checkins, weeks, frequency) {
  if (!checkins?.length || !weeks) return null;
  const freq = frequency === "Daily" ? 7 : frequency === "3x/week" ? 3 : frequency === "2x/week" ? 2 : 5;
  const expected = Math.max(1, weeks * freq);
  return Math.min(100, Math.round((checkins.length / expected) * 100));
}

const COLORS = {
  bg: "#F7F6F2",
  surface: "#FFFFFF",
  surfaceAlt: "#F0EFE9",
  border: "#E2E0D8",
  sage: "#5C7A6B",
  sageDark: "#3D5C4E",
  sageLight: "#EAF0EC",
  sageAccent: "#8AB49A",
  text: "#1C1C1A",
  textMid: "#5A5A55",
  textMuted: "#9A9A93",
  pain0: "#5C7A6B",
  pain5: "#D4A843",
  pain10: "#C0493A",
  chartLine: "#5C7A6B",
  chartFill: "rgba(92,122,107,0.12)",
};

const globalStyle = `
  @import url('https://fonts.googleapis.com/css2?family=Lora:ital,wght@0,400;0,600;1,400&family=DM+Sans:wght@300;400;500;600&display=swap');
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
  body { background: ${COLORS.bg}; font-family: 'DM Sans', sans-serif; color: ${COLORS.text}; }
  button { cursor: pointer; font-family: 'DM Sans', sans-serif; }
  input, textarea, select { font-family: 'DM Sans', sans-serif; }
  @keyframes fadeUp { from { opacity:0; transform:translateY(16px);} to { opacity:1; transform:translateY(0);} }
  @keyframes fadeIn { from { opacity:0;} to { opacity:1;} }
  @keyframes spin { to { transform: rotate(360deg); } }
  .fade-up { animation: fadeUp 0.5s ease both; }
  .fade-in { animation: fadeIn 0.4s ease both; }
  input[type=range] { -webkit-appearance: none; appearance: none; height: 6px; border-radius: 4px; background: #E2E0D8; outline: none; }
  input[type=range]::-webkit-slider-thumb { -webkit-appearance: none; appearance: none; width: 22px; height: 22px; border-radius: 50%; background: ${COLORS.sage}; cursor: pointer; border: 3px solid white; box-shadow: 0 2px 8px rgba(0,0,0,0.15); }
  @media (max-width: 600px) { button { min-height: 44px; } input, textarea, select { font-size: 16px; } }
`;

function getPainColor(val) {
  if (val <= 3) return COLORS.pain0;
  if (val <= 6) return COLORS.pain5;
  return COLORS.pain10;
}

function getPainLabel(val) {
  if (val === 0) return "No pain";
  if (val <= 2) return "Minimal";
  if (val <= 4) return "Mild";
  if (val <= 6) return "Moderate";
  if (val <= 8) return "Severe";
  return "Worst possible";
}

function today() {
  return new Date().toISOString().split("T")[0];
}

function formatDate(d) {
  return new Date(d + "T12:00:00").toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

function MiniChart({ checkins }) {
  if (checkins.length < 2)
    return (
      <div
        style={{
          textAlign: "center",
          color: COLORS.textMuted,
          fontSize: 13,
          padding: "24px 0",
        }}
      >
        Log at least 2 sessions to see your progress chart
      </div>
    );

  const W = 560,
    H = 160,
    PAD = { top: 16, right: 16, bottom: 32, left: 36 };
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const sorted = [...checkins].sort((a, b) => a.date.localeCompare(b.date));
  const xScale = (i) => PAD.left + (i / (sorted.length - 1)) * innerW;
  const yScale = (v) => PAD.top + ((10 - v) / 10) * innerH;
  const points = sorted.map((c, i) => [xScale(i), yScale(c.painLevel)]);
  const linePath = points
    .map((p, i) => `${i === 0 ? "M" : "L"}${p[0]},${p[1]}`)
    .join(" ");
  const fillPath = `${linePath} L${points[points.length - 1][0]},${H - PAD.bottom} L${points[0][0]},${H - PAD.bottom} Z`;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto" }}>
      {[0, 2, 4, 6, 8, 10].map((v) => (
        <g key={v}>
          <line
            x1={PAD.left}
            y1={yScale(v)}
            x2={W - PAD.right}
            y2={yScale(v)}
            stroke={COLORS.border}
            strokeWidth={1}
            strokeDasharray={v === 0 ? "none" : "4,4"}
          />
          <text
            x={PAD.left - 8}
            y={yScale(v) + 4}
            textAnchor="end"
            fontSize={10}
            fill={COLORS.textMuted}
          >
            {v}
          </text>
        </g>
      ))}
      <path d={fillPath} fill={COLORS.chartFill} />
      <path
        d={linePath}
        fill="none"
        stroke={COLORS.chartLine}
        strokeWidth={2.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {sorted.map((c, i) => (
        <g key={i}>
          <circle
            cx={points[i][0]}
            cy={points[i][1]}
            r={5}
            fill={getPainColor(c.painLevel)}
            stroke="white"
            strokeWidth={2}
          />
          {(i === 0 || i === sorted.length - 1 || sorted.length <= 7) && (
            <text
              x={points[i][0]}
              y={H - PAD.bottom + 16}
              textAnchor="middle"
              fontSize={9}
              fill={COLORS.textMuted}
            >
              {formatDate(c.date)}
            </text>
          )}
        </g>
      ))}
    </svg>
  );
}

function Spinner() {
  return (
    <span
      style={{
        display: "inline-block",
        width: 16,
        height: 16,
        border: `2px solid ${COLORS.sageLight}`,
        borderTopColor: COLORS.sageDark,
        borderRadius: "50%",
        animation: "spin 0.8s linear infinite",
      }}
    />
  );
}

function TopBar({ label, onBack, userName, onLogout }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        marginBottom: 32,
        paddingBottom: 20,
        borderBottom: `1px solid ${COLORS.border}`,
      }}
    >
      <button
        onClick={onBack}
        style={{
          background: "none",
          border: "none",
          color: COLORS.textMid,
          fontSize: 20,
          cursor: "pointer",
          padding: "4px 8px",
          borderRadius: 8,
        }}
      >
        ←
      </button>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <div
          style={{
            width: 28,
            height: 28,
            borderRadius: 8,
            background: COLORS.sage,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 14,
            color: "white",
          }}
        >
          ✦
        </div>
        <span
          style={{ fontFamily: "Lora, serif", fontWeight: 600, fontSize: 16 }}
        >
          RehabOS
        </span>
      </div>
      <span style={{ marginLeft: "auto", fontSize: 14, color: COLORS.textMuted }}>
        {label}
      </span>
      {userName && (
        <span style={{ fontSize: 13, color: COLORS.textMid, fontWeight: 500 }}>
          {userName}
        </span>
      )}
      {onLogout && (
        <button
          onClick={onLogout}
          style={{
            background: "none",
            border: `1px solid ${COLORS.border}`,
            borderRadius: 7,
            padding: "5px 11px",
            fontSize: 12,
            color: COLORS.textMid,
            cursor: "pointer",
          }}
        >
          Log out
        </button>
      )}
    </div>
  );
}

function Section({ title, children }) {
  return (
    <div
      style={{
        background: COLORS.surface,
        borderRadius: 16,
        padding: "20px 22px",
        border: `1px solid ${COLORS.border}`,
        marginBottom: 16,
      }}
    >
      {title && (
        <h3
          style={{
            fontSize: 12,
            fontWeight: 600,
            letterSpacing: "0.07em",
            textTransform: "uppercase",
            color: COLORS.textMuted,
            marginBottom: 14,
          }}
        >
          {title}
        </h3>
      )}
      {children}
    </div>
  );
}

function FLabel({ children }) {
  return (
    <div
      style={{
        fontSize: 12,
        fontWeight: 600,
        color: COLORS.textMid,
        marginBottom: 6,
        marginTop: 12,
        letterSpacing: "0.03em",
      }}
    >
      {children}
    </div>
  );
}

function FInput({ style, ...props }) {
  return (
    <input
      {...props}
      style={{
        width: "100%",
        padding: "10px 12px",
        borderRadius: 8,
        border: `1px solid ${COLORS.border}`,
        background: COLORS.surface,
        fontSize: 14,
        color: COLORS.text,
        outline: "none",
        ...style,
      }}
      onFocus={(e) => (e.target.style.borderColor = COLORS.sage)}
      onBlur={(e) => (e.target.style.borderColor = COLORS.border)}
    />
  );
}

function FTextArea(props) {
  return (
    <textarea
      {...props}
      style={{
        width: "100%",
        padding: "10px 12px",
        borderRadius: 8,
        border: `1px solid ${COLORS.border}`,
        background: COLORS.surface,
        fontSize: 14,
        color: COLORS.text,
        outline: "none",
        resize: "vertical",
        lineHeight: 1.5,
      }}
      onFocus={(e) => (e.target.style.borderColor = COLORS.sage)}
      onBlur={(e) => (e.target.style.borderColor = COLORS.border)}
    />
  );
}

function Btn({ children, style, disabled, onClick }) {
  const [h, setH] = useState(false);
  return (
    <button
      disabled={disabled}
      onClick={onClick}
      onMouseEnter={() => setH(true)}
      onMouseLeave={() => setH(false)}
      style={{
        background: disabled
          ? COLORS.border
          : h
            ? COLORS.sageDark
            : COLORS.sage,
        color: "white",
        border: "none",
        borderRadius: 10,
        padding: "11px 20px",
        fontWeight: 600,
        fontSize: 14,
        cursor: disabled ? "not-allowed" : "pointer",
        transition: "all 0.15s",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        ...style,
      }}
    >
      {children}
    </button>
  );
}

function SmBtn({ children, variant = "ghost", style, disabled, onClick }) {
  const [h, setH] = useState(false);
  const v = {
    sage: {
      background: COLORS.sageLight,
      color: COLORS.sageDark,
      border: `1px solid ${COLORS.sageAccent}`,
    },
    ghost: {
      background: h ? COLORS.surfaceAlt : "transparent",
      color: COLORS.textMid,
      border: `1px solid ${COLORS.border}`,
    },
  };
  return (
    <button
      disabled={disabled}
      onClick={onClick}
      onMouseEnter={() => setH(true)}
      onMouseLeave={() => setH(false)}
      style={{
        ...v[variant],
        borderRadius: 8,
        padding: "7px 12px",
        fontSize: 13,
        fontWeight: 500,
        cursor: disabled ? "not-allowed" : "pointer",
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        transition: "all 0.15s",
        opacity: disabled ? 0.6 : 1,
        ...style,
      }}
    >
      {children}
    </button>
  );
}

function EmptyState({ icon, text }) {
  return (
    <div
      style={{
        textAlign: "center",
        padding: "48px 24px",
        color: COLORS.textMuted,
      }}
    >
      <div style={{ fontSize: 36, marginBottom: 12 }}>{icon}</div>
      <p style={{ fontSize: 14, lineHeight: 1.6 }}>{text}</p>
    </div>
  );
}

// ── Auth Screen ─────────────────────────────────────────────────────────────
function AuthScreen({ onAuth, onBack }) {
  const [role, setRole] = useState("pt");
  const isPT = role === "pt";
  const [tab, setTab] = useState("login");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [patientCode, setPatientCode] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  function submit() {
    setError("");
    setLoading(true);
    const users = LS.getUsers();
    const normalEmail = email.trim().toLowerCase();

    if (tab === "login") {
      // Admin shortcut
      if (normalEmail === ADMIN.email && password === ADMIN.password) {
        LS.saveSession(ADMIN);
        onAuth(ADMIN);
        setLoading(false);
        return;
      }
      const user = users.find((u) => u.email === normalEmail && u.role === role);
      if (!user) { setError("No account found with that email for this role."); setLoading(false); return; }
      if (user.password !== password) { setError("Incorrect password."); setLoading(false); return; }
      LS.saveSession(user);
      onAuth(user);
    } else {
      if (!firstName.trim()) { setError("Please enter your first name."); setLoading(false); return; }
      if (!lastName.trim()) { setError("Please enter your last name."); setLoading(false); return; }
      if (!normalEmail) { setError("Please enter your email."); setLoading(false); return; }
      if (password.length < 4) { setError("Password must be at least 4 characters."); setLoading(false); return; }
      if (users.find((u) => u.email === normalEmail)) {
        setError("An account with this email already exists."); setLoading(false); return;
      }

      let ptId = null;
      let linkedPatientCode = null;
      if (!isPT) {
        const code = patientCode.trim().toUpperCase();
        if (!code) { setError("Please enter the patient code your PT gave you."); setLoading(false); return; }
        const allPatients = LS.getPatients();
        const record = allPatients.find((p) => p.patientCode === code);
        if (!record) { setError("Patient code not found. Double-check with your PT."); setLoading(false); return; }
        ptId = record.ptId;
        linkedPatientCode = code;
      }

      const fullName = `${firstName.trim()} ${lastName.trim()}`;
      const user = {
        id: Date.now().toString(),
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        name: fullName,
        email: normalEmail,
        password,
        role,
        ptCode: isPT ? genCode() : null,
        patientCode: linkedPatientCode,
        ptId,
      };
      LS.saveUsers([...users, user]);
      LS.saveSession(user);
      onAuth(user);
    }
    setLoading(false);
  }

  const tabStyle = (active) => ({
    flex: 1, padding: "10px 0",
    background: active ? COLORS.sage : "transparent",
    color: active ? "white" : COLORS.textMid,
    border: "none", borderRadius: 8, fontWeight: 600, fontSize: 14,
    cursor: "pointer", transition: "all 0.15s",
  });

  return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 24, background: COLORS.bg }}>
      <div className="fade-up" style={{ width: "100%", maxWidth: 440 }}>
        <button onClick={onBack} style={{ background: "none", border: "none", color: COLORS.textMid, fontSize: 14, cursor: "pointer", marginBottom: 24, display: "flex", alignItems: "center", gap: 6 }}>
          ← Back to home
        </button>

        <div style={{ textAlign: "center", marginBottom: 24 }}>
          <div style={{ fontFamily: "Lora, serif", fontSize: 26, fontWeight: 600, marginBottom: 4 }}>Welcome to RehabOS</div>
          <div style={{ fontSize: 13, color: COLORS.textMuted }}>Sign in or create an account to continue</div>
        </div>

        {/* Role selector */}
        <div style={{ display: "flex", gap: 10, marginBottom: 20 }}>
          {[
            { r: "pt", icon: "🩺", label: "Physical Therapist", sub: "Manage patients & programs" },
            { r: "patient", icon: "🏃", label: "Patient", sub: "Access my recovery plan" },
          ].map(({ r, icon, label, sub }) => (
            <button key={r} onClick={() => { setRole(r); setError(""); }}
              style={{ flex: 1, padding: "14px 10px", borderRadius: 14, cursor: "pointer", textAlign: "center", transition: "all 0.15s",
                background: role === r ? COLORS.sageLight : COLORS.surface,
                border: `2px solid ${role === r ? COLORS.sage : COLORS.border}` }}>
              <div style={{ fontSize: 26, marginBottom: 4 }}>{icon}</div>
              <div style={{ fontWeight: 600, fontSize: 13, color: role === r ? COLORS.sageDark : COLORS.text }}>{label}</div>
              <div style={{ fontSize: 11, color: COLORS.textMuted, marginTop: 2 }}>{sub}</div>
            </button>
          ))}
        </div>

        <div style={{ background: COLORS.surfaceAlt, borderRadius: 10, padding: 4, display: "flex", marginBottom: 20 }}>
          <button style={tabStyle(tab === "login")} onClick={() => { setTab("login"); setError(""); }}>Log In</button>
          <button style={tabStyle(tab === "signup")} onClick={() => { setTab("signup"); setError(""); }}>Sign Up</button>
        </div>

        <div style={{ background: COLORS.surface, borderRadius: 16, padding: 24, border: `1px solid ${COLORS.border}` }}>
          {tab === "signup" && (
            <div style={{ display: "flex", gap: 10 }}>
              <div style={{ flex: 1 }}>
                <FLabel>First Name</FLabel>
                <FInput value={firstName} onChange={(e) => setFirstName(e.target.value)} placeholder="First" />
              </div>
              <div style={{ flex: 1 }}>
                <FLabel>Last Name</FLabel>
                <FInput value={lastName} onChange={(e) => setLastName(e.target.value)} placeholder="Last" />
              </div>
            </div>
          )}
          <FLabel>Email</FLabel>
          <FInput type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
          <FLabel>Password</FLabel>
          <FInput type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder={tab === "signup" ? "Min 4 characters" : "Your password"} />
          {tab === "signup" && !isPT && (
            <>
              <FLabel>Patient Code</FLabel>
              <FInput value={patientCode} onChange={(e) => setPatientCode(e.target.value)} placeholder="Enter the code your PT gave you" />
            </>
          )}
          {error && (
            <div style={{ marginTop: 12, padding: "10px 14px", background: "#FEE2E2", borderRadius: 8, color: "#991B1B", fontSize: 13 }}>
              {error}
            </div>
          )}
          <Btn onClick={submit} disabled={loading} style={{ width: "100%", marginTop: 18, padding: 13 }}>
            {loading ? <Spinner /> : tab === "login" ? "Log In" : "Create Account"}
          </Btn>
        </div>
      </div>
    </div>
  );
}

// ── API ────────────────────────────────────────────────────────────────────
async function callClaude(prompt, maxTokens = 1200) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": import.meta.env.VITE_ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true",
    },
    body: JSON.stringify({
      model: "claude-haiku-4-5-20251001",
      max_tokens: maxTokens,
      messages: [{ role: "user", content: prompt }],
    }),
  });
  const data = await res.json();
  if (data.error) throw new Error(data.error.message || JSON.stringify(data.error));
  const text = data.content?.find((b) => b.type === "text")?.text || "";
  if (!text) throw new Error("Empty response: " + JSON.stringify(data));
  return text;
}

function DemoBtn({ name, style = {} }) {
  if (!name) return null;
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(name + " physical therapy exercise how to")}`;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 4,
        fontSize: 12,
        color: COLORS.sage,
        fontWeight: 500,
        textDecoration: "none",
        padding: "3px 8px",
        borderRadius: 6,
        border: `1px solid ${COLORS.sageAccent}`,
        background: COLORS.sageLight,
        flexShrink: 0,
        ...style,
      }}
    >
      ▶ Demo
    </a>
  );
}

// ── Camera / Pose helpers ──────────────────────────────────────────────────
function calcAngle(a, b, c) {
  if (!a || !b || !c) return 0;
  const rad = Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(a.y - b.y, a.x - b.x);
  let deg = Math.abs(rad * (180 / Math.PI));
  if (deg > 180) deg = 360 - deg;
  return Math.round(deg);
}

async function loadMediaPipeScripts() {
  if (window.Pose) return;
  const scripts = [
    "https://cdn.jsdelivr.net/npm/@mediapipe/drawing_utils/drawing_utils.js",
    "https://cdn.jsdelivr.net/npm/@mediapipe/pose/pose.js",
  ];
  for (const src of scripts) {
    await new Promise((resolve, reject) => {
      if (document.querySelector(`script[src="${src}"]`)) { resolve(); return; }
      const s = document.createElement("script");
      s.src = src;
      s.crossOrigin = "anonymous";
      s.onload = resolve;
      s.onerror = () => reject(new Error(`Failed to load ${src}`));
      document.head.appendChild(s);
    });
  }
}

function getPrimaryAngle(exerciseName, a) {
  const n = (exerciseName || "").toLowerCase();
  if (n.includes("squat") || n.includes("lunge") || n.includes("knee") || n.includes("step"))
    return a.leftKnee ?? a.rightKnee ?? null;
  if (n.includes("curl") || n.includes("bicep") || n.includes("elbow") || n.includes("press"))
    return a.leftElbow ?? null;
  if (n.includes("shoulder") || n.includes("raise") || n.includes("arm"))
    return a.leftShoulder ?? null;
  if (n.includes("hip") || n.includes("bridge") || n.includes("glute"))
    return a.leftHip ?? null;
  return a.leftKnee ?? null;
}

function CameraAnalysis({ patient, onBack, onSaveSession }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const poseRef = useRef(null);
  const rafRef = useRef(null);
  const activeRef = useRef(false);
  const isRecordingRef = useRef(false);
  const maxAnglesRef = useRef({});
  const repTrackerRef = useRef({ lastAngle: null, halfReps: 0, direction: null, accumulated: 0 });

  const [status, setStatus] = useState("idle"); // idle|loading|active|denied|error
  const [angles, setAngles] = useState({});
  const [reps, setReps] = useState(0);
  const [symmetry, setSymmetry] = useState(null);
  const [isRecording, setIsRecording] = useState(false);
  const [sessionMaxAngles, setSessionMaxAngles] = useState({});
  const [feedback, setFeedback] = useState(null);
  const [loadingFeedback, setLoadingFeedback] = useState(false);
  const [sessionSaved, setSessionSaved] = useState(false);

  useEffect(() => { isRecordingRef.current = isRecording; }, [isRecording]);

  useEffect(() => {
    return () => {
      activeRef.current = false;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop());
      poseRef.current?.close?.();
    };
  }, []);

  async function startCamera() {
    setStatus("loading");
    try {
      await loadMediaPipeScripts();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
      });
      streamRef.current = stream;
      videoRef.current.srcObject = stream;
      await new Promise((r) => { videoRef.current.onloadedmetadata = r; });
      videoRef.current.play();

      const pose = new window.Pose({
        locateFile: (f) => `https://cdn.jsdelivr.net/npm/@mediapipe/pose/${f}`,
      });
      pose.setOptions({ modelComplexity: 1, smoothLandmarks: true, enableSegmentation: false, minDetectionConfidence: 0.5, minTrackingConfidence: 0.5 });
      pose.onResults(onResults);
      await pose.initialize();
      poseRef.current = pose;

      activeRef.current = true;
      setStatus("active");

      const loop = async () => {
        if (!activeRef.current) return;
        if (videoRef.current?.readyState >= 2) await poseRef.current.send({ image: videoRef.current });
        rafRef.current = requestAnimationFrame(loop);
      };
      rafRef.current = requestAnimationFrame(loop);
    } catch (err) {
      setStatus(err.name === "NotAllowedError" || err.name === "PermissionDeniedError" ? "denied" : "error");
    }
  }

  function stopCamera() {
    activeRef.current = false;
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop());
    setStatus("idle");
  }

  function onResults(results) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(results.image, 0, 0, W, H);

    if (!results.poseLandmarks) return;
    const lm = results.poseLandmarks;

    if (window.drawConnectors && window.POSE_CONNECTIONS) {
      window.drawConnectors(ctx, lm, window.POSE_CONNECTIONS, { color: "rgba(92,122,107,0.9)", lineWidth: 2 });
      window.drawLandmarks(ctx, lm, { color: "#8AB49A", lineWidth: 1, radius: 3, fillColor: "rgba(138,180,154,0.5)" });
    }

    const a = {
      leftElbow:     calcAngle(lm[11], lm[13], lm[15]),
      rightElbow:    calcAngle(lm[12], lm[14], lm[16]),
      leftShoulder:  calcAngle(lm[13], lm[11], lm[23]),
      rightShoulder: calcAngle(lm[14], lm[12], lm[24]),
      leftKnee:      calcAngle(lm[23], lm[25], lm[27]),
      rightKnee:     calcAngle(lm[24], lm[26], lm[28]),
      leftHip:       calcAngle(lm[11], lm[23], lm[25]),
      rightHip:      calcAngle(lm[12], lm[24], lm[26]),
    };
    setAngles(a);

    // Angle overlay text on canvas
    ctx.font = "bold 13px sans-serif";
    ctx.lineWidth = 3;
    for (const [lmIdx, label] of [[25, a.leftKnee], [26, a.rightKnee], [13, a.leftElbow], [14, a.rightElbow]]) {
      if (!label || !lm[lmIdx]) continue;
      const x = lm[lmIdx].x * W, y = lm[lmIdx].y * H;
      ctx.strokeStyle = "rgba(0,0,0,0.6)";
      ctx.strokeText(`${label}°`, x + 8, y - 4);
      ctx.fillStyle = "#fff";
      ctx.fillText(`${label}°`, x + 8, y - 4);
    }

    if (isRecordingRef.current) {
      for (const [k, v] of Object.entries(a)) {
        maxAnglesRef.current[k] = Math.max(maxAnglesRef.current[k] || 0, v);
      }
      const primary = getPrimaryAngle(patient?.exercises?.[0]?.name, a);
      if (primary !== null) trackRep(primary);

      // Symmetry
      const pairs = [["leftElbow","rightElbow"],["leftKnee","rightKnee"],["leftShoulder","rightShoulder"],["leftHip","rightHip"]];
      let total = 0, count = 0;
      for (const [l, r] of pairs) {
        if (a[l] && a[r] && a[l] + a[r] > 0) {
          total += Math.max(0, 1 - Math.abs(a[l] - a[r]) / ((a[l] + a[r]) / 2));
          count++;
        }
      }
      if (lm[11] && lm[12]) { total += Math.max(0, 1 - Math.abs(lm[11].y - lm[12].y) * 10); count++; }
      if (count > 0) setSymmetry(Math.round((total / count) * 100));
    }
  }

  function trackRep(angle) {
    const t = repTrackerRef.current;
    if (t.lastAngle === null) { t.lastAngle = angle; return; }
    const delta = angle - t.lastAngle;
    t.lastAngle = angle;
    if (Math.abs(delta) < 1.5) return;
    const dir = delta > 0 ? "up" : "down";
    if (dir === t.direction) {
      t.accumulated += Math.abs(delta);
    } else {
      if (t.accumulated > 25) {
        t.halfReps++;
        if (t.halfReps % 2 === 0) setReps((r) => r + 1);
      }
      t.direction = dir;
      t.accumulated = Math.abs(delta);
    }
  }

  function startRecording() {
    maxAnglesRef.current = {};
    repTrackerRef.current = { lastAngle: null, halfReps: 0, direction: null, accumulated: 0 };
    setReps(0);
    setSymmetry(null);
    setSessionMaxAngles({});
    setSessionSaved(false);
    setIsRecording(true);
  }

  function stopRecording() {
    setIsRecording(false);
    setSessionMaxAngles({ ...maxAnglesRef.current });
  }

  async function getAIFeedback() {
    if (!canvasRef.current) return;
    setLoadingFeedback(true);
    setFeedback(null);
    try {
      const base64 = canvasRef.current.toDataURL("image/jpeg", 0.75).split(",")[1];
      const exName = patient?.exercises?.[0]?.name || "the exercise";
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": import.meta.env.VITE_ANTHROPIC_API_KEY,
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true",
        },
        body: JSON.stringify({
          model: "claude-haiku-4-5-20251001",
          max_tokens: 200,
          messages: [{
            role: "user",
            content: [
              { type: "image", source: { type: "base64", media_type: "image/jpeg", data: base64 } },
              { type: "text", text: `You are a physical therapy assistant. The patient is doing "${exName}". Analyze their posture and movement in this image. Give 2-3 specific, encouraging observations about alignment, compensation patterns, or form. Under 60 words.` },
            ],
          }],
        }),
      });
      const data = await res.json();
      if (data.error) throw new Error(data.error.message);
      setFeedback(data.content?.find((b) => b.type === "text")?.text || "No feedback returned.");
    } catch (err) {
      setFeedback("Could not get AI feedback: " + err.message);
    }
    setLoadingFeedback(false);
  }

  function saveSession() {
    onSaveSession({ date: new Date().toISOString(), maxAngles: { ...maxAnglesRef.current }, reps, symmetry });
    setSessionSaved(true);
  }

  const angleLabels = [
    { key: "leftKnee", label: "Left Knee" }, { key: "rightKnee", label: "Right Knee" },
    { key: "leftElbow", label: "Left Elbow" }, { key: "rightElbow", label: "Right Elbow" },
    { key: "leftShoulder", label: "Left Shoulder" }, { key: "rightShoulder", label: "Right Shoulder" },
    { key: "leftHip", label: "Left Hip" }, { key: "rightHip", label: "Right Hip" },
  ];

  return (
    <div style={{ maxWidth: 680, margin: "0 auto", padding: "20px 20px 40px" }}>
      <TopBar label="Movement Analysis" onBack={() => { stopCamera(); onBack(); }} />

      {/* Camera canvas */}
      <div style={{ position: "relative", borderRadius: 16, overflow: "hidden", background: "#111", aspectRatio: "4/3", marginBottom: 16 }}>
        <video ref={videoRef} style={{ display: "none" }} playsInline muted />
        <canvas ref={canvasRef} width={640} height={480} style={{ width: "100%", height: "auto", display: "block" }} />

        {status === "idle" && (
          <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 14, background: "#1a2820" }}>
            <div style={{ fontSize: 52 }}>📷</div>
            <div style={{ color: "#fff", fontFamily: "Lora, serif", fontSize: 20, fontWeight: 600 }}>Movement Analysis</div>
            <div style={{ color: "rgba(255,255,255,0.6)", fontSize: 13, textAlign: "center", padding: "0 32px", lineHeight: 1.5 }}>
              Live pose detection · Rep counting · Range of motion
            </div>
            <Btn onClick={startCamera} style={{ marginTop: 4 }}>Enable Camera</Btn>
          </div>
        )}
        {status === "loading" && (
          <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 14, background: "#1a2820" }}>
            <Spinner />
            <div style={{ color: "rgba(255,255,255,0.8)", fontSize: 14 }}>Loading pose model…</div>
          </div>
        )}
        {status === "denied" && (
          <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 10, padding: 28, background: "#1a2820" }}>
            <div style={{ fontSize: 36 }}>🚫</div>
            <div style={{ color: "#fff", fontWeight: 600 }}>Camera Access Denied</div>
            <div style={{ color: "rgba(255,255,255,0.6)", fontSize: 13, textAlign: "center" }}>
              Allow camera access in your browser settings, then tap retry.
            </div>
            <SmBtn onClick={startCamera} style={{ background: "rgba(255,255,255,0.15)", color: "#fff", border: "none" }}>Retry</SmBtn>
          </div>
        )}
        {status === "error" && (
          <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 10, background: "#1a2820" }}>
            <div style={{ fontSize: 36 }}>⚠️</div>
            <div style={{ color: "#fff", fontWeight: 600 }}>Camera unavailable</div>
            <SmBtn onClick={startCamera} style={{ background: "rgba(255,255,255,0.15)", color: "#fff", border: "none" }}>Retry</SmBtn>
          </div>
        )}

        {status === "active" && isRecording && (
          <div style={{ position: "absolute", top: 12, left: 12, background: "rgba(192,73,58,0.9)", borderRadius: 20, padding: "4px 12px", display: "flex", alignItems: "center", gap: 6 }}>
            <div style={{ width: 8, height: 8, borderRadius: "50%", background: "#fff", animation: "fadeIn 0.8s infinite alternate" }} />
            <span style={{ color: "#fff", fontSize: 12, fontWeight: 600 }}>REC</span>
          </div>
        )}
        {status === "active" && isRecording && (
          <div style={{ position: "absolute", top: 12, right: 12, background: "rgba(0,0,0,0.65)", borderRadius: 12, padding: "8px 14px", textAlign: "center" }}>
            <div style={{ color: COLORS.sageAccent, fontSize: 10, fontWeight: 600, letterSpacing: "0.08em" }}>REPS</div>
            <div style={{ color: "#fff", fontSize: 28, fontWeight: 700, lineHeight: 1 }}>{reps}</div>
          </div>
        )}
      </div>

      {/* Controls */}
      {status === "active" && (
        <div style={{ display: "flex", gap: 10, marginBottom: 16 }}>
          {!isRecording
            ? <Btn onClick={startRecording} style={{ flex: 1 }}>▶ Start Recording</Btn>
            : <Btn onClick={stopRecording} style={{ flex: 1, background: COLORS.pain10 }}>■ Stop Recording</Btn>
          }
          <SmBtn onClick={stopCamera}>Stop Camera</SmBtn>
        </div>
      )}

      {/* Live angles */}
      {status === "active" && Object.keys(angles).length > 0 && (
        <Section title="Live Joint Angles">
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            {angleLabels.map(({ key, label }) => (
              <div key={key} style={{ background: COLORS.surfaceAlt, borderRadius: 10, padding: "10px 14px", border: `1px solid ${COLORS.border}`, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: 12, color: COLORS.textMid }}>{label}</span>
                <span style={{ fontFamily: "Lora, serif", fontWeight: 600, fontSize: 18, color: COLORS.sageDark }}>
                  {angles[key] !== undefined ? `${angles[key]}°` : "—"}
                </span>
              </div>
            ))}
          </div>
        </Section>
      )}

      {/* Symmetry */}
      {symmetry !== null && (
        <Section title="Symmetry Score">
          <div style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 6 }}>
            <div style={{ flex: 1, height: 12, borderRadius: 6, background: COLORS.border, overflow: "hidden" }}>
              <div style={{ height: "100%", width: `${symmetry}%`, background: symmetry > 80 ? COLORS.sage : symmetry > 60 ? COLORS.pain5 : COLORS.pain10, borderRadius: 6, transition: "width 0.3s" }} />
            </div>
            <span style={{ fontFamily: "Lora, serif", fontWeight: 700, fontSize: 22, color: symmetry > 80 ? COLORS.sage : COLORS.pain10, minWidth: 52 }}>{symmetry}%</span>
          </div>
          <div style={{ fontSize: 12, color: COLORS.textMuted }}>
            {symmetry > 85 ? "Excellent left–right symmetry" : symmetry > 70 ? "Good symmetry — minor imbalance detected" : "Asymmetry detected — focus on the weaker side"}
          </div>
        </Section>
      )}

      {/* ROM after recording */}
      {!isRecording && Object.keys(sessionMaxAngles).length > 0 && (
        <Section title="Range of Motion — Session Max">
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 14 }}>
            {angleLabels.map(({ key, label }) => sessionMaxAngles[key] ? (
              <div key={key} style={{ background: COLORS.sageLight, borderRadius: 10, padding: "10px 14px", border: `1px solid ${COLORS.border}` }}>
                <div style={{ fontSize: 11, color: COLORS.textMuted, textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 2 }}>{label}</div>
                <div style={{ fontFamily: "Lora, serif", fontWeight: 600, fontSize: 22, color: COLORS.sageDark }}>{sessionMaxAngles[key]}°</div>
              </div>
            ) : null)}
          </div>
          {!sessionSaved
            ? <Btn onClick={saveSession} style={{ width: "100%" }}>Save Session Data</Btn>
            : <div style={{ textAlign: "center", color: COLORS.sage, fontWeight: 600, padding: 8 }}>✓ Session saved</div>
          }
        </Section>
      )}

      {/* AI Feedback */}
      {status === "active" && (
        <Section title="AI Movement Feedback">
          <Btn onClick={getAIFeedback} disabled={loadingFeedback} style={{ width: "100%", marginBottom: feedback ? 12 : 0 }}>
            {loadingFeedback ? <><Spinner /> &nbsp;Analyzing frame…</> : "✦ Get AI Feedback"}
          </Btn>
          {feedback && (
            <div style={{ background: COLORS.sageLight, borderRadius: 12, padding: "14px 16px", border: `1px solid ${COLORS.sageAccent}`, fontSize: 14, lineHeight: 1.6, color: COLORS.text }}>
              {feedback}
            </div>
          )}
        </Section>
      )}
    </div>
  );
}

// ── Main App ───────────────────────────────────────────────────────────────
export default function RehabOS() {
  const [currentUser, setCurrentUser] = useState(() => LS.getSession());
  const [patients, setPatients] = useState(() => LS.getPatients());
  const [mode, setMode] = useState(() => {
    const u = LS.getSession();
    if (!u) return "home";
    if (u.role === "admin") return "admin";
    return u.role === "pt" ? "pt" : "patient";
  });

  useEffect(() => { LS.savePatients(patients); }, [patients]);

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);

  function onAuth(user) {
    setCurrentUser(user);
    if (user.role === "admin") setMode("admin");
    else setMode(user.role === "pt" ? "pt" : "patient");
  }

  function logout() {
    LS.clearSession();
    setCurrentUser(null);
    setMode("home");
  }

  return (
    <>
      <style>{globalStyle}</style>
      <div style={{ minHeight: "100vh", background: COLORS.bg }}>
        {mode === "home" && <LandingPage setMode={setMode} />}
        {mode === "auth" && <AuthScreen onAuth={onAuth} onBack={() => setMode("home")} />}
        {/* legacy routes kept for session compatibility */}
        {mode === "auth-pt" && <AuthScreen onAuth={onAuth} onBack={() => setMode("home")} />}
        {mode === "auth-patient" && <AuthScreen onAuth={onAuth} onBack={() => setMode("home")} />}
        {mode === "admin" && currentUser && (
          <AdminView patients={patients} setPatients={setPatients} onLogout={logout} />
        )}
        {mode === "pt" && currentUser && (
          <PTView
            patients={patients}
            setPatients={setPatients}
            currentUser={currentUser}
            onLogout={logout}
          />
        )}
        {mode === "patient" && currentUser && (
          <PatientView
            patients={patients}
            setPatients={setPatients}
            currentUser={currentUser}
            onLogout={logout}
          />
        )}
      </div>
    </>
  );
}

// ── Admin Dashboard ────────────────────────────────────────────────────────
function AdminView({ patients, setPatients, onLogout }) {
  const [view, setView] = useState("overview"); // overview | pt-detail
  const [selectedPtId, setSelectedPtId] = useState(null);
  const users = LS.getUsers();
  const pts = users.filter((u) => u.role === "pt");
  const totalCheckins = patients.reduce((s, p) => s + (p.checkins?.length || 0), 0);
  const todayStr = today();
  const activeToday = patients.filter((p) => p.checkins?.some((c) => c.date === todayStr)).length;

  const statCard = (icon, label, value, sub, color = COLORS.text) => (
    <div style={{ flex: 1, minWidth: 130, background: COLORS.surface, borderRadius: 14, padding: "18px 20px", border: `1px solid ${COLORS.border}` }}>
      <div style={{ fontSize: 22, marginBottom: 6 }}>{icon}</div>
      <div style={{ fontFamily: "Lora, serif", fontSize: 28, fontWeight: 700, color, lineHeight: 1 }}>{value}</div>
      <div style={{ fontSize: 12, fontWeight: 600, color: COLORS.textMid, marginTop: 4 }}>{label}</div>
      {sub && <div style={{ fontSize: 11, color: COLORS.textMuted, marginTop: 2 }}>{sub}</div>}
    </div>
  );

  if (view === "pt-detail") {
    const pt = pts.find((p) => p.id === selectedPtId);
    const ptPatients = patients.filter((p) => p.ptId === selectedPtId);
    return (
      <div style={{ maxWidth: 800, margin: "0 auto", padding: "32px 20px" }}>
        <TopBar label={`Admin › ${pt?.name || "PT"}`} onBack={() => setView("overview")} userName="Admin" onLogout={onLogout} />
        <div className="fade-up">
          <div style={{ marginBottom: 20, display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ width: 48, height: 48, borderRadius: "50%", background: COLORS.sageLight, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "Lora,serif", fontSize: 20, fontWeight: 700, color: COLORS.sage }}>
              {pt?.name?.[0] || "?"}
            </div>
            <div>
              <div style={{ fontWeight: 700, fontSize: 18 }}>{pt?.name}</div>
              <div style={{ fontSize: 13, color: COLORS.textMuted }}>{pt?.email}</div>
            </div>
          </div>
          <div style={{ display: "flex", gap: 10, marginBottom: 24, flexWrap: "wrap" }}>
            {statCard("👥", "Patients", ptPatients.length, null, COLORS.sage)}
            {statCard("📋", "Total Programs", ptPatients.length, null, COLORS.text)}
            {statCard("✅", "Total Check-ins", ptPatients.reduce((s, p) => s + (p.checkins?.length || 0), 0), null, COLORS.text)}
          </div>
          {ptPatients.length === 0 ? (
            <EmptyState icon="🩺" text="This PT has no patients yet." />
          ) : (
            <Section title="Patients">
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {ptPatients.map((p) => {
                  const streak = calcStreak(p.checkins);
                  const trend = calcTrend(p.checkins);
                  return (
                    <div key={p.id} style={{ background: COLORS.surfaceAlt, borderRadius: 12, padding: "14px 18px", border: `1px solid ${COLORS.border}`, display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                      <div>
                        <div style={{ fontWeight: 600 }}>{p.name}</div>
                        <div style={{ fontSize: 12, color: COLORS.textMuted }}>{p.condition} · Code: <span style={{ fontFamily: "monospace", fontWeight: 700 }}>{p.patientCode}</span></div>
                      </div>
                      <div style={{ display: "flex", gap: 12, fontSize: 12, color: COLORS.textMid }}>
                        <span>📋 {p.checkins?.length || 0} sessions</span>
                        {streak > 0 && <span>🔥 {streak}-day streak</span>}
                        {trend !== null && <span style={{ color: trend > 0 ? COLORS.sage : COLORS.pain10 }}>{trend > 0 ? `↓ ${trend}%` : `↑ ${Math.abs(trend)}%`} pain</span>}
                        <SmBtn onClick={() => { if (window.confirm(`Delete patient "${p.name}"?`)) setPatients((prev) => prev.filter((x) => x.id !== p.id)); }} style={{ color: COLORS.pain10, border: `1px solid ${COLORS.pain10}`, background: "none" }}>Delete</SmBtn>
                      </div>
                    </div>
                  );
                })}
              </div>
            </Section>
          )}
        </div>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: 860, margin: "0 auto", padding: "32px 20px" }}>
      <TopBar label="Admin Dashboard" userName="Admin" onLogout={onLogout} />
      <div className="fade-up">
        {/* Platform stats */}
        <div style={{ display: "flex", gap: 12, marginBottom: 28, flexWrap: "wrap" }}>
          {statCard("🩺", "Physical Therapists", pts.length, "registered", COLORS.sage)}
          {statCard("👥", "Total Patients", patients.length, "across all PTs", COLORS.sageDark)}
          {statCard("✅", "Total Check-ins", totalCheckins, "all time", COLORS.text)}
          {statCard("⚡", "Active Today", activeToday, "patients checked in", COLORS.pain0)}
        </div>

        {/* PTs table */}
        <Section title={`Physical Therapists (${pts.length})`}>
          {pts.length === 0 ? (
            <div style={{ color: COLORS.textMuted, fontSize: 14, padding: "20px 0", textAlign: "center" }}>No PTs have signed up yet.</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {pts.map((pt) => {
                const ptPats = patients.filter((p) => p.ptId === pt.id);
                const ptCheckins = ptPats.reduce((s, p) => s + (p.checkins?.length || 0), 0);
                const lastActive = ptPats.flatMap((p) => p.checkins || []).sort((a, b) => b.date.localeCompare(a.date))[0]?.date;
                return (
                  <div key={pt.id} style={{ background: COLORS.surface, borderRadius: 14, border: `1px solid ${COLORS.border}`, padding: "16px 20px", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                      <div style={{ width: 42, height: 42, borderRadius: "50%", background: COLORS.sageLight, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "Lora,serif", fontSize: 17, fontWeight: 700, color: COLORS.sage, flexShrink: 0 }}>
                        {pt.name?.[0] || "?"}
                      </div>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 15 }}>{pt.name}</div>
                        <div style={{ fontSize: 12, color: COLORS.textMuted }}>{pt.email}</div>
                      </div>
                    </div>
                    <div style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
                      <div style={{ textAlign: "center" }}>
                        <div style={{ fontFamily: "Lora,serif", fontWeight: 700, fontSize: 18, color: COLORS.sageDark }}>{ptPats.length}</div>
                        <div style={{ fontSize: 11, color: COLORS.textMuted }}>patients</div>
                      </div>
                      <div style={{ textAlign: "center" }}>
                        <div style={{ fontFamily: "Lora,serif", fontWeight: 700, fontSize: 18 }}>{ptCheckins}</div>
                        <div style={{ fontSize: 11, color: COLORS.textMuted }}>check-ins</div>
                      </div>
                      <div style={{ textAlign: "center" }}>
                        <div style={{ fontFamily: "Lora,serif", fontWeight: 700, fontSize: 14 }}>{lastActive ? formatDate(lastActive) : "—"}</div>
                        <div style={{ fontSize: 11, color: COLORS.textMuted }}>last activity</div>
                      </div>
                      <div style={{ display: "flex", gap: 8 }}>
                        <SmBtn variant="sage" onClick={() => { setSelectedPtId(pt.id); setView("pt-detail"); }}>View →</SmBtn>
                        <SmBtn onClick={() => { if (window.confirm(`Remove PT "${pt.name}" and all their data?`)) { LS.saveUsers(LS.getUsers().filter((u) => u.id !== pt.id)); setPatients((prev) => prev.filter((p) => p.ptId !== pt.id)); window.location.reload(); } }} style={{ color: COLORS.pain10, border: `1px solid ${COLORS.pain10}`, background: "none" }}>Remove</SmBtn>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Section>

        {/* All patients overview */}
        <Section title={`All Patients (${patients.length})`}>
          {patients.length === 0 ? (
            <div style={{ color: COLORS.textMuted, fontSize: 14, padding: "20px 0", textAlign: "center" }}>No patient programs created yet.</div>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                <thead>
                  <tr style={{ borderBottom: `2px solid ${COLORS.border}` }}>
                    {["Patient", "Condition", "PT", "Code", "Sessions", "Streak", "Trend"].map((h) => (
                      <th key={h} style={{ padding: "8px 12px", textAlign: "left", color: COLORS.textMuted, fontWeight: 600, whiteSpace: "nowrap" }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {patients.map((p) => {
                    const pt = pts.find((u) => u.id === p.ptId);
                    const streak = calcStreak(p.checkins);
                    const trend = calcTrend(p.checkins);
                    return (
                      <tr key={p.id} style={{ borderBottom: `1px solid ${COLORS.border}` }}>
                        <td style={{ padding: "10px 12px", fontWeight: 600 }}>{p.name}</td>
                        <td style={{ padding: "10px 12px", color: COLORS.textMid }}>{p.condition || "—"}</td>
                        <td style={{ padding: "10px 12px", color: COLORS.textMid }}>{pt?.name || "—"}</td>
                        <td style={{ padding: "10px 12px", fontFamily: "monospace", fontSize: 12, background: COLORS.surfaceAlt, borderRadius: 4 }}>{p.patientCode}</td>
                        <td style={{ padding: "10px 12px", textAlign: "center" }}>{p.checkins?.length || 0}</td>
                        <td style={{ padding: "10px 12px", textAlign: "center" }}>{streak > 0 ? `🔥 ${streak}` : "—"}</td>
                        <td style={{ padding: "10px 12px", textAlign: "center", color: trend == null ? COLORS.textMuted : trend > 0 ? COLORS.sage : COLORS.pain10, fontWeight: trend != null ? 600 : 400 }}>
                          {trend == null ? "—" : trend > 0 ? `↓ ${trend}%` : `↑ ${Math.abs(trend)}%`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Section>

        {/* Credentials reminder */}
        <div style={{ marginTop: 24, background: "#FFFBEB", border: "1px solid #FDE68A", borderRadius: 12, padding: "14px 18px", fontSize: 13, color: "#92400E" }}>
          <strong>Admin credentials:</strong> {ADMIN.email} / {ADMIN.password} — Keep this private.
        </div>
      </div>
    </div>
  );
}

// ── Landing Page ────────────────────────────────────────────────────────────
function LandingPage({ setMode }) {
  const features = [
    { icon: "✦", title: "AI-Generated Programs", desc: "Describe a patient's condition and goals — RehabOS builds a full exercise program in seconds, complete with sets, reps, progressions, and milestones." },
    { icon: "🔒", title: "Secure Patient Codes", desc: "Every patient gets a unique private code. No shared logins, no data leakage — each patient sees only their own plan." },
    { icon: "📋", title: "Daily Check-ins", desc: "Patients log pain levels and completed exercises each day. Their PT sees the data in real time to adjust programs as needed." },
    { icon: "📈", title: "Progress Tracking", desc: "Visual pain-over-time charts and session history help both PTs and patients understand what's working and what needs adjustment." },
  ];

  const steps = [
    { role: "PT", num: "1", title: "Sign up & create a patient", desc: "Create your PT account in seconds. Add a patient's name, diagnosis, and recovery goals." },
    { role: "PT", num: "2", title: "Generate their program", desc: "AI builds a tailored home exercise plan instantly. Edit, add, or swap any exercise to match your clinical judgment." },
    { role: "PT", num: "3", title: "Share their unique code", desc: "Each patient gets a private 8-character code. Share it with them — that's all they need to get started." },
    { role: "Patient", num: "4", title: "Patient signs up & sees their plan", desc: "Patients create an account with their code and immediately see their full personalized program." },
    { role: "Patient", num: "5", title: "Daily check-ins", desc: "Each day patients log their pain level, mark off completed exercises, and get AI recovery encouragement." },
  ];

  return (
    <div style={{ fontFamily: "'DM Sans', sans-serif", color: COLORS.text, background: COLORS.bg }}>

      {/* ── Nav ── */}
      <nav style={{
        position: "sticky", top: 0, zIndex: 100,
        background: "rgba(247,246,242,0.92)", backdropFilter: "blur(12px)",
        borderBottom: `1px solid ${COLORS.border}`,
        padding: "0 32px", height: 64,
        display: "flex", alignItems: "center", justifyContent: "space-between",
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ width: 34, height: 34, borderRadius: 10, background: COLORS.sage, display: "flex", alignItems: "center", justifyContent: "center", color: "white", fontSize: 16 }}>✦</div>
          <span style={{ fontFamily: "Lora, serif", fontWeight: 600, fontSize: 18 }}>RehabOS</span>
        </div>
        <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
          <button onClick={() => setMode("auth")} style={{ background: "none", border: `1px solid ${COLORS.border}`, borderRadius: 8, padding: "7px 16px", fontSize: 13, fontWeight: 600, color: COLORS.textMid, cursor: "pointer" }}>Log In</button>
          <button onClick={() => setMode("auth")} style={{ background: COLORS.sage, border: "none", borderRadius: 8, padding: "8px 18px", fontSize: 13, fontWeight: 600, color: "white", cursor: "pointer" }}>Get Started Free</button>
        </div>
      </nav>

      {/* ── Hero ── */}
      <section style={{ maxWidth: 860, margin: "0 auto", padding: "96px 32px 80px", textAlign: "center" }}>
        <div className="fade-up">
          <div style={{ display: "inline-flex", alignItems: "center", gap: 8, background: COLORS.sageLight, border: `1px solid ${COLORS.sageAccent}`, borderRadius: 100, padding: "6px 16px", fontSize: 13, color: COLORS.sageDark, fontWeight: 600, marginBottom: 28 }}>
            ✦ AI-Powered Physical Therapy Software
          </div>
          <h1 style={{ fontFamily: "Lora, serif", fontSize: "clamp(36px, 6vw, 60px)", fontWeight: 600, lineHeight: 1.12, marginBottom: 22 }}>
            Recovery programs your patients<br />
            <em style={{ color: COLORS.sage, fontStyle: "italic" }}>will actually follow</em>
          </h1>
          <p style={{ fontSize: "clamp(16px, 2vw, 19px)", color: COLORS.textMid, lineHeight: 1.7, maxWidth: 580, margin: "0 auto 44px" }}>
            RehabOS helps physical therapists build personalized home exercise programs in seconds using AI — and gives patients a simple daily check-in to stay on track between sessions.
          </p>
          <div style={{ display: "flex", gap: 14, justifyContent: "center", flexWrap: "wrap" }}>
            <button onClick={() => setMode("auth")} style={{ background: COLORS.sage, color: "white", border: "none", borderRadius: 12, padding: "15px 32px", fontSize: 16, fontWeight: 600, cursor: "pointer", boxShadow: "0 4px 20px rgba(92,122,107,0.3)" }}>
              I'm a PT — Get Started Free
            </button>
            <button onClick={() => setMode("auth")} style={{ background: COLORS.surface, color: COLORS.text, border: `1.5px solid ${COLORS.border}`, borderRadius: 12, padding: "15px 32px", fontSize: 16, fontWeight: 600, cursor: "pointer" }}>
              I'm a Patient — Log In
            </button>
          </div>
        </div>
      </section>

      {/* ── Features ── */}
      <section style={{ background: COLORS.surface, borderTop: `1px solid ${COLORS.border}`, borderBottom: `1px solid ${COLORS.border}`, padding: "80px 32px" }}>
        <div style={{ maxWidth: 960, margin: "0 auto" }}>
          <h2 style={{ fontFamily: "Lora, serif", fontSize: 32, fontWeight: 600, textAlign: "center", marginBottom: 52 }}>Everything you need. Nothing you don't.</h2>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 24 }}>
            {features.map((f) => (
              <div key={f.title} style={{ background: COLORS.bg, borderRadius: 16, padding: "26px 24px", border: `1px solid ${COLORS.border}` }}>
                <div style={{ fontSize: 26, marginBottom: 14 }}>{f.icon}</div>
                <h3 style={{ fontFamily: "Lora, serif", fontSize: 17, fontWeight: 600, marginBottom: 10 }}>{f.title}</h3>
                <p style={{ fontSize: 14, color: COLORS.textMid, lineHeight: 1.65 }}>{f.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── How It Works ── */}
      <section style={{ maxWidth: 720, margin: "0 auto", padding: "88px 32px" }}>
        <h2 style={{ fontFamily: "Lora, serif", fontSize: 32, fontWeight: 600, textAlign: "center", marginBottom: 52 }}>How it works</h2>
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          {steps.map((s) => (
            <div key={s.num} style={{ display: "flex", gap: 20, alignItems: "flex-start" }}>
              <div style={{ flexShrink: 0, display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
                <div style={{ width: 40, height: 40, borderRadius: "50%", background: s.role === "PT" ? COLORS.sage : COLORS.sageLight, color: s.role === "PT" ? "white" : COLORS.sageDark, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "Lora, serif", fontWeight: 700, fontSize: 16 }}>{s.num}</div>
                <div style={{ fontSize: 10, fontWeight: 700, color: s.role === "PT" ? COLORS.sage : COLORS.sageAccent, textTransform: "uppercase", letterSpacing: "0.05em" }}>{s.role}</div>
              </div>
              <div style={{ background: COLORS.surface, borderRadius: 14, padding: "18px 22px", border: `1px solid ${COLORS.border}`, flex: 1 }}>
                <div style={{ fontWeight: 600, marginBottom: 6, fontSize: 15 }}>{s.title}</div>
                <div style={{ fontSize: 13, color: COLORS.textMid, lineHeight: 1.6 }}>{s.desc}</div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ── For PTs / For Patients ── */}
      <section style={{ background: COLORS.surface, borderTop: `1px solid ${COLORS.border}`, borderBottom: `1px solid ${COLORS.border}`, padding: "80px 32px" }}>
        <div style={{ maxWidth: 900, margin: "0 auto", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 32 }}>
          {[
            {
              emoji: "🩺", label: "For Physical Therapists", bg: COLORS.sage, color: "white",
              points: ["Generate AI exercise programs in under 30 seconds", "Manage multiple patients from one dashboard", "Add multiple plans per patient as they progress", "Each patient gets a private unique code", "Real-time visibility into daily check-ins and pain trends"],
              cta: "Start as a PT", mode: "auth", btnBg: "white", btnColor: COLORS.sage,
            },
            {
              emoji: "🏃", label: "For Patients", bg: COLORS.sageLight, color: COLORS.sageDark,
              points: ["Access your personalized program anytime", "Log daily pain levels and completed exercises", "Get AI-generated recovery encouragement", "See your progress charted over time", "Stay connected to your PT between appointments"],
              cta: "Access My Program", mode: "auth", btnBg: COLORS.sage, btnColor: "white",
            },
          ].map((card) => (
            <div key={card.label} style={{ background: card.bg, borderRadius: 20, padding: "36px 32px", color: card.color }}>
              <div style={{ fontSize: 32, marginBottom: 14 }}>{card.emoji}</div>
              <h3 style={{ fontFamily: "Lora, serif", fontSize: 22, fontWeight: 600, marginBottom: 20 }}>{card.label}</h3>
              <ul style={{ listStyle: "none", padding: 0, marginBottom: 28, display: "flex", flexDirection: "column", gap: 10 }}>
                {card.points.map((p) => (
                  <li key={p} style={{ display: "flex", gap: 10, fontSize: 14, lineHeight: 1.5, opacity: 0.92 }}>
                    <span style={{ flexShrink: 0, marginTop: 1 }}>✓</span>{p}
                  </li>
                ))}
              </ul>
              <button onClick={() => setMode(card.mode)} style={{ background: card.btnBg, color: card.btnColor, border: "none", borderRadius: 10, padding: "12px 24px", fontWeight: 600, fontSize: 14, cursor: "pointer", width: "100%" }}>
                {card.cta} →
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* ── Pricing ── */}
      <section style={{ padding: "80px 32px", background: COLORS.bg }}>
        <div style={{ maxWidth: 960, margin: "0 auto" }}>
          <h2 style={{ fontFamily: "Lora, serif", fontSize: 32, fontWeight: 600, textAlign: "center", marginBottom: 12 }}>Simple, transparent pricing</h2>
          <p style={{ textAlign: "center", color: COLORS.textMid, fontSize: 16, marginBottom: 52 }}>Start free. Scale as your practice grows.</p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 24, alignItems: "start" }}>
            {[
              { name: "Solo", price: "$29", period: "/mo", badge: null, color: COLORS.surface, border: COLORS.border, features: ["1 PT account", "Unlimited patients", "AI program generation", "Daily check-in tracking", "Pain trend charts", "Patient progress export"], cta: "Start Free Trial", popular: false },
              { name: "Clinic", price: "$99", period: "/mo", badge: "Most Popular", color: COLORS.sageDark, border: COLORS.sageDark, features: ["Up to 5 PT accounts", "Everything in Solo", "Admin dashboard", "Cross-PT analytics", "Priority support", "Custom clinic branding"], cta: "Get Started", popular: true },
              { name: "Enterprise", price: "Custom", period: "", badge: null, color: COLORS.surface, border: COLORS.border, features: ["Unlimited PT accounts", "Everything in Clinic", "SSO / SAML login", "EHR integration", "Dedicated onboarding", "SLA & compliance docs"], cta: "Contact Sales", popular: false },
            ].map((plan) => (
              <div key={plan.name} style={{ background: plan.popular ? COLORS.sageDark : COLORS.surface, borderRadius: 20, padding: 32, border: `2px solid ${plan.border}`, position: "relative", boxShadow: plan.popular ? "0 8px 40px rgba(61,92,78,0.25)" : "none" }}>
                {plan.badge && <div style={{ position: "absolute", top: -14, left: "50%", transform: "translateX(-50%)", background: COLORS.sageAccent, color: COLORS.sageDark, fontSize: 12, fontWeight: 700, padding: "4px 14px", borderRadius: 20, whiteSpace: "nowrap" }}>{plan.badge}</div>}
                <div style={{ fontFamily: "Lora, serif", fontSize: 22, fontWeight: 600, color: plan.popular ? "white" : COLORS.text, marginBottom: 4 }}>{plan.name}</div>
                <div style={{ display: "flex", alignItems: "baseline", gap: 2, marginBottom: 24 }}>
                  <span style={{ fontFamily: "Lora, serif", fontSize: 40, fontWeight: 700, color: plan.popular ? "white" : COLORS.text }}>{plan.price}</span>
                  <span style={{ color: plan.popular ? "rgba(255,255,255,0.7)" : COLORS.textMuted, fontSize: 14 }}>{plan.period}</span>
                </div>
                <ul style={{ listStyle: "none", marginBottom: 28, display: "flex", flexDirection: "column", gap: 10 }}>
                  {plan.features.map((f) => (
                    <li key={f} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 14, color: plan.popular ? "rgba(255,255,255,0.9)" : COLORS.textMid }}>
                      <span style={{ color: plan.popular ? COLORS.sageAccent : COLORS.sage, fontWeight: 700, fontSize: 16 }}>✓</span> {f}
                    </li>
                  ))}
                </ul>
                <button onClick={() => setMode("auth")} style={{ width: "100%", padding: "13px 0", borderRadius: 12, border: plan.popular ? "none" : `1.5px solid ${COLORS.sage}`, background: plan.popular ? COLORS.sageAccent : "transparent", color: plan.popular ? COLORS.sageDark : COLORS.sage, fontWeight: 700, fontSize: 15, cursor: "pointer", transition: "all 0.15s" }}>
                  {plan.cta}
                </button>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Footer ── */}
      <footer style={{ padding: "48px 32px", textAlign: "center" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10, marginBottom: 14 }}>
          <div style={{ width: 28, height: 28, borderRadius: 8, background: COLORS.sage, display: "flex", alignItems: "center", justifyContent: "center", color: "white", fontSize: 13 }}>✦</div>
          <span style={{ fontFamily: "Lora, serif", fontWeight: 600, fontSize: 16 }}>RehabOS</span>
        </div>
        <p style={{ fontSize: 13, color: COLORS.textMuted, marginBottom: 8 }}>
          Physical therapy software built for real clinical workflows.
        </p>
        <p style={{ fontSize: 12, color: COLORS.textMuted }}>
          © {new Date().getFullYear()} RehabOS. All data stored locally in your browser.
        </p>
      </footer>
    </div>
  );
}

function HomeScreen({ setMode }) {
  return (
    <div
      style={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        padding: 32,
      }}
    >
      <div className="fade-up" style={{ textAlign: "center", maxWidth: 480 }}>
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 10,
            marginBottom: 32,
          }}
        >
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 14,
              background: COLORS.sage,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 22,
              color: "white",
            }}
          >
            ✦
          </div>
          <span
            style={{ fontFamily: "Lora, serif", fontSize: 24, fontWeight: 600 }}
          >
            RehabOS
          </span>
        </div>
        <h1
          style={{
            fontFamily: "Lora, serif",
            fontSize: 40,
            fontWeight: 600,
            lineHeight: 1.15,
            marginBottom: 16,
          }}
        >
          Recovery, <em style={{ color: COLORS.sage }}>guided</em>
          <br />
          by your PT
        </h1>
        <p
          style={{
            color: COLORS.textMid,
            fontSize: 16,
            lineHeight: 1.65,
            marginBottom: 48,
          }}
        >
          Personalized programs built by your physical therapist,
          <br />
          tracked daily so you recover with confidence.
        </p>
        <div
          style={{
            display: "flex",
            gap: 16,
            justifyContent: "center",
            flexWrap: "wrap",
          }}
        >
          <HomeCard
            onClick={() => setMode("auth")}
            icon="🩺"
            title="I'm a PT"
            desc="Build & manage patient programs"
            primary
          />
          <HomeCard
            onClick={() => setMode("auth")}
            icon="🏃"
            title="I'm a Patient"
            desc="Check in & track my recovery"
          />
        </div>
      </div>
      <p style={{ marginTop: 52, color: COLORS.textMuted, fontSize: 12 }}>
        Data saved locally in your browser
      </p>
    </div>
  );
}

function HomeCard({ onClick, icon, title, desc, primary }) {
  const [h, setH] = useState(false);
  return (
    <button
      onClick={onClick}
      onMouseEnter={() => setH(true)}
      onMouseLeave={() => setH(false)}
      style={{
        width: 200,
        padding: "28px 24px",
        borderRadius: 18,
        border: `1.5px solid ${h || primary ? COLORS.sage : COLORS.border}`,
        background: primary ? COLORS.sage : COLORS.surface,
        color: primary ? "white" : COLORS.text,
        textAlign: "left",
        transition: "all 0.2s",
        transform: h ? "translateY(-3px)" : "none",
        boxShadow: h
          ? "0 10px 28px rgba(92,122,107,0.18)"
          : "0 2px 8px rgba(0,0,0,0.04)",
      }}
    >
      <div style={{ fontSize: 30, marginBottom: 14 }}>{icon}</div>
      <div
        style={{
          fontFamily: "Lora, serif",
          fontSize: 18,
          fontWeight: 600,
          marginBottom: 8,
        }}
      >
        {title}
      </div>
      <div style={{ fontSize: 13, opacity: 0.75, lineHeight: 1.45 }}>
        {desc}
      </div>
    </button>
  );
}

// ── PT View ────────────────────────────────────────────────────────────────
function PTView({ patients, setPatients, currentUser, onLogout }) {
  const [screen, setScreen] = useState("list");
  const [editing, setEditing] = useState(null);
  const myPatients = patients.filter((p) => p.ptId === currentUser.id);

  return (
    <div style={{ maxWidth: 720, margin: "0 auto", padding: "32px 20px" }}>
      <TopBar
        label="PT Dashboard"
        onBack={() => setScreen("list")}
        userName={currentUser.name}
        onLogout={onLogout}
      />
      {screen === "list" && (
        <div className="fade-up">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
            <h2 style={{ fontFamily: "Lora, serif", fontSize: 26, fontWeight: 600 }}>Your Patients</h2>
            <Btn onClick={() => { setEditing(null); setScreen("builder"); }}>+ New Patient</Btn>
          </div>
          {myPatients.length > 0 && (() => {
            const totalCI = myPatients.reduce((s, p) => s + (p.checkins?.length || 0), 0);
            const activeToday = myPatients.filter((p) => p.checkins?.some((c) => c.date === today())).length;
            const avgPain = myPatients.flatMap((p) => p.checkins || []).reduce((s, c, _, a) => s + c.painLevel / a.length, 0);
            return (
              <div style={{ display: "flex", gap: 10, marginBottom: 24, flexWrap: "wrap" }}>
                {[
                  { label: "Patients", val: myPatients.length, icon: "👥" },
                  { label: "Total Check-ins", val: totalCI, icon: "✅" },
                  { label: "Active Today", val: activeToday, icon: "⚡" },
                  { label: "Avg Pain", val: totalCI > 0 ? avgPain.toFixed(1) + "/10" : "–", icon: "📊" },
                ].map(({ label, val, icon }) => (
                  <div key={label} style={{ flex: 1, minWidth: 110, background: COLORS.surface, borderRadius: 12, padding: "14px 16px", border: `1px solid ${COLORS.border}`, textAlign: "center" }}>
                    <div style={{ fontSize: 18, marginBottom: 4 }}>{icon}</div>
                    <div style={{ fontFamily: "Lora,serif", fontSize: 22, fontWeight: 700 }}>{val}</div>
                    <div style={{ fontSize: 11, color: COLORS.textMuted, marginTop: 2 }}>{label}</div>
                  </div>
                ))}
              </div>
            );
          })()}
          {myPatients.length === 0 ? (
            <EmptyState icon="🩺" text="No patients yet. Add your first to get started." />
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {myPatients.map((p) => (
                <PatientRow
                  key={p.id}
                  patient={p}
                  onEdit={() => { setEditing(p); setScreen("builder"); }}
                  onDelete={() => setPatients((prev) => prev.filter((x) => x.id !== p.id))}
                />
              ))}
            </div>
          )}
        </div>
      )}
      {screen === "builder" && (
        <ProgramBuilder
          patient={editing}
          onSave={(p) => {
            setPatients((prev) =>
              editing ? prev.map((x) => (x.id === p.id ? p : x)) : [...prev, p],
            );
            setScreen("list");
          }}
          onCancel={() => setScreen("list")}
          ptId={currentUser.id}
          existingPatients={myPatients}
        />
      )}
    </div>
  );
}

function PatientRow({ patient, onEdit, onDelete }) {
  const last = (patient.checkins || []).slice(-1)[0];
  const total = patient.checkins?.length || 0;
  const [copied, setCopied] = useState(false);

  function copyCode() {
    navigator.clipboard.writeText(patient.patientCode || "").then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  return (
    <div
      style={{
        background: COLORS.surface,
        borderRadius: 14,
        border: `1px solid ${COLORS.border}`,
        overflow: "hidden",
      }}
    >
      <div style={{ padding: "18px 22px", display: "flex", alignItems: "center", gap: 16 }}>
        <div
          style={{
            width: 44, height: 44, borderRadius: "50%",
            background: COLORS.sageLight, display: "flex", alignItems: "center",
            justifyContent: "center", fontFamily: "Lora, serif", fontSize: 18,
            color: COLORS.sageDark, flexShrink: 0,
          }}
        >
          {patient.name.charAt(0)}
        </div>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 600, marginBottom: 3 }}>{patient.name}</div>
          <div style={{ fontSize: 13, color: COLORS.textMid }}>{patient.condition}</div>
          <div style={{ fontSize: 12, color: COLORS.textMuted, marginTop: 3 }}>
            {total} session{total !== 1 ? "s" : ""} logged
            {last ? ` · Last: ${formatDate(last.date)} · Pain ${last.painLevel}/10` : ""}
          </div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <SmBtn onClick={onEdit} variant="sage">Edit</SmBtn>
          <SmBtn onClick={onDelete}>✕</SmBtn>
        </div>
      </div>
      {/* Patient code strip */}
      <div style={{
        borderTop: `1px solid ${COLORS.border}`,
        background: COLORS.surfaceAlt,
        padding: "10px 22px",
        display: "flex",
        alignItems: "center",
        gap: 12,
      }}>
        <span style={{ fontSize: 11, fontWeight: 600, color: COLORS.textMuted, textTransform: "uppercase", letterSpacing: "0.06em" }}>
          Patient Code
        </span>
        <span style={{
          fontFamily: "monospace", fontSize: 14, fontWeight: 700,
          color: COLORS.sageDark, letterSpacing: "0.1em", flex: 1,
        }}>
          {patient.patientCode || "—"}
        </span>
        <button
          onClick={copyCode}
          style={{
            background: copied ? COLORS.sage : COLORS.surface,
            color: copied ? "white" : COLORS.textMid,
            border: `1px solid ${copied ? COLORS.sage : COLORS.border}`,
            borderRadius: 7, padding: "4px 12px", fontSize: 12,
            fontWeight: 500, cursor: "pointer", transition: "all 0.2s",
          }}
        >
          {copied ? "Copied ✓" : "Copy"}
        </button>
      </div>
    </div>
  );
}

function ProgramBuilder({ patient, onSave, onCancel, ptId, existingPatients = [] }) {
  const isEdit = !!patient;

  // Unique patients by patientCode for the "add plan for existing patient" picker
  const uniquePatients = existingPatients.filter(
    (p, i, arr) => arr.findIndex((x) => x.patientCode === p.patientCode) === i
  );

  const [patientType, setPatientType] = useState(isEdit ? "existing" : "new"); // "new" | "existing"
  const [selectedPatientCode, setSelectedPatientCode] = useState(patient?.patientCode || "");
  const [name, setName] = useState(patient?.name || "");
  const [condition, setCondition] = useState(patient?.condition || "");
  const [goals, setGoals] = useState(patient?.goals || "");
  const [weeks, setWeeks] = useState(patient?.weeks || 6);
  const [exercises, setExercises] = useState(patient?.exercises || []);
  const [milestones, setMilestones] = useState(patient?.milestones || []);
  const [ptNotes, setPtNotes] = useState(patient?.ptNotes || "");
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState(isEdit ? 2 : 1);

  function pickExistingPatient(code) {
    setSelectedPatientCode(code);
    const p = uniquePatients.find((x) => x.patientCode === code);
    if (p) setName(p.name);
  }

  async function generate() {
    if (!condition.trim()) return;
    setLoading(true);
    try {
      const prompt = `You are an expert physical therapist. Generate a home exercise program for:
Condition: ${condition}
Goals: ${goals || "General recovery and return to function"}
Duration: ${weeks} weeks

Respond ONLY with valid JSON (no markdown, no backticks, no extra text):
{"exercises":[{"name":"string","sets":3,"reps":"10-15","frequency":"Daily","instructions":"string","progression":"string"}],"milestones":[{"week":2,"target":"string"}],"ptNotes":"string"}
Include 4-6 exercises and 3-4 milestones.`;

      const text = await callClaude(prompt);
      const parsed = JSON.parse(text.replace(/```json|```/g, "").trim());
      setExercises(parsed.exercises || []);
      setMilestones(parsed.milestones || []);
      setPtNotes(parsed.ptNotes || "");
      setStep(2);
    } catch (err) {
      alert("Failed to generate: " + (err?.message || String(err)));
    }
    setLoading(false);
  }

  function save() {
    if (!name.trim() || exercises.length === 0) return;
    const resolvedCode =
      patient?.patientCode ||
      (patientType === "existing" && selectedPatientCode) ||
      genCode(8);
    onSave({
      id: patient?.id || Date.now().toString(),
      name,
      condition,
      goals,
      weeks,
      exercises,
      milestones,
      ptNotes,
      checkins: patient?.checkins || [],
      createdAt: patient?.createdAt || today(),
      ptId: patient?.ptId || ptId,
      patientCode: resolvedCode,
    });
  }

  return (
    <div className="fade-up">
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          marginBottom: 28,
        }}
      >
        <button
          onClick={onCancel}
          style={{
            background: "none",
            border: "none",
            color: COLORS.textMid,
            fontSize: 14,
            cursor: "pointer",
          }}
        >
          ← Back
        </button>
        <h2
          style={{ fontFamily: "Lora, serif", fontSize: 24, fontWeight: 600 }}
        >
          {isEdit ? `Edit: ${patient.name}` : "New Patient Program"}
        </h2>
      </div>

      {/* Patient selector — only shown when creating a new plan (not editing) */}
      {!isEdit && uniquePatients.length > 0 && (
        <Section title="Patient">
          <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
            {["new", "existing"].map((t) => (
              <button
                key={t}
                onClick={() => { setPatientType(t); if (t === "new") { setName(""); setSelectedPatientCode(""); } }}
                style={{
                  flex: 1, padding: "9px 0", borderRadius: 8, fontWeight: 600, fontSize: 13,
                  border: `1.5px solid ${patientType === t ? COLORS.sage : COLORS.border}`,
                  background: patientType === t ? COLORS.sageLight : COLORS.surface,
                  color: patientType === t ? COLORS.sageDark : COLORS.textMid,
                  cursor: "pointer", transition: "all 0.15s",
                }}
              >
                {t === "new" ? "New patient" : "Existing patient"}
              </button>
            ))}
          </div>
          {patientType === "existing" && (
            <>
              <FLabel>Select Patient</FLabel>
              <select
                value={selectedPatientCode}
                onChange={(e) => pickExistingPatient(e.target.value)}
                style={{
                  width: "100%", padding: "10px 12px", borderRadius: 8,
                  border: `1px solid ${COLORS.border}`, background: COLORS.surface,
                  fontSize: 14, color: COLORS.text, outline: "none",
                }}
              >
                <option value="">— select a patient —</option>
                {uniquePatients.map((p) => (
                  <option key={p.patientCode} value={p.patientCode}>{p.name}</option>
                ))}
              </select>
              {selectedPatientCode && (
                <div style={{ marginTop: 8, fontSize: 12, color: COLORS.textMuted }}>
                  New plan will share their existing code: <strong style={{ color: COLORS.sageDark, fontFamily: "monospace" }}>{selectedPatientCode}</strong>
                </div>
              )}
            </>
          )}
        </Section>
      )}

      <Section title="Patient Info">
        <FLabel>Patient Name</FLabel>
        <FInput
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Full name"
          disabled={patientType === "existing" && !!selectedPatientCode}
        />
        <FLabel>Condition / Diagnosis</FLabel>
        <FInput
          value={condition}
          onChange={(e) => setCondition(e.target.value)}
          placeholder="e.g. ACL post-op, rotator cuff strain, lower back pain"
        />
        <FLabel>Recovery Goals</FLabel>
        <FTextArea
          value={goals}
          onChange={(e) => setGoals(e.target.value)}
          placeholder="e.g. Return to running, reduce daily pain, improve shoulder ROM"
          rows={2}
        />
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            marginTop: 12,
          }}
        >
          <span
            style={{ fontSize: 13, fontWeight: 600, color: COLORS.textMid }}
          >
            Duration:
          </span>
          <select
            value={weeks}
            onChange={(e) => setWeeks(Number(e.target.value))}
            style={{
              padding: "8px 12px",
              borderRadius: 8,
              border: `1px solid ${COLORS.border}`,
              background: COLORS.surface,
              fontSize: 14,
              color: COLORS.text,
              outline: "none",
            }}
          >
            {[2, 4, 6, 8, 10, 12].map((w) => (
              <option key={w} value={w}>
                {w} weeks
              </option>
            ))}
          </select>
        </div>
      </Section>

      {step === 1 && (
        <Btn
          onClick={generate}
          disabled={!condition.trim() || loading}
          style={{ width: "100%", padding: 14, fontSize: 15 }}
        >
          {loading ? (
            <>
              <Spinner /> Generating program...
            </>
          ) : (
            "✦ Generate AI Exercise Program"
          )}
        </Btn>
      )}

      {step === 2 && (
        <>
          <Section title={`Exercise Program · ${exercises.length} exercises`}>
            <div
              style={{
                display: "flex",
                justifyContent: "flex-end",
                gap: 8,
                marginBottom: 14,
              }}
            >
              <SmBtn onClick={generate} disabled={loading}>
                {loading ? <Spinner /> : "↺ Regenerate"}
              </SmBtn>
              <SmBtn
                variant="sage"
                onClick={() =>
                  setExercises((prev) => [
                    ...prev,
                    {
                      name: "",
                      sets: 3,
                      reps: "10",
                      frequency: "Daily",
                      instructions: "",
                      progression: "",
                    },
                  ])
                }
              >
                + Add
              </SmBtn>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {exercises.map((ex, i) => (
                <ExCard
                  key={i}
                  ex={ex}
                  onChange={(u) =>
                    setExercises((prev) =>
                      prev.map((e, j) => (j === i ? u : e)),
                    )
                  }
                  onRemove={() =>
                    setExercises((prev) => prev.filter((_, j) => j !== i))
                  }
                />
              ))}
            </div>
          </Section>

          <Section title="Recovery Milestones">
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {milestones.map((m, i) => (
                <div
                  key={i}
                  style={{ display: "flex", gap: 10, alignItems: "center" }}
                >
                  <div
                    style={{
                      background: COLORS.sageLight,
                      borderRadius: 8,
                      padding: "8px 12px",
                      fontSize: 13,
                      color: COLORS.sageDark,
                      fontWeight: 600,
                      whiteSpace: "nowrap",
                    }}
                  >
                    Wk {m.week}
                  </div>
                  <FInput
                    value={m.target}
                    onChange={(e) =>
                      setMilestones((prev) =>
                        prev.map((x, j) =>
                          j === i ? { ...x, target: e.target.value } : x,
                        ),
                      )
                    }
                    placeholder="Milestone goal"
                    style={{ margin: 0 }}
                  />
                  <SmBtn
                    onClick={() =>
                      setMilestones((prev) => prev.filter((_, j) => j !== i))
                    }
                  >
                    ✕
                  </SmBtn>
                </div>
              ))}
              <SmBtn
                onClick={() =>
                  setMilestones((prev) => [
                    ...prev,
                    {
                      week: (prev[prev.length - 1]?.week || 0) + 2,
                      target: "",
                    },
                  ])
                }
              >
                + Milestone
              </SmBtn>
            </div>
          </Section>

          <Section title="PT Notes & Precautions">
            <FTextArea
              value={ptNotes}
              onChange={(e) => setPtNotes(e.target.value)}
              placeholder="Red flags, modifications, guidance..."
              rows={3}
            />
          </Section>

          <div style={{ display: "flex", gap: 12 }}>
            <Btn
              onClick={save}
              disabled={!name.trim()}
              style={{ flex: 1, padding: 13 }}
            >
              {isEdit ? "Save Changes" : "Save Patient Program"}
            </Btn>
            <SmBtn onClick={onCancel} style={{ padding: "13px 20px" }}>
              Cancel
            </SmBtn>
          </div>
        </>
      )}
    </div>
  );
}

function ExCard({ ex, onChange, onRemove }) {
  const [open, setOpen] = useState(false);
  return (
    <div
      style={{
        background: COLORS.surfaceAlt,
        borderRadius: 12,
        border: `1px solid ${COLORS.border}`,
        overflow: "hidden",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          padding: "13px 16px",
          cursor: "pointer",
        }}
        onClick={() => setOpen((o) => !o)}
      >
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 600, fontSize: 14 }}>
            {ex.name || (
              <span style={{ color: COLORS.textMuted }}>Untitled exercise</span>
            )}
          </div>
          <div style={{ fontSize: 12, color: COLORS.textMuted, marginTop: 2 }}>
            {ex.sets} sets · {ex.reps} reps · {ex.frequency}
          </div>
        </div>
        {ex.name && <DemoBtn name={ex.name} />}
        <span style={{ fontSize: 11, color: COLORS.textMuted }}>
          {open ? "▲" : "▼"}
        </span>
        <SmBtn
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
        >
          ✕
        </SmBtn>
      </div>
      {open && (
        <div
          style={{
            padding: "4px 16px 16px",
            borderTop: `1px solid ${COLORS.border}`,
          }}
        >
          <FLabel>Exercise Name</FLabel>
          <FInput
            value={ex.name}
            onChange={(e) => onChange({ ...ex, name: e.target.value })}
            placeholder="Exercise name"
          />
          <div style={{ display: "flex", gap: 10 }}>
            <div style={{ flex: 1 }}>
              <FLabel>Sets</FLabel>
              <FInput
                type="number"
                value={ex.sets}
                onChange={(e) => onChange({ ...ex, sets: e.target.value })}
              />
            </div>
            <div style={{ flex: 1 }}>
              <FLabel>Reps</FLabel>
              <FInput
                value={ex.reps}
                onChange={(e) => onChange({ ...ex, reps: e.target.value })}
              />
            </div>
            <div style={{ flex: 1 }}>
              <FLabel>Frequency</FLabel>
              <FInput
                value={ex.frequency}
                onChange={(e) => onChange({ ...ex, frequency: e.target.value })}
              />
            </div>
          </div>
          <FLabel>Instructions</FLabel>
          <FTextArea
            value={ex.instructions}
            onChange={(e) => onChange({ ...ex, instructions: e.target.value })}
            placeholder="Step-by-step instructions"
            rows={3}
          />
          <FLabel>Progression</FLabel>
          <FTextArea
            value={ex.progression}
            onChange={(e) => onChange({ ...ex, progression: e.target.value })}
            placeholder="How to progress over time"
            rows={2}
          />
        </div>
      )}
    </div>
  );
}

// ── Patient View ───────────────────────────────────────────────────────────
function PatientView({ patients, setPatients, currentUser, onLogout }) {
  const [selectedId, setSelectedId] = useState(null);
  const [screen, setScreen] = useState("select");
  const myPrograms = currentUser.patientCode
    ? patients.filter((p) => p.patientCode === currentUser.patientCode)
    : [];
  const patient = myPrograms.find((p) => p.id === selectedId);

  function saveCheckin(checkin) {
    setPatients((prev) =>
      prev.map((p) => {
        if (p.id !== selectedId) return p;
        const filtered = (p.checkins || []).filter(
          (c) => c.date !== checkin.date,
        );
        return { ...p, checkins: [...filtered, checkin] };
      }),
    );
    setScreen("dashboard");
  }

  function goBack() {
    if (screen === "checkin" || screen === "camera") setScreen("dashboard");
    else setScreen("select");
  }

  return (
    <div style={{ maxWidth: 680, margin: "0 auto", padding: "32px 20px" }}>
      <TopBar label="My Recovery" onBack={goBack} userName={currentUser.name} onLogout={onLogout} />
      {screen === "select" && (
        <div className="fade-up">
          <h2
            style={{
              fontFamily: "Lora, serif",
              fontSize: 26,
              fontWeight: 600,
              marginBottom: 24,
            }}
          >
            Select your profile
          </h2>
          {myPrograms.length === 0 ? (
            <EmptyState
              icon="🏃"
              text="No programs found. Ask your PT to create your program — make sure they're using the same app."
            />
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {myPrograms.map((p) => (
                <button
                  key={p.id}
                  onClick={() => {
                    setSelectedId(p.id);
                    setScreen("dashboard");
                  }}
                  style={{
                    background: COLORS.surface,
                    border: `1.5px solid ${COLORS.border}`,
                    borderRadius: 14,
                    padding: "18px 22px",
                    textAlign: "left",
                    cursor: "pointer",
                    transition: "all 0.2s",
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.borderColor = COLORS.sage;
                    e.currentTarget.style.boxShadow =
                      "0 4px 16px rgba(92,122,107,0.12)";
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.borderColor = COLORS.border;
                    e.currentTarget.style.boxShadow = "none";
                  }}
                >
                  <div
                    style={{
                      fontFamily: "Lora, serif",
                      fontSize: 17,
                      fontWeight: 600,
                    }}
                  >
                    {p.name}
                  </div>
                  <div
                    style={{
                      fontSize: 13,
                      color: COLORS.textMid,
                      marginTop: 4,
                    }}
                  >
                    {p.condition}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {screen === "dashboard" && patient && (
        <PatientDashboard
          patient={patient}
          onCheckin={() => setScreen("checkin")}
          onCamera={() => setScreen("camera")}
        />
      )}
      {screen === "checkin" && patient && (
        <CheckinForm
          patient={patient}
          onSave={saveCheckin}
          onCancel={() => setScreen("dashboard")}
        />
      )}
      {screen === "camera" && patient && (
        <CameraAnalysis
          patient={patient}
          onBack={() => setScreen("dashboard")}
          onSaveSession={(sessionData) => {
            setPatients((prev) =>
              prev.map((p) =>
                p.id !== selectedId ? p : { ...p, cameraSessions: [...(p.cameraSessions || []), sessionData] }
              )
            );
          }}
        />
      )}
    </div>
  );
}

function PatientDashboard({ patient, onCheckin, onCamera }) {
  const checkins = patient.checkins || [];
  const sorted = [...checkins].sort((a, b) => b.date.localeCompare(a.date));
  const todayEntry = checkins.find((c) => c.date === today());
  const avgPain = checkins.length
    ? (checkins.reduce((s, c) => s + c.painLevel, 0) / checkins.length).toFixed(
        1,
      )
    : null;
  const weekNum = patient.createdAt
    ? Math.max(1, Math.ceil((Date.now() - new Date(patient.createdAt + "T00:00:00").getTime()) / (7 * 86400000)))
    : 1;
  const milestone = (patient.milestones || []).find((m) => m.week >= weekNum);
  const streak = calcStreak(checkins);
  const trend = calcTrend(checkins);
  const compliance = calcCompliance(checkins, patient.weeks, patient.exercises?.[0]?.frequency);

  return (
    <div className="fade-up">
      <div style={{ marginBottom: 24 }}>
        <h2
          style={{
            fontFamily: "Lora, serif",
            fontSize: 30,
            fontWeight: 600,
            marginBottom: 4,
          }}
        >
          Hello, {patient.name.split(" ")[0]} 👋
        </h2>
        <p style={{ color: COLORS.textMid, fontSize: 15 }}>
          {patient.condition} · Week {weekNum} of {patient.weeks}
        </p>
      </div>

      <div
        style={{ display: "flex", gap: 12, marginBottom: 18, flexWrap: "wrap" }}
      >
        {[
          { label: "Sessions", value: checkins.length, icon: "📋" },
          { label: "Avg Pain", value: avgPain ? `${avgPain}/10` : "–", icon: "📊" },
          { label: "Streak", value: streak > 0 ? `🔥 ${streak}d` : "–", icon: null },
          { label: "Trend", value: trend == null ? "–" : trend > 0 ? `↓ ${trend}%` : `↑ ${Math.abs(trend)}%`, icon: null, color: trend == null ? COLORS.textMuted : trend > 0 ? COLORS.sage : COLORS.pain10 },
        ].map((s) => (
          <div
            key={s.label}
            style={{
              flex: 1,
              minWidth: 80,
              background: COLORS.surface,
              borderRadius: 12,
              padding: "14px 10px",
              border: `1px solid ${COLORS.border}`,
              textAlign: "center",
            }}
          >
            {s.icon && <div style={{ fontSize: 18, marginBottom: 6 }}>{s.icon}</div>}
            <div style={{ fontFamily: "Lora, serif", fontSize: 18, fontWeight: 700, color: s.color || COLORS.text, lineHeight: 1.2 }}>
              {s.value}
            </div>
            <div style={{ fontSize: 11, color: COLORS.textMuted, marginTop: 4 }}>{s.label}</div>
          </div>
        ))}
      </div>

      <div
        style={{
          background: todayEntry ? COLORS.sageLight : COLORS.sage,
          borderRadius: 16,
          padding: "22px 24px",
          marginBottom: 18,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <div>
          <div
            style={{
              fontFamily: "Lora, serif",
              fontSize: 17,
              fontWeight: 600,
              color: todayEntry ? COLORS.sageDark : "white",
              marginBottom: 4,
            }}
          >
            {todayEntry
              ? "Today's check-in complete ✓"
              : "Ready for today's session?"}
          </div>
          {todayEntry && (
            <div style={{ fontSize: 13, color: COLORS.sageDark }}>
              Pain: {todayEntry.painLevel}/10 ·{" "}
              {todayEntry.completedExercises?.length || 0} exercises done
            </div>
          )}
        </div>
        <button
          onClick={onCheckin}
          style={{
            background: todayEntry ? COLORS.sage : "white",
            color: todayEntry ? "white" : COLORS.sage,
            border: "none",
            borderRadius: 10,
            padding: "10px 18px",
            fontWeight: 600,
            fontSize: 14,
            cursor: "pointer",
          }}
        >
          {todayEntry ? "Update" : "Check In →"}
        </button>
      </div>

      <button
        onClick={onCamera}
        style={{
          width: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          background: COLORS.surface,
          border: `1.5px solid ${COLORS.border}`,
          borderRadius: 14,
          padding: "16px 22px",
          marginBottom: 18,
          cursor: "pointer",
          transition: "all 0.2s",
        }}
        onMouseEnter={(e) => { e.currentTarget.style.borderColor = COLORS.sage; e.currentTarget.style.boxShadow = "0 4px 16px rgba(92,122,107,0.1)"; }}
        onMouseLeave={(e) => { e.currentTarget.style.borderColor = COLORS.border; e.currentTarget.style.boxShadow = "none"; }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <div style={{ fontSize: 26 }}>📷</div>
          <div style={{ textAlign: "left" }}>
            <div style={{ fontWeight: 600, fontSize: 14, color: COLORS.text }}>Movement Analysis</div>
            <div style={{ fontSize: 12, color: COLORS.textMuted, marginTop: 2 }}>Live pose · Rep counting · AI feedback</div>
          </div>
        </div>
        <span style={{ color: COLORS.sage, fontSize: 18 }}>›</span>
      </button>

      {milestone && (
        <Section title="Current Milestone">
          <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
            <div
              style={{
                background: COLORS.sage,
                color: "white",
                borderRadius: 8,
                padding: "6px 12px",
                fontSize: 12,
                fontWeight: 600,
                whiteSpace: "nowrap",
              }}
            >
              Week {milestone.week}
            </div>
            <p
              style={{ fontSize: 14, color: COLORS.textMid, lineHeight: 1.55 }}
            >
              {milestone.target}
            </p>
          </div>
        </Section>
      )}

      <Section title="Pain Over Time">
        <MiniChart checkins={checkins} />
      </Section>

      <Section
        title={`Your Program · ${patient.exercises?.length || 0} exercises`}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {(patient.exercises || []).map((ex, i) => (
            <div
              key={i}
              style={{
                background: COLORS.surfaceAlt,
                borderRadius: 10,
                padding: "14px 16px",
                border: `1px solid ${COLORS.border}`,
              }}
            >
              <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8, marginBottom: 4 }}>
                <div style={{ fontWeight: 600 }}>{ex.name}</div>
                <DemoBtn name={ex.name} />
              </div>
              <div
                style={{
                  fontSize: 12,
                  color: COLORS.textMuted,
                  marginBottom: ex.instructions ? 8 : 0,
                }}
              >
                {ex.sets} sets · {ex.reps} reps · {ex.frequency}
              </div>
              {ex.instructions && (
                <div
                  style={{
                    fontSize: 13,
                    color: COLORS.textMid,
                    lineHeight: 1.5,
                  }}
                >
                  {ex.instructions}
                </div>
              )}
            </div>
          ))}
        </div>
        {patient.ptNotes && (
          <div
            style={{
              marginTop: 14,
              background: "#FFF8E7",
              borderRadius: 10,
              padding: "14px 16px",
              border: "1px solid #F0E0A0",
              fontSize: 13,
              color: "#7A6A30",
              lineHeight: 1.5,
            }}
          >
            <strong>PT Notes:</strong> {patient.ptNotes}
          </div>
        )}
      </Section>

      {sorted.length > 0 && (
        <Section title="Recent Sessions">
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {sorted.slice(0, 5).map((c, i) => (
              <div
                key={i}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  padding: "10px 14px",
                  background: COLORS.surface,
                  borderRadius: 10,
                  border: `1px solid ${COLORS.border}`,
                }}
              >
                <div
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: "50%",
                    background: getPainColor(c.painLevel) + "22",
                    color: getPainColor(c.painLevel),
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontFamily: "Lora, serif",
                    fontWeight: 700,
                    fontSize: 15,
                    flexShrink: 0,
                  }}
                >
                  {c.painLevel}
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 13, fontWeight: 500 }}>
                    {formatDate(c.date)}
                  </div>
                  <div style={{ fontSize: 12, color: COLORS.textMuted }}>
                    {getPainLabel(c.painLevel)} ·{" "}
                    {c.completedExercises?.length || 0} exercises
                    {c.notes
                      ? ` · "${c.notes.slice(0, 50)}${c.notes.length > 50 ? "…" : ""}"`
                      : ""}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Section>
      )}
    </div>
  );
}

function CheckinForm({ patient, onSave, onCancel }) {
  const existing = patient.checkins?.find((c) => c.date === today());
  const [pain, setPain] = useState(existing?.painLevel ?? 3);
  const [completed, setCompleted] = useState(
    existing?.completedExercises || [],
  );
  const [notes, setNotes] = useState(existing?.notes || "");
  const [aiTip, setAiTip] = useState("");
  const [loadingTip, setLoadingTip] = useState(false);

  const pColor = getPainColor(pain);

  async function getAITip() {
    setLoadingTip(true);
    try {
      const history = (patient.checkins || [])
        .slice(-5)
        .map((c) => `${c.date}: pain ${c.painLevel}/10`)
        .join(", ");
      const prompt = `You are a supportive physical therapy assistant. A patient with "${patient.condition}" just completed their daily check-in.
Pain today: ${pain}/10 (${getPainLabel(pain)})
Exercises completed: ${completed.length} of ${patient.exercises?.length || 0}
Recent history: ${history || "First session"}
Patient notes: "${notes}"

Write a warm, encouraging 2-3 sentence response. If pain is 7+, gently note this is worth mentioning to their PT. Be specific to their condition.`;
      const tip = await callClaude(prompt, 200);
      setAiTip(tip);
    } catch {
      setAiTip(
        "Great work today! Consistent effort is what drives recovery. Keep it up.",
      );
    }
    setLoadingTip(false);
  }

  return (
    <div className="fade-up">
      <h2
        style={{
          fontFamily: "Lora, serif",
          fontSize: 26,
          fontWeight: 600,
          marginBottom: 24,
        }}
      >
        Today's Check-in
      </h2>

      <Section title="Pain level today">
        <div style={{ textAlign: "center", marginBottom: 20 }}>
          <div
            style={{
              fontFamily: "Lora, serif",
              fontSize: 64,
              fontWeight: 700,
              color: pColor,
              lineHeight: 1,
              transition: "color 0.2s",
            }}
          >
            {pain}
          </div>
          <div
            style={{
              fontSize: 16,
              color: pColor,
              marginTop: 6,
              fontWeight: 500,
            }}
          >
            {getPainLabel(pain)}
          </div>
        </div>
        <input
          type="range"
          min={0}
          max={10}
          value={pain}
          onChange={(e) => setPain(Number(e.target.value))}
          style={{ width: "100%", accentColor: pColor }}
        />
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            fontSize: 11,
            color: COLORS.textMuted,
            marginTop: 8,
          }}
        >
          <span>No pain (0)</span>
          <span>Worst possible (10)</span>
        </div>
      </Section>

      <Section title="Exercises completed today">
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {(patient.exercises || []).map((ex, i) => {
            const done = completed.includes(ex.name);
            return (
              <button
                key={i}
                onClick={() =>
                  setCompleted((prev) =>
                    done
                      ? prev.filter((x) => x !== ex.name)
                      : [...prev, ex.name],
                  )
                }
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  padding: "13px 16px",
                  background: done ? COLORS.sageLight : COLORS.surface,
                  borderRadius: 10,
                  border: `1.5px solid ${done ? COLORS.sage : COLORS.border}`,
                  textAlign: "left",
                  cursor: "pointer",
                  transition: "all 0.15s",
                }}
              >
                <div
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: 6,
                    border: `2px solid ${done ? COLORS.sage : COLORS.border}`,
                    background: done ? COLORS.sage : "transparent",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                    transition: "all 0.15s",
                  }}
                >
                  {done && (
                    <span
                      style={{ color: "white", fontSize: 12, fontWeight: 700 }}
                    >
                      ✓
                    </span>
                  )}
                </div>
                <div style={{ flex: 1 }}>
                  <div
                    style={{
                      fontWeight: 500,
                      fontSize: 14,
                      color: done ? COLORS.sageDark : COLORS.text,
                    }}
                  >
                    {ex.name}
                  </div>
                  <div style={{ fontSize: 12, color: COLORS.textMuted }}>
                    {ex.sets} sets · {ex.reps} reps
                  </div>
                </div>
                <DemoBtn name={ex.name} />
              </button>
            );
          })}
        </div>
        <div style={{ marginTop: 10, fontSize: 13, color: COLORS.textMuted }}>
          {completed.length} of {patient.exercises?.length || 0} completed
        </div>
      </Section>

      <Section title="Notes for your PT">
        <FTextArea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="How did exercises feel? Any new or worsening symptoms?"
          rows={3}
        />
      </Section>

      <Section title="AI Recovery Feedback">
        {aiTip ? (
          <div
            style={{
              background: COLORS.sageLight,
              borderRadius: 12,
              padding: 16,
              fontSize: 14,
              color: COLORS.sageDark,
              lineHeight: 1.65,
              borderLeft: `3px solid ${COLORS.sage}`,
            }}
          >
            ✦ {aiTip}
          </div>
        ) : (
          <SmBtn
            variant="sage"
            onClick={getAITip}
            disabled={loadingTip}
            style={{ fontSize: 14, padding: "9px 16px" }}
          >
            {loadingTip ? (
              <>
                <Spinner /> Getting feedback...
              </>
            ) : (
              "✦ Get AI recovery tip"
            )}
          </SmBtn>
        )}
      </Section>

      <div style={{ display: "flex", gap: 12 }}>
        <Btn
          onClick={() =>
            onSave({
              date: today(),
              painLevel: pain,
              completedExercises: completed,
              notes,
            })
          }
          style={{ flex: 1, padding: 13 }}
        >
          Save Check-in
        </Btn>
        <SmBtn onClick={onCancel} style={{ padding: "13px 20px" }}>
          Cancel
        </SmBtn>
      </div>
    </div>
  );
}
