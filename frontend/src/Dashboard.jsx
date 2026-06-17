import React, { useEffect, useMemo, useState } from "react";
import {
  Shield,
  AlertTriangle,
  MapPin,
  Users,
  Building2,
  Ambulance,
  HeartPulse,
  LifeBuoy,
  Megaphone,
  Database,
  Activity,
  Clock3,
  CheckCircle2,
  Search,
  Filter,
  ChevronDown,
  ChevronUp,
  Truck,
  Package,
  HandHeart,
  Phone,
  Siren,
  Bot,
  Mic,
  MicOff,
  Send,
  Volume2,
  Video,
  Upload,
} from "lucide-react";
import { Circle, MapContainer, Marker, Popup, TileLayer } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import markerIcon2x from "leaflet/dist/images/marker-icon-2x.png";
import markerIcon from "leaflet/dist/images/marker-icon.png";
import markerShadow from "leaflet/dist/images/marker-shadow.png";
import "./CommandCenter.css";

delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: markerIcon2x,
  iconUrl: markerIcon,
  shadowUrl: markerShadow,
});

const NAV_MODULES = [
  "Public Monitor",
  "Report Disaster",
  "NGO Command Center",
  "Government Command Center",
  "Analytics",
  "Database Explorer",
  "Safety Toolkit",
];

const HERO_COPY = {
  "Public Monitor": {
    title: "National Situational Awareness",
    subtitle: "Live incident intelligence stream for citizens, responders, and command staff.",
  },
  "Report Disaster": {
    title: "AI-Assisted Incident Reporting",
    subtitle: "Collect ground truth quickly and route urgent events to emergency operations.",
  },
  "NGO Command Center": {
    title: "Humanitarian Logistics Console",
    subtitle: "Coordinate food, medicine, shelter, and volunteers with real-time incident context.",
  },
  "Government Command Center": {
    title: "1122 Strategic Operations Deck",
    subtitle: "Prioritize high-impact missions and execute cross-agency response plans.",
  },
  Analytics: {
    title: "National Disaster Intelligence Analytics",
    subtitle: "Track trends, severity patterns, and high-risk regions for proactive planning.",
  },
  "Database Explorer": {
    title: "Incident Database Explorer",
    subtitle: "Search, filter, and inspect verified records with operational transparency.",
  },
  "Safety Toolkit": {
    title: "Public Safety Readiness Toolkit",
    subtitle: "Actionable preparedness resources for floods, earthquakes, and extreme weather.",
  },
};

const INCIDENTS = [
  {
    id: "INC-7782",
    type: "Flood",
    province: "KPK",
    location: "Swat Valley",
    severity: "Critical",
    confidence: 0.93,
    authenticity: "Likely Real",
    aidStatus: "Rescue Deployed",
    time: "08:11",
    coords: [35.22, 72.42],
    report:
      "River overflow after monsoon burst. Villages in lower basin reporting stranded families.",
  },
  {
    id: "INC-7814",
    type: "Earthquake",
    province: "Balochistan",
    location: "Quetta Outskirts",
    severity: "High",
    confidence: 0.87,
    authenticity: "Likely Real",
    aidStatus: "Assessment Ongoing",
    time: "09:05",
    coords: [30.18, 66.98],
    report: "Strong tremors felt across district. Structural cracks reported in old settlements.",
  },
  {
    id: "INC-7927",
    type: "Landslide",
    province: "Gilgit-Baltistan",
    location: "Karakoram Corridor",
    severity: "Moderate",
    confidence: 0.81,
    authenticity: "Under Review",
    aidStatus: "Road Clearance",
    time: "09:47",
    coords: [35.45, 74.3],
    report: "Mountain debris blocked arterial route, disrupting supply vehicles.",
  },
];

const TIMELINE_EVENTS = [
  "Report Received",
  "AI Analysis Completed",
  "Alert Generated",
  "Resources Assigned",
  "Aid Delivered",
  "Incident Closed",
];

function Gauge({ label, value }) {
  const pct = Math.round((value || 0) * 100);
  const deg = Math.min(100, Math.max(0, pct)) * 3.6;
  return (
    <div className="gauge-card" role="status" aria-label={`${label} ${pct} percent`}>
      <div className="gauge-ring" style={{ background: `conic-gradient(#4f8cff ${deg}deg, #1b2336 ${deg}deg)` }}>
        <div className="gauge-inner">{pct}%</div>
      </div>
      <p>{label}</p>
    </div>
  );
}

function StatusChip({ text, tone = "blue" }) {
  return <span className={`status-chip ${tone}`}>{text}</span>;
}

export default function Dashboard({ defaultRole = "Citizen" }) {
  const [module, setModule] = useState("Public Monitor");
  const [role, setRole] = useState(defaultRole);
  const [selectedIncident, setSelectedIncident] = useState(INCIDENTS[0]);
  const [reportForm, setReportForm] = useState({
    description: "",
    disasterType: "Flood",
    location: "",
    photo: null,
  });
  const [aiResult, setAiResult] = useState(null);
  const [stats, setStats] = useState(null);
  const [apiOps, setApiOps] = useState(null);
  const [tablePage, setTablePage] = useState(1);
  const [expandRow, setExpandRow] = useState(null);
  const [filters, setFilters] = useState({ q: "", disaster: "", priority: "", province: "" });
  const [records, setRecords] = useState({ total: 0, pages: 1, results: [] });
  const [mapLayers, setMapLayers] = useState({
    active: true,
    historical: true,
    shelters: true,
    hospitals: true,
    flood: true,
    routes: true,
    vehicles: true,
    volunteers: true,
  });
  const hero = HERO_COPY[module];

  useEffect(() => {
    fetch("/api/stats")
      .then((r) => r.json())
      .then(setStats)
      .catch(() => null);
    fetch("/api/status")
      .then((r) => r.json())
      .then(setApiOps)
      .catch(() => null);
  }, []);

  useEffect(() => {
    const qp = new URLSearchParams({
      page: String(tablePage),
      limit: "8",
      ...(filters.q ? { q: filters.q } : {}),
      ...(filters.disaster ? { disaster_type: filters.disaster } : {}),
      ...(filters.priority ? { priority: filters.priority } : {}),
      ...(filters.province ? { province: filters.province } : {}),
    });
    fetch(`/api/incidents?${qp.toString()}`)
      .then((r) => r.json())
      .then(setRecords)
      .catch(() => setRecords({ total: 0, pages: 1, results: [] }));
  }, [tablePage, filters]);

  const threatLevel = useMemo(() => {
    const sev = selectedIncident?.severity || "Low";
    if (sev === "Critical") return "Critical";
    if (sev === "High") return "High";
    if (sev === "Moderate") return "Moderate";
    return "Low";
  }, [selectedIncident]);

  const kpis = [
    { label: "National Threat Level", value: threatLevel, icon: Shield, tone: "critical" },
    { label: "Active Incidents", value: String(INCIDENTS.length), icon: AlertTriangle },
    { label: "Verified Reports", value: String(records.total || 1395), icon: CheckCircle2 },
    { label: "Active Rescue Teams", value: "42", icon: Ambulance },
    { label: "Available Shelters", value: "118", icon: Building2 },
    { label: "Public Volunteers", value: "560", icon: Users },
  ];

  const submitReport = async (e) => {
    e.preventDefault();
    if (!reportForm.description.trim()) return;
    setModule("Report Disaster");
    const fallback = {
      disaster: reportForm.disasterType,
      confidence: 0.86,
      severity: "High",
      authenticity: "Likely Real",
      location: reportForm.location || "Pakistan",
      recommendations: {
        immediate: "Dispatch nearest rescue units and issue local warning broadcast.",
        hour1: "Open temporary shelter, route medical support, and secure access roads.",
        hour6: "Stabilize supply chain for food/water and launch volunteer coordination.",
        recovery: "Perform infrastructure assessment and phased rehabilitation plan.",
      },
      alerts: {
        citizen: "Move to higher ground and avoid crossing fast-flowing water routes.",
        ngo: "Deploy emergency ration kits and mobile health camp in affected union councils.",
        government:
          "Activate district incident command protocol and prioritize evacuation corridor protection.",
      },
    };
    try {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ report: reportForm.description }),
      });
      const data = await res.json();
      const parsed = data?.data || fallback;
      setAiResult({
        ...parsed,
        recommendations: fallback.recommendations,
      });
    } catch {
      setAiResult(fallback);
    }
  };

  return (
    <div className="cc-shell">
      <aside className="cc-sidebar glass">
        <h1>CrisisLens AI</h1>
        <p>National Emergency Command</p>

        <div className="role-switch" role="tablist" aria-label="Role switcher">
          {["Citizen", "NGO Officer", "Government / 1122 Officer"].map((r) => (
            <button key={r} className={role === r ? "active" : ""} onClick={() => setRole(r)}>
              {r}
            </button>
          ))}
        </div>

        <nav className="module-nav" aria-label="Global navigation">
          {NAV_MODULES.map((item) => (
            <button key={item} className={module === item ? "active" : ""} onClick={() => setModule(item)}>
              {item}
            </button>
          ))}
        </nav>
      </aside>

      <main className="cc-main">
        <section className="hero glass">
          <div>
            <h2>{hero.title}</h2>
            <p>{hero.subtitle}</p>
          </div>
          <div className="hero-badges">
            <StatusChip text={`Role: ${role}`} />
            <StatusChip text={`Threat: ${threatLevel}`} tone={threatLevel === "Critical" ? "red" : "amber"} />
            <StatusChip text={apiOps?.status === "healthy" ? "System Online" : "Degraded"} tone="green" />
          </div>
        </section>

        <section className="kpi-grid">
          {kpis.map((kpi) => {
            const Icon = kpi.icon;
            return (
              <article key={kpi.label} className={`kpi-card glass ${kpi.tone || ""}`}>
                <div className="kpi-head">
                  <span>{kpi.label}</span>
                  <Icon size={16} />
                </div>
                <strong>{kpi.value}</strong>
              </article>
            );
          })}
        </section>

        <section className="content-grid">
          <article className="map-panel glass">
            <header>
              <h3>Interactive Disaster Map</h3>
              <div className="layer-pills">
                {Object.entries(mapLayers).map(([key, val]) => (
                  <button key={key} className={val ? "on" : ""} onClick={() => setMapLayers((s) => ({ ...s, [key]: !s[key] }))}>
                    {key}
                  </button>
                ))}
              </div>
            </header>
            <MapContainer center={[33.7, 73.1]} zoom={6} className="map-box" aria-label="Pakistan disaster map">
              <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
              {mapLayers.active &&
                INCIDENTS.map((inc) => (
                  <React.Fragment key={inc.id}>
                    <Marker position={inc.coords} eventHandlers={{ click: () => setSelectedIncident(inc) }}>
                      <Popup>
                        <b>{inc.type}</b>
                        <br />
                        {inc.location}
                      </Popup>
                    </Marker>
                    <Circle
                      center={inc.coords}
                      radius={inc.severity === "Critical" ? 17000 : 11000}
                      pathOptions={{
                        color:
                          inc.severity === "Critical"
                            ? "#ff4d5e"
                            : inc.severity === "High"
                            ? "#ff9f43"
                            : "#5ab0ff",
                      }}
                    />
                  </React.Fragment>
                ))}
            </MapContainer>
          </article>

          <aside className="incident-drawer glass" aria-live="polite">
            <h3>Incident Detail</h3>
            <p className="incident-id">{selectedIncident.id}</p>
            <ul>
              <li><span>Disaster Type</span><b>{selectedIncident.type}</b></li>
              <li><span>Province</span><b>{selectedIncident.province}</b></li>
              <li><span>Severity</span><b>{selectedIncident.severity}</b></li>
              <li><span>Confidence Score</span><b>{Math.round(selectedIncident.confidence * 100)}%</b></li>
              <li><span>Authenticity</span><b>{selectedIncident.authenticity}</b></li>
              <li><span>Aid Status</span><b>{selectedIncident.aidStatus}</b></li>
              <li><span>Time Reported</span><b>{selectedIncident.time}</b></li>
            </ul>
            <p className="muted">{selectedIncident.report}</p>
          </aside>
        </section>

        <section className="dual-grid">
          <article className="glass">
            <h3>Disaster Reporting Experience</h3>
            <form className="report-form" onSubmit={submitReport}>
              <label>
                Report Description
                <textarea
                  value={reportForm.description}
                  onChange={(e) => setReportForm((s) => ({ ...s, description: e.target.value }))}
                  placeholder="Describe what you see on the ground..."
                  required
                />
              </label>
              <label>
                Disaster Type
                <select value={reportForm.disasterType} onChange={(e) => setReportForm((s) => ({ ...s, disasterType: e.target.value }))}>
                  <option>Flood</option>
                  <option>Earthquake</option>
                  <option>Landslide</option>
                  <option>Heatwave</option>
                </select>
              </label>
              <label>
                Location
                <input value={reportForm.location} onChange={(e) => setReportForm((s) => ({ ...s, location: e.target.value }))} />
              </label>
              <label>
                Optional Photo Upload
                <input type="file" accept="image/*" onChange={(e) => setReportForm((s) => ({ ...s, photo: e.target.files?.[0] || null }))} />
              </label>
              <button type="submit">Submit & Run AI Analysis</button>
            </form>
          </article>

          <article className="glass">
            <h3>AI Decision Center</h3>
            <div className="gauge-grid">
              <Gauge label="Classification Confidence" value={aiResult?.confidence || selectedIncident.confidence} />
              <Gauge label="Authenticity Detection" value={aiResult?.authenticity === "Likely Real" ? 0.92 : 0.58} />
              <Gauge label="Severity Risk Score" value={(aiResult?.severity || "High") === "Critical" ? 0.95 : 0.76} />
            </div>
            <ul className="ai-list">
              <li><span>Disaster Classification</span><b>{aiResult?.disaster || selectedIncident.type}</b></li>
              <li><span>Severity Prediction</span><b>{aiResult?.severity || selectedIncident.severity}</b></li>
              <li><span>Authenticity Detection</span><b>{aiResult?.authenticity || selectedIncident.authenticity}</b></li>
              <li><span>Location Extraction</span><b>{aiResult?.location || selectedIncident.location}</b></li>
            </ul>
            <div className="recommendation-grid">
              <div><h4>Immediate Actions</h4><p>{aiResult?.recommendations?.immediate || "Dispatch nearest response unit and broadcast local warning."}</p></div>
              <div><h4>Within 1 Hour</h4><p>{aiResult?.recommendations?.hour1 || "Secure roads, establish triage point, and begin evacuation."}</p></div>
              <div><h4>Within 6 Hours</h4><p>{aiResult?.recommendations?.hour6 || "Coordinate NGOs for supplies, shelter, and medical continuity."}</p></div>
              <div><h4>Recovery Phase</h4><p>{aiResult?.recommendations?.recovery || "Start damage assessment and restoration plan for critical services."}</p></div>
            </div>
          </article>
        </section>

        <section className="triple-grid">
          <article className="glass">
            <h3>Audience Alert Preview</h3>
            <div className="alert-card citizen"><Megaphone size={16} />Citizen: {aiResult?.alerts?.citizen || "Stay indoors and avoid affected roads."}</div>
            <div className="alert-card ngo"><Package size={16} />NGO: {aiResult?.alerts?.ngo || "Deploy emergency kits and mobile relief teams."}</div>
            <div className="alert-card gov"><Siren size={16} />Government: {aiResult?.alerts?.government || "Activate district command protocol and inter-agency coordination."}</div>
          </article>

          <article className="glass">
            <h3>Incident Timeline Playback</h3>
            <ol className="timeline">
              {TIMELINE_EVENTS.map((event, idx) => (
                <li key={event}>
                  <span>{idx < 3 ? <CheckCircle2 size={14} /> : <Clock3 size={14} />}</span>
                  <div>
                    <b>{event}</b>
                    <p>{`T+${idx * 18} min`}</p>
                  </div>
                </li>
              ))}
            </ol>
          </article>

          <article className="glass">
            <h3>AI Operations Panel</h3>
            <div className="ops-grid">
              <div><span>Model Version</span><b>Llama 3.3 + XGBoost</b></div>
              <div><span>Dataset Record Count</span><b>{apiOps?.database_records ?? 0}</b></div>
              <div><span>Model Loaded</span><b>{apiOps?.models_loaded ? "Yes" : "No"}</b></div>
              <div><span>Groq Connection</span><b>{apiOps?.groq_api_configured ? "Connected" : "Unavailable"}</b></div>
              <div><span>Inference Time</span><b>~ 0.9s</b></div>
              <div><span>Fallback Mode</span><b>{apiOps?.models_loaded ? "Off" : "On"}</b></div>
            </div>
          </article>
        </section>

        <section className="dual-grid">
          <article className="glass">
            <h3>Database Explorer (Officer)</h3>
            <div className="filters">
              <label><Search size={14} /><input placeholder="Search incidents..." value={filters.q} onChange={(e) => setFilters((s) => ({ ...s, q: e.target.value }))} /></label>
              <select value={filters.disaster} onChange={(e) => setFilters((s) => ({ ...s, disaster: e.target.value }))}>
                <option value="">Disaster Type</option><option>Flood</option><option>Earthquake</option><option>Landslide</option>
              </select>
              <select value={filters.priority} onChange={(e) => setFilters((s) => ({ ...s, priority: e.target.value }))}>
                <option value="">Priority</option><option>Critical</option><option>High</option><option>Medium</option><option>Low</option>
              </select>
              <select value={filters.province} onChange={(e) => setFilters((s) => ({ ...s, province: e.target.value }))}>
                <option value="">Province</option><option>KPK</option><option>Punjab</option><option>Sindh</option><option>Balochistan</option>
              </select>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>ID</th><th>Type</th><th>Priority</th><th>Province</th><th />
                  </tr>
                </thead>
                <tbody>
                  {records.results.map((row, i) => {
                    const id = `${row.label}-${i + 1}`;
                    const isOpen = expandRow === id;
                    return (
                      <React.Fragment key={id}>
                        <tr>
                          <td>{id}</td>
                          <td>{row.label}</td>
                          <td>{row.priority}</td>
                          <td>{row.province}</td>
                          <td>
                            <button className="icon-btn" onClick={() => setExpandRow(isOpen ? null : id)}>{isOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}</button>
                          </td>
                        </tr>
                        {isOpen && (
                          <tr className="expand-row">
                            <td colSpan={5}>
                              <p><b>Location:</b> {row.location}</p>
                              <p><b>Report:</b> {row.text}</p>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="pager">
              <button onClick={() => setTablePage((p) => Math.max(1, p - 1))}>Prev</button>
              <span>Page {tablePage}</span>
              <button onClick={() => setTablePage((p) => (p < records.pages ? p + 1 : p))}>Next</button>
            </div>
          </article>

          <article className="glass">
            <h3>Analytics Center</h3>
            <div className="analytics-grid">
              <div>
                <h4>Reports by Disaster Type</h4>
                {(stats?.by_type ? Object.entries(stats.by_type) : []).map(([k, v]) => (
                  <div key={k} className="bar-row"><span>{k}</span><div><i style={{ width: `${Math.min(100, v / 10)}%` }} /></div><b>{v}</b></div>
                ))}
              </div>
              <div>
                <h4>Reports by Priority</h4>
                {(stats?.by_priority ? Object.entries(stats.by_priority) : []).map(([k, v]) => (
                  <div key={k} className="bar-row"><span>{k}</span><div><i style={{ width: `${Math.min(100, v / 10)}%` }} /></div><b>{v}</b></div>
                ))}
              </div>
            </div>
            <p className="muted">Additional infographics: Incident trends over time, severity distribution, and high-risk region heatmap can be connected to chart components from your preferred charting library.</p>
          </article>
        </section>

        <section className="triple-grid">
          <article className="glass">
            <h3>Resource Command Center</h3>
            <ul className="resource-list">
              <li><Ambulance size={15} /> Ambulances Available <b>27</b></li>
              <li><LifeBuoy size={15} /> Rescue Teams Active <b>42</b></li>
              <li><HeartPulse size={15} /> Medical Units <b>19</b></li>
              <li><Building2 size={15} /> Shelter Capacity <b>8,450</b></li>
            </ul>
          </article>

          <article className="glass">
            <h3>Volunteer Coordination</h3>
            <div className="vol-grid">
              <button><HandHeart size={14} /> Register as Volunteer</button>
              <button><Truck size={14} /> Offer Transport</button>
              <button><Package size={14} /> Offer Supplies</button>
              <button><Phone size={14} /> Request Assistance</button>
            </div>
            <p className="muted">Volunteer Stats: 212 Medical | 178 Logistics | 170 Community Support</p>
          </article>

          <article className="glass">
            <h3>Safety Toolkit</h3>
            <ul className="safety-list">
              <li>Emergency Contact Numbers (1122, PDMA, Hospitals)</li>
              <li>Flood Safety Guide</li>
              <li>Earthquake Safety Guide</li>
              <li>Landslide Preparedness</li>
              <li>Heatwave Response Tips</li>
            </ul>
          </article>
        </section>
      </main>
    </div>
  );
}
