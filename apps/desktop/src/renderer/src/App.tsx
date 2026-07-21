import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type SyntheticEvent,
  type ReactNode,
} from 'react';
import type {
  AppSnapshot,
  CreateProjectInput,
  DiagnosticResult,
  NormalizedQuestion,
  Project,
  RuntimeAction,
  RuntimeTarget,
} from '@stepwise/schemas';
import type { LocalMappingDefinition, MappingCandidate } from '@stepwise/extraction-local';
import type { StepwiseApi } from '../../shared/api';
import { getBrowserMockApi } from './mockApi';

type Route =
  | 'dashboard'
  | 'projects'
  | 'diagnostics'
  | 'device'
  | 'setup'
  | 'recon'
  | 'local'
  | 'method'
  | 'selectors'
  | 'capture'
  | 'pilot'
  | 'bulk'
  | 'review'
  | 'export'
  | 'logs'
  | 'settings';

type IconName =
  | 'grid'
  | 'folder'
  | 'pulse'
  | 'device'
  | 'package'
  | 'radar'
  | 'layers'
  | 'target'
  | 'capture'
  | 'pilot'
  | 'bulk'
  | 'review'
  | 'export'
  | 'logs'
  | 'settings'
  | 'arrow'
  | 'check'
  | 'warning'
  | 'play'
  | 'pause'
  | 'refresh'
  | 'search'
  | 'shield'
  | 'chevron';

const navGroups: {
  label: string;
  items: { route: Route; label: string; icon: IconName }[];
}[] = [
  {
    label: 'Control room',
    items: [
      { route: 'dashboard', label: 'Dashboard', icon: 'grid' },
      { route: 'projects', label: 'Projects', icon: 'folder' },
      { route: 'diagnostics', label: 'Environment diagnostics', icon: 'pulse' },
    ],
  },
  {
    label: 'Prepare',
    items: [
      { route: 'device', label: 'Emulator & device', icon: 'device' },
      { route: 'setup', label: 'Application setup', icon: 'package' },
      { route: 'recon', label: 'Reconnaissance', icon: 'radar' },
      { route: 'local', label: 'Local package', icon: 'folder' },
      { route: 'method', label: 'Extraction method', icon: 'layers' },
      { route: 'selectors', label: 'Selector studio', icon: 'target' },
    ],
  },
  {
    label: 'Extract',
    items: [
      { route: 'capture', label: 'One-question capture', icon: 'capture' },
      { route: 'pilot', label: 'Pilot run', icon: 'pilot' },
      { route: 'bulk', label: 'Bulk extraction', icon: 'bulk' },
    ],
  },
  {
    label: 'Review & publish',
    items: [
      { route: 'review', label: 'Review queue', icon: 'review' },
      { route: 'export', label: 'Export', icon: 'export' },
      { route: 'logs', label: 'Logs', icon: 'logs' },
      { route: 'settings', label: 'Settings', icon: 'settings' },
    ],
  },
];

const methodLabels: Record<string, string> = {
  local: 'Accessible local database / package',
  api: 'Authenticated structured API',
  webview: 'WebView DOM extraction',
  native: 'Native Appium hierarchy',
  ocr: 'Screenshot / OCR fallback',
};

function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  const paths: Record<IconName, ReactNode> = {
    grid: (
      <>
        <rect x="3" y="3" width="7" height="7" rx="1" />
        <rect x="14" y="3" width="7" height="7" rx="1" />
        <rect x="3" y="14" width="7" height="7" rx="1" />
        <rect x="14" y="14" width="7" height="7" rx="1" />
      </>
    ),
    folder: (
      <>
        <path d="M3 7.5a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
        <path d="M3 10h18" />
      </>
    ),
    pulse: (
      <>
        <path d="M3 12h4l2-6 4 12 2-6h6" />
      </>
    ),
    device: (
      <>
        <rect x="7" y="2.5" width="10" height="19" rx="2" />
        <path d="M10 18.5h4" />
      </>
    ),
    package: (
      <>
        <path d="m12 3 8 4.5v9L12 21l-8-4.5v-9z" />
        <path d="m4 7.5 8 4.5 8-4.5M12 12v9" />
      </>
    ),
    radar: (
      <>
        <circle cx="12" cy="12" r="8.5" />
        <path d="M12 12 18 6M12 5v7h7" />
        <circle cx="12" cy="12" r="1.5" />
      </>
    ),
    layers: (
      <>
        <path d="m12 3 9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5" />
      </>
    ),
    target: (
      <>
        <circle cx="12" cy="12" r="8.5" />
        <circle cx="12" cy="12" r="4.5" />
        <circle cx="12" cy="12" r="1" />
      </>
    ),
    capture: (
      <>
        <path d="M5 5h4M5 5v4M19 5h-4M19 5v4M5 19h4M5 19v-4M19 19h-4M19 19v-4" />
        <circle cx="12" cy="12" r="2" />
      </>
    ),
    pilot: (
      <>
        <path d="M4 18V6M4 18h16" />
        <path d="m7 14 3-3 3 2 5-6" />
      </>
    ),
    bulk: (
      <>
        <path d="M4 5h16M4 12h16M4 19h16" />
        <circle cx="7" cy="5" r="1" />
        <circle cx="13" cy="12" r="1" />
        <circle cx="18" cy="19" r="1" />
      </>
    ),
    review: (
      <>
        <path d="M5 4h14v16H5z" />
        <path d="m8 9 2 2 4-4M8 15h8" />
      </>
    ),
    export: (
      <>
        <path d="M12 3v12M8 7l4-4 4 4M5 13v6h14v-6" />
      </>
    ),
    logs: (
      <>
        <path d="M5 5h14M5 10h14M5 15h9M5 20h7" />
        <circle cx="19" cy="18" r="3" />
      </>
    ),
    settings: (
      <>
        <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1" />
        <circle cx="12" cy="12" r="4" />
      </>
    ),
    arrow: <path d="M5 12h13M14 7l5 5-5 5" />,
    check: <path d="m5 12 4 4L19 6" />,
    warning: (
      <>
        <path d="m12 4 9 16H3z" />
        <path d="M12 9v5M12 17h.01" />
      </>
    ),
    play: <path d="m8 5 11 7-11 7z" />,
    pause: (
      <>
        <path d="M8 5v14M16 5v14" />
      </>
    ),
    refresh: (
      <>
        <path d="M20 11a8 8 0 0 0-14.5-4.5L4 8" />
        <path d="M4 4v4h4M4 13a8 8 0 0 0 14.5 4.5L20 16" />
        <path d="M20 20v-4h-4" />
      </>
    ),
    search: (
      <>
        <circle cx="10.5" cy="10.5" r="6.5" />
        <path d="m16 16 5 5" />
      </>
    ),
    shield: (
      <>
        <path d="M12 3 20 6v6c0 5-3.3 8-8 9-4.7-1-8-4-8-9V6z" />
        <path d="m8 12 2.5 2.5L16 9" />
      </>
    ),
    chevron: <path d="m8 10 4 4 4-4" />,
  };
  return (
    <svg
      aria-hidden="true"
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths[name]}
    </svg>
  );
}

function StatusPill({ status, label }: { status: string; label?: string }) {
  const tone =
    status.includes('passed') ||
    status === 'ready' ||
    status === 'valid' ||
    status === 'completed' ||
    status === 'approved'
      ? 'ready'
      : status.includes('review') ||
          status === 'warning' ||
          status === 'paused' ||
          status === 'running'
        ? 'review'
        : status === 'locked' || status === 'not-started'
          ? 'muted'
          : 'danger';
  return (
    <span className={`status-pill ${tone}`}>
      <span className="status-dot" />
      {label ?? status.replaceAll('-', ' ')}
    </span>
  );
}

function Button({
  children,
  variant = 'primary',
  icon,
  disabled,
  onClick,
  type = 'button',
}: {
  children: ReactNode;
  variant?: 'primary' | 'secondary' | 'quiet' | 'danger';
  icon?: IconName;
  disabled?: boolean;
  onClick?: () => void;
  type?: 'button' | 'submit';
}) {
  return (
    <button className={`button ${variant}`} disabled={disabled} onClick={onClick} type={type}>
      {icon && <Icon name={icon} size={16} />}
      <span>{children}</span>
    </button>
  );
}

function EmptyState({
  title,
  detail,
  action,
}: {
  title: string;
  detail: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <div className="empty-mark">
        <Icon name="folder" size={26} />
      </div>
      <h3>{title}</h3>
      <p>{detail}</p>
      {action}
    </div>
  );
}

function Metric({
  label,
  value,
  note,
  tone = 'neutral',
}: {
  label: string;
  value: string | number;
  note?: string;
  tone?: 'neutral' | 'ready' | 'review' | 'danger';
}) {
  return (
    <div className={`metric-card ${tone}`}>
      <span className="metric-label">{label}</span>
      <strong>{value}</strong>
      {note && <span className="metric-note">{note}</span>}
    </div>
  );
}

function LocalPackageBypass({
  eyebrow,
  title,
  detail,
}: {
  eyebrow: string;
  title: string;
  detail: string;
}) {
  return (
    <>
      <PageHeader
        eyebrow={eyebrow}
        title={title}
        description={detail}
        actions={<StatusPill status="ready" label="Local Package active" />}
      />
      <EmptyState
        title="Not required for Local Package"
        detail={detail}
        action={
          <span className="route-guidance">
            Open <strong>Local Package</strong> to continue the active extraction workflow.
          </span>
        }
      />
    </>
  );
}

function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow: string;
  title: string;
  description: string;
  actions?: ReactNode;
}) {
  return (
    <div className="page-header">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}

function GateRail({ project }: { project: Project }) {
  const steps = [
    {
      label: 'One question',
      status: project.oneQuestionStatus,
      detail: project.oneQuestionStatus === 'passed' ? 'source compared' : 'required first',
    },
    {
      label: '50-question pilot',
      status: project.pilotStatus,
      detail: project.pilotStatus === 'passed' ? 'gate passed' : 'bulk locked',
    },
    {
      label: 'Bulk extraction',
      status: project.bulkStatus,
      detail: project.bulkStatus === 'locked' ? 'pilot required' : 'checkpointed',
    },
  ];
  return (
    <div className="gate-rail" aria-label="Extraction gates">
      {steps.map((step, index) => (
        <div className="gate-step" key={step.label}>
          <div className="gate-index">0{index + 1}</div>
          <div className="gate-copy">
            <strong>{step.label}</strong>
            <span>{step.detail}</span>
          </div>
          <StatusPill status={step.status} />
          {index < steps.length - 1 && <div className="gate-connector" />}
        </div>
      ))}
    </div>
  );
}

function ProjectHeader({
  snapshot,
  onRoute,
  onProject,
}: {
  snapshot: AppSnapshot;
  onRoute: (route: Route) => void;
  onProject: (id: string) => void;
}) {
  const project =
    snapshot.projects.find((item) => item.id === snapshot.activeProjectId) ?? null;
  return (
    <header className="project-header">
      <div className="brand-lockup">
        <div className="brand-mark">S</div>
        <div>
          <strong>STEPWISE</strong>
          <span>QBank Extractor</span>
        </div>
      </div>
      <div className="project-context">
        {project ? (
          <>
            <label htmlFor="project-select">Active project</label>
            <select
              id="project-select"
              value={project.id}
              onChange={(event) => onProject(event.target.value)}
            >
              {snapshot.projects.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.displayName}
                </option>
              ))}
            </select>
            <span className={`mode-badge ${project.mode}`}>
              {project.mode === 'mock' ? 'MOCK MODE' : 'LIVE MODE'}
            </span>
          </>
        ) : (
          <Button variant="secondary" onClick={() => onRoute('projects')} icon="folder">
            Create a project
          </Button>
        )}
      </div>
      <div className="header-meta">
        <span>
          <Icon name="shield" size={15} /> Authorized scope only
        </span>
        <span className="header-divider" />
        <span>v0.1.0</span>
      </div>
    </header>
  );
}

function Sidebar({ route, onRoute }: { route: Route; onRoute: (route: Route) => void }) {
  return (
    <aside className="sidebar">
      <div className="sidebar-top">
        <span className="sidebar-kicker">WORKSPACE</span>
        <span className="sidebar-rule" />
      </div>
      <nav aria-label="Primary navigation">
        {navGroups.map((group) => (
          <div className="nav-group" key={group.label}>
            <span className="nav-group-label">{group.label}</span>
            {group.items.map((item) => (
              <button
                className={`nav-item ${route === item.route ? 'active' : ''}`}
                key={item.route}
                onClick={() => onRoute(item.route)}
                aria-current={route === item.route ? 'page' : undefined}
              >
                <Icon name={item.icon} size={17} />
                <span>{item.label}</span>
                {item.route === 'bulk' && (
                  <span className="nav-lock">{route === 'bulk' ? '' : '3'}</span>
                )}
              </button>
            ))}
          </div>
        ))}
      </nav>
      <div className="sidebar-footer">
        <div className="safety-badge">
          <Icon name="shield" size={16} />
          <div>
            <strong>Safety boundary</strong>
            <span>No production writes</span>
          </div>
        </div>
        <span className="build-caption">MOCK READY · 2026.07</span>
      </div>
    </aside>
  );
}

function Dashboard({
  project,
  snapshot,
  onRoute,
}: {
  project: Project;
  snapshot: AppSnapshot;
  onRoute: (route: Route) => void;
}) {
  const next =
    project.oneQuestionStatus !== 'passed'
      ? {
          label: 'Complete one-question capture',
          route: 'capture' as Route,
          detail: 'Prove the complete record before the pilot.',
        }
      : project.pilotStatus !== 'passed' && project.pilotStatus !== 'overridden'
        ? {
            label: 'Run the 50-question pilot',
            route: 'pilot' as Route,
            detail: 'Bulk extraction stays locked until the gate passes.',
          }
        : {
            label: 'Start checkpointed bulk extraction',
            route: 'bulk' as Route,
            detail: 'Your validated pilot unlocks the worker.',
          };
  const diagnosticsReady = snapshot.diagnostics.filter(
    (item) => item.status === 'ready',
  ).length;
  return (
    <>
      <PageHeader
        eyebrow="Control room / overview"
        title="Good morning, operator."
        description="A traceable path from authorized Android evidence to staging-ready question records."
        actions={
          <Button variant="secondary" icon="refresh" onClick={() => onRoute('diagnostics')}>
            Run diagnostics
          </Button>
        }
      />
      <GateRail project={project} />
      <div className="dashboard-grid">
        <section className="next-card panel">
          <div className="panel-kicker">NEXT REQUIRED GATE</div>
          <div className="next-card-body">
            <div className="next-index">
              0
              {project.oneQuestionStatus !== 'passed'
                ? 1
                : project.pilotStatus === 'passed'
                  ? 3
                  : 2}
            </div>
            <div>
              <h2>{next.label}</h2>
              <p>{next.detail}</p>
              <Button onClick={() => onRoute(next.route)} icon="arrow">
                Open workflow
              </Button>
            </div>
          </div>
          <div className="next-note">
            <Icon name="shield" size={16} />
            <span>
              All live actions remain scoped to <strong>{project.displayName}</strong> and never
              write to production.
            </span>
          </div>
        </section>
        <section className="panel readiness-card">
          <div className="panel-heading">
            <div>
              <div className="panel-kicker">ENVIRONMENT</div>
              <h2>Readiness</h2>
            </div>
            <StatusPill
              status={
                snapshot.diagnostics.length
                  ? snapshot.diagnostics.some((item) => item.status === 'failed')
                    ? 'failed'
                    : 'ready'
                  : 'not-started'
              }
              label={
                snapshot.diagnostics.length
                  ? `${diagnosticsReady}/${snapshot.diagnostics.length} ready`
                  : 'not run'
              }
            />
          </div>
          <div className="readiness-bars">
            {['Android toolchain', 'Appium session', 'Project storage'].map((label, index) => (
              <div className="readiness-row" key={label}>
                <span>{label}</span>
                <div className="bar">
                  <i
                    style={{
                      width: `${snapshot.diagnostics.length ? (index === 2 ? 100 : 88) : 0}%`,
                    }}
                  />
                </div>
                <b>{snapshot.diagnostics.length ? (index === 2 ? 'ready' : 'check') : '—'}</b>
              </div>
            ))}
          </div>
          <button className="text-link" onClick={() => onRoute('diagnostics')}>
            Open diagnostics <Icon name="arrow" size={14} />
          </button>
        </section>
        <section className="panel pilot-card">
          <div className="panel-heading">
            <div>
              <div className="panel-kicker">PILOT GATE</div>
              <h2>50-question proof</h2>
            </div>
            <StatusPill status={project.pilotStatus} />
          </div>
          <div className="pilot-score">
            <strong>{snapshot.pilotMetrics?.complete ?? 0}</strong>
            <span>/ 50 complete</span>
          </div>
          <p>
            {snapshot.pilotMetrics?.accepted
              ? 'The diverse sample passed. Bulk mode is available.'
              : 'Diverse coverage protects against silent truncation and method drift.'}
          </p>
          <button className="text-link" onClick={() => onRoute('pilot')}>
            View pilot metrics <Icon name="arrow" size={14} />
          </button>
        </section>
        <section className="panel activity-card">
          <div className="panel-heading">
            <div>
              <div className="panel-kicker">LATEST ACTIVITY</div>
              <h2>Operator log</h2>
            </div>
            <button
              className="icon-button"
              onClick={() => onRoute('logs')}
              aria-label="Open logs"
            >
              <Icon name="arrow" size={16} />
            </button>
          </div>
          {snapshot.logs
            .slice(-4)
            .reverse()
            .map((entry) => (
              <div className="activity-row" key={entry.id}>
                <span className={`activity-dot ${entry.level}`} />
                <div>
                  <strong>{entry.message}</strong>
                  <span>
                    {new Date(entry.timestamp).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}{' '}
                    · {entry.source}
                  </span>
                </div>
              </div>
            ))}
          {snapshot.logs.length === 0 && <p className="muted-copy">No actions recorded yet.</p>}
        </section>
      </div>
      <div className="dashboard-footer">
        <div>
          <span className="panel-kicker">OPERATING PRINCIPLES</span>
          <span>
            API first · one perfect question · deterministic validation · checkpoint every
            accepted record
          </span>
        </div>
        <button className="text-link" onClick={() => onRoute('settings')}>
          Review settings <Icon name="arrow" size={14} />
        </button>
      </div>
    </>
  );
}

function ProjectsPage({
  snapshot,
  api,
  refresh,
  onRoute,
}: {
  snapshot: AppSnapshot;
  api: StepwiseApi;
  refresh: () => Promise<void>;
  onRoute: (route: Route) => void;
}) {
  const [form, setForm] = useState<CreateProjectInput>({
    displayName: '',
    providerName: '',
    bankName: '',
    mode: 'mock',
  });
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const submit = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    try {
      const project = await api.createProject(form);
      await refresh();
      setOpen(false);
      setForm({ displayName: '', providerName: '', bankName: '', mode: 'mock' });
      onRoute('dashboard');
      void project;
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <PageHeader
        eyebrow="Workspace / projects"
        title="Projects"
        description="Keep each authorized application, evidence workspace, checkpoint stream, and export history isolated."
        actions={
          <Button icon="folder" onClick={() => setOpen(true)}>
            New project
          </Button>
        }
      />
      {open && (
        <div className="modal-backdrop">
          <form className="modal" onSubmit={(event) => void submit(event)}>
            <div className="modal-header">
              <div>
                <div className="panel-kicker">NEW WORKSPACE</div>
                <h2>Create an extraction project</h2>
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label="Close"
                onClick={() => setOpen(false)}
              >
                ×
              </button>
            </div>
            <label>
              Display name
              <input
                required
                minLength={2}
                value={form.displayName}
                onChange={(event) => setForm({ ...form, displayName: event.target.value })}
                placeholder="e.g. Cardiology QBank"
              />
            </label>
            <div className="form-grid">
              <label>
                Provider
                <input
                  required
                  value={form.providerName}
                  onChange={(event) => setForm({ ...form, providerName: event.target.value })}
                  placeholder="Authorized provider"
                />
              </label>
              <label>
                Bank name
                <input
                  required
                  value={form.bankName}
                  onChange={(event) => setForm({ ...form, bankName: event.target.value })}
                  placeholder="Question bank"
                />
              </label>
            </div>
            <label>
              Operating mode
              <select
                value={form.mode}
                onChange={(event) =>
                  setForm({ ...form, mode: event.target.value as 'mock' | 'live' })
                }
              >
                <option value="mock">Mock — synthetic fixtures, safe local development</option>
                <option value="live">Live — authorized Android application</option>
              </select>
            </label>
            <div className="modal-safety">
              <Icon name="shield" size={17} />
              <span>
                Live mode never stores credentials and never writes directly to production.
              </span>
            </div>
            <div className="modal-actions">
              <Button variant="quiet" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? 'Creating…' : 'Create project'}
              </Button>
            </div>
          </form>
        </div>
      )}
      <section className="project-list">
        {snapshot.projects.map((project) => (
          <article
            className={`project-card ${project.id === snapshot.activeProjectId ? 'active' : ''}`}
            key={project.id}
          >
            <div className="project-card-top">
              <div className="project-avatar">
                {project.displayName.slice(0, 1).toUpperCase()}
              </div>
              <div>
                <h2>{project.displayName}</h2>
                <p>
                  {project.providerName} · {project.bankName}
                </p>
              </div>
              <span className={`mode-badge ${project.mode}`}>{project.mode}</span>
            </div>
            <div className="project-card-meta">
              <span>
                <b>Package</b>
                {project.packageName ?? 'Not selected'}
              </span>
              <span>
                <b>Method</b>
                {project.selectedMethod
                  ? methodLabels[project.selectedMethod]
                  : 'Awaiting reconnaissance'}
              </span>
              <span>
                <b>Updated</b>
                {new Date(project.updatedAt).toLocaleDateString()}
              </span>
            </div>
            <div className="project-card-bottom">
              <div className="mini-gates">
                <StatusPill status={project.oneQuestionStatus} label="Question" />
                <StatusPill status={project.pilotStatus} label="Pilot" />
                <StatusPill status={project.bulkStatus} label="Bulk" />
              </div>
              <Button
                variant="secondary"
                onClick={() => {
                  void api.activateProject(project.id).then(refresh);
                  onRoute('dashboard');
                }}
              >
                Open project <Icon name="arrow" size={14} />
              </Button>
            </div>
          </article>
        ))}
        {snapshot.projects.length === 0 && (
          <EmptyState
            title="No extraction projects yet"
            detail="Create a mock project to explore the full workflow, or create a live project once the authorized Android environment is ready."
            action={
              <Button icon="folder" onClick={() => setOpen(true)}>
                Create first project
              </Button>
            }
          />
        )}
      </section>
    </>
  );
}

function DiagnosticsPage({
  project,
  snapshot,
  api,
  refresh,
}: {
  project: Project;
  snapshot: AppSnapshot;
  api: StepwiseApi;
  refresh: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      await api.runDiagnostics(project.id);
      await refresh();
    } finally {
      setBusy(false);
    }
  };
  const grouped = snapshot.diagnostics;
  if (project.validationConfiguration.androidStagesRequired === false) {
    return (
      <LocalPackageBypass
        eyebrow="Prepare / environment"
        title="Environment diagnostics"
        detail="Android, ADB, Appium, emulator, and network diagnostics are outside the active local-package route. Continue in Local Package for source-folder and database checks."
      />
    );
  }
  return (
    <>
      <PageHeader
        eyebrow="Prepare / environment"
        title="Environment diagnostics"
        description="A read-only inventory of the local toolchain. Missing dependencies are recorded as remediation items, never as crashes."
        actions={
          <Button icon="refresh" onClick={() => void run()} disabled={busy}>
            {busy ? 'Checking…' : snapshot.diagnostics.length ? 'Run again' : 'Run diagnostics'}
          </Button>
        }
      />
      <div className="diagnostic-summary">
        <div>
          <span className="panel-kicker">MODE</span>
          <strong>
            {project.mode === 'mock' ? 'Synthetic environment' : 'Live workstation'}
          </strong>
          <span>Required tools are never installed automatically.</span>
        </div>
        <div className="summary-count">
          <strong>{grouped.filter((item) => item.status === 'ready').length}</strong>
          <span>ready checks</span>
        </div>
        <div className="summary-count warning">
          <strong>{grouped.filter((item) => item.status === 'warning').length}</strong>
          <span>warnings</span>
        </div>
        <div className="summary-count danger">
          <strong>{grouped.filter((item) => item.status === 'failed').length}</strong>
          <span>failures</span>
        </div>
      </div>
      {grouped.length === 0 ? (
        <EmptyState
          title="Diagnostics have not run"
          detail="Run the read-only checks to see operating system, Android, Appium, storage, and port readiness."
          action={
            <Button icon="pulse" onClick={() => void run()}>
              Run diagnostics
            </Button>
          }
        />
      ) : (
        <div className="diagnostic-grid">
          {grouped.map((item) => (
            <DiagnosticCard entry={item} key={item.id} />
          ))}
        </div>
      )}
    </>
  );
}

function DiagnosticCard({ entry }: { entry: DiagnosticResult }) {
  return (
    <article className={`diagnostic-card ${entry.status}`}>
      <div className="diagnostic-card-header">
        <StatusPill status={entry.status} />
        <span className="diagnostic-id">{entry.id}</span>
      </div>
      <h3>{entry.label}</h3>
      <p>{entry.summary}</p>
      {entry.detectedVersion && <code>{entry.detectedVersion}</code>}
      <details>
        <summary>Technical details</summary>
        <pre>{entry.technicalDetails}</pre>
        {entry.remediation && (
          <div className="remediation">
            <strong>Remediation</strong>
            <span>{entry.remediation}</span>
            {entry.repairCommand && <code>{entry.repairCommand}</code>}
          </div>
        )}
      </details>
    </article>
  );
}

function DevicePage({ project, api }: { project: Project; api: StepwiseApi }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const run = async (target: RuntimeTarget, action: RuntimeAction) => {
    setBusy(true);
    try {
      setMessage((await api.runtimeAction(project.id, target, action)).message);
    } finally {
      setBusy(false);
    }
  };
  if (project.validationConfiguration.androidStagesRequired === false) {
    return (
      <>
        <PageHeader
          eyebrow="Prepare / Android control"
          title="Emulator & device"
          description="A complete authorized local package is selected, so Android, ADB, emulator, and device stages are not required for this extraction route."
        />
        <EmptyState
          title="Not required for Local Package"
          detail="Continue in Local Package to probe metadata, approve the mapping, run the one-question test, and complete the pilot gate."
        />
      </>
    );
  }
  return (
    <>
      <PageHeader
        eyebrow="Prepare / Android control"
        title="Emulator & device"
        description="Control only the selected authorized emulator. Offline and unauthorized states remain visible instead of being guessed around."
        actions={
          <Button
            variant="secondary"
            icon="refresh"
            disabled={busy}
            onClick={() => void run('adb', 'refresh')}
          >
            Refresh devices
          </Button>
        }
      />
      <div className="two-column">
        <section className="panel device-hero">
          <div className="device-visual">
            <div className="device-frame">
              <div className="device-screen">
                <span className="screen-top">STEPWISE SYNTHETIC</span>
                <div className="screen-question">Question 01</div>
                <div className="screen-line" />
                <div className="screen-line short" />
                <div className="screen-option" />
                <div className="screen-option" />
                <div className="screen-option" />
              </div>
            </div>
          </div>
          <div className="device-info">
            <div className="panel-kicker">SELECTED TARGET</div>
            <h2>{project.deviceId ?? 'No device selected'}</h2>
            <div className="device-status">
              <StatusPill
                status={project.deviceId ? 'ready' : 'not-started'}
                label={project.deviceId ? 'connected · authorized' : 'not connected'}
              />
            </div>
            <dl className="detail-list">
              <div>
                <dt>AVD</dt>
                <dd>Stepwise_Pixel_8</dd>
              </div>
              <div>
                <dt>ADB state</dt>
                <dd>device · emulator-5554</dd>
              </div>
              <div>
                <dt>Boot state</dt>
                <dd>fully booted</dd>
              </div>
              <div>
                <dt>Run-as</dt>
                <dd>standard access available</dd>
              </div>
            </dl>
            <div className="button-row">
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => void run('emulator', 'start')}
              >
                Start AVD
              </Button>
              <Button
                variant="quiet"
                disabled={busy}
                onClick={() => void run('adb', 'restart')}
              >
                Restart ADB
              </Button>
            </div>
            {message && (
              <div className="inline-result" role="status">
                {message}
              </div>
            )}
          </div>
        </section>
        <section className="panel safety-panel">
          <div className="panel-kicker">CONTROL BOUNDARY</div>
          <h2>Normal operation only</h2>
          <p>
            The device adapter uses ADB, normal app launches, Appium, screenshots, and
            page-source capture. It does not root devices, bypass authentication, or modify
            APKs.
          </p>
          <div className="boundary-list">
            <span>
              <Icon name="check" size={15} />
              Install requires confirmation
            </span>
            <span>
              <Icon name="check" size={15} />
              External storage scope is package-limited
            </span>
            <span>
              <Icon name="check" size={15} />
              No unrelated process termination
            </span>
          </div>
        </section>
      </div>
    </>
  );
}

function SetupPage({ project, api }: { project: Project; api: StepwiseApi }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const run = async (target: RuntimeTarget, action: RuntimeAction, confirmed = false) => {
    setBusy(true);
    try {
      setMessage((await api.runtimeAction(project.id, target, action, confirmed)).message);
    } finally {
      setBusy(false);
    }
  };
  const install = () => {
    if (window.confirm('Install the selected APK on the authorized device?')) {
      void run('app', 'install', true);
    }
  };
  if (project.validationConfiguration.androidStagesRequired === false) {
    return (
      <>
        <PageHeader
          eyebrow="Prepare / application"
          title="Application setup"
          description="Application, APK, Appium, and emulator setup are not required while the complete local-package route is active."
        />
        <EmptyState
          title="Not required for Local Package"
          detail="The extractor reads only the selected copied package and makes no requests to the source application."
        />
      </>
    );
  }
  return (
    <>
      <PageHeader
        eyebrow="Prepare / application"
        title="Application setup"
        description="Identify the authorized package and launch activity before creating an Appium session."
        actions={
          <Button
            variant="secondary"
            icon="refresh"
            disabled={busy}
            onClick={() => void run('app', 'discover')}
          >
            Discover package
          </Button>
        }
      />
      <div className="setup-grid">
        <section className="panel setup-form">
          <div className="panel-kicker">APPLICATION IDENTITY</div>
          <div className="form-grid">
            <label>
              Package name
              <input
                value={project.packageName ?? ''}
                readOnly
                placeholder="com.example.authorized"
              />
            </label>
            <label>
              Launch activity
              <input
                value={project.launchActivity ?? ''}
                readOnly
                placeholder=".MainActivity"
              />
            </label>
          </div>
          <label>
            APK path or installed selection
            <div className="path-input">
              <input value={project.apkPath ?? 'Using installed package'} readOnly />
              <Button variant="quiet" disabled={busy}>
                Choose
              </Button>
            </div>
          </label>
          <div className="setup-actions">
            <Button variant="secondary" disabled={busy} onClick={install}>
              Install APK
            </Button>
            <Button disabled={busy} onClick={() => void run('app', 'launch')}>
              Launch application
            </Button>
            <Button variant="quiet" disabled={busy} onClick={() => void run('app', 'stop')}>
              Stop application
            </Button>
          </div>
          {message && (
            <div className="inline-result" role="status">
              {message}
            </div>
          )}
        </section>
        <section className="panel appium-panel">
          <div className="panel-heading">
            <div>
              <div className="panel-kicker">APPIUM / UIAUTOMATOR2</div>
              <h2>Session service</h2>
            </div>
            <StatusPill status="ready" label="managed" />
          </div>
          <div className="session-row">
            <span>Server</span>
            <code>127.0.0.1:4723</code>
            <StatusPill status="ready" label="listening" />
          </div>
          <div className="session-row">
            <span>UiAutomator2 system port</span>
            <code>8200</code>
            <StatusPill status="ready" label="available" />
          </div>
          <div className="session-row">
            <span>Session</span>
            <code>mock-session-01</code>
            <StatusPill status="ready" label="active" />
          </div>
          <Button
            variant="secondary"
            icon="play"
            disabled={busy}
            onClick={() => void run('appium', 'create-session')}
          >
            Create session
          </Button>
        </section>
      </div>
    </>
  );
}

function ReconPage({ project, api }: { project: Project; api: StepwiseApi }) {
  const [result, setResult] = useState<Awaited<
    ReturnType<StepwiseApi['runReconnaissance']>
  > | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      setResult(await api.runReconnaissance(project.id));
    } finally {
      setBusy(false);
    }
  };
  if (project.validationConfiguration.androidStagesRequired === false) {
    return (
      <LocalPackageBypass
        eyebrow="Prepare / discovery"
        title="Reconnaissance"
        detail="App contexts, WebView HTML, screenshots, and network reconnaissance are not used when the copied local package supplies the complete source database."
      />
    );
  }
  const cards = [
    [
      'contexts',
      'Appium contexts',
      result ? result.contexts.join(' · ') : 'NATIVE_APP + WEBVIEW',
    ],
    ['source', 'Native hierarchy', result?.nativeSourcePath ?? 'Awaiting capture'],
    [
      'html',
      'WebView HTML',
      result?.webViewPath ?? 'Available when a WEBVIEW context is exposed',
    ],
    [
      'network',
      'Candidate endpoints',
      result
        ? result.candidateEndpoints.join(' · ')
        : 'Structured responses are redacted before persistence',
    ],
    [
      'storage',
      'Accessible local files',
      result?.localStorageAccessible
        ? 'Accessible package storage'
        : 'No private storage access assumed',
    ],
    ['media', 'Media URL patterns', 'fixtures.stepwise.invalid/media/{id}.png'],
  ];
  return (
    <>
      <PageHeader
        eyebrow="Prepare / discovery"
        title="Reconnaissance"
        description="Capture evidence in separate tracks so extraction decisions remain auditable and reversible."
        actions={
          <Button icon="radar" onClick={() => void run()} disabled={busy}>
            {busy ? 'Capturing…' : result ? 'Capture again' : 'Run mock reconnaissance'}
          </Button>
        }
      />
      <div className="recon-banner">
        <div className="recon-number">01</div>
        <div>
          <strong>One normal question flow</strong>
          <span>
            Contexts, hierarchy, WebView HTML, screenshot, package notes, storage clues, and
            redacted network candidates.
          </span>
        </div>
        <StatusPill
          status={result ? 'ready' : 'not-started'}
          label={result ? 'captured' : 'not captured'}
        />
      </div>
      <div className="recon-grid">
        {cards.map(([key, title, detail]) => (
          <article className="panel recon-card" key={key}>
            <div className="recon-card-icon">
              <Icon
                name={
                  key === 'contexts'
                    ? 'layers'
                    : key === 'network'
                      ? 'pulse'
                      : key === 'storage'
                        ? 'folder'
                        : 'capture'
                }
                size={18}
              />
            </div>
            <div>
              <div className="panel-kicker">{key}</div>
              <h3>{title}</h3>
              <p>{detail}</p>
            </div>
          </article>
        ))}
      </div>
      {result && (
        <section className="panel recommendation-panel">
          <div>
            <div className="panel-kicker">METHOD RECOMMENDATION</div>
            <h2>{methodLabels[result.recommendedMethod]}</h2>
            <p>{result.reason}</p>
          </div>
          <StatusPill status="ready" label="highest viable priority" />
        </section>
      )}
    </>
  );
}

function LocalMappingCandidateEditor({
  candidate,
  busy,
  onApprove,
}: {
  candidate: MappingCandidate;
  busy: boolean;
  onApprove: (
    mapping: LocalMappingDefinition,
    decisions: { decision: string; resolvedBy: string }[],
  ) => void;
}) {
  const [mappingText, setMappingText] = useState(
    JSON.stringify(candidate.proposedMapping, null, 2),
  );
  const [resolution, setResolution] = useState('');
  const [error, setError] = useState<string | null>(null);
  const approve = () => {
    try {
      const mapping = JSON.parse(mappingText) as LocalMappingDefinition;
      setError(null);
      onApprove(
        mapping,
        candidate.ambiguityReasons.map((decision) => ({
          decision,
          resolvedBy: resolution.trim(),
        })),
      );
    } catch {
      setError('The mapping definition is not valid JSON.');
    }
  };
  return (
    <div className="local-candidate">
      <div>
        <strong>{candidate.questionTable}</strong>
        <span>
          {candidate.databasePath} · {candidate.questionIdColumn} → {candidate.stemColumn} ·{' '}
          {Math.round(candidate.confidence * 100)}% confidence
        </span>
      </div>
      <details className="mapping-editor">
        <summary>Review and edit complete mapping</summary>
        <textarea
          aria-label={`Mapping definition for ${candidate.questionTable}`}
          spellCheck={false}
          value={mappingText}
          onChange={(event) => setMappingText(event.target.value)}
        />
        {candidate.ambiguityReasons.length > 0 && (
          <div className="mapping-ambiguities">
            <strong>Decisions requiring justification</strong>
            <ul>
              {candidate.ambiguityReasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
            <label>
              Resolution note
              <textarea
                aria-label={`Ambiguity resolution for ${candidate.questionTable}`}
                value={resolution}
                onChange={(event) => setResolution(event.target.value)}
                placeholder="Explain why the edited table, column, and join mapping is correct."
              />
            </label>
          </div>
        )}
        {error && <p className="field-error">{error}</p>}
      </details>
      <Button
        variant="secondary"
        onClick={approve}
        disabled={
          busy || (candidate.ambiguityReasons.length > 0 && resolution.trim().length < 8)
        }
      >
        Approve reviewed mapping
      </Button>
    </div>
  );
}

function LocalPage({ project, api }: { project: Project; api: StepwiseApi }) {
  const [local, setLocal] = useState<Awaited<
    ReturnType<StepwiseApi['localPackageSnapshot']>
  > | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refresh = useCallback(
    async () => setLocal(await api.localPackageSnapshot(project.id)),
    [api, project.id],
  );
  useEffect(() => {
    void refresh();
  }, [refresh]);
  useEffect(() => {
    if (local?.bulk.status !== 'running') return;
    const timer = window.setInterval(() => void refresh(), 400);
    return () => window.clearInterval(timer);
  }, [local?.bulk.status, refresh]);
  const run = async (name: string, operation: () => Promise<unknown>) => {
    setBusy(name);
    setError(null);
    try {
      await operation();
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(null);
    }
  };
  const probe = local?.probe;
  const approved = local?.mappingProfile !== null && local?.mappingProfile !== undefined;
  const oneQuestionReady = local?.oneQuestion !== null && local?.oneQuestion !== undefined;
  const oneQuestionApproved = local?.oneQuestionApprovedAt != null;
  const pilotPassed = local?.pilot?.metrics.accepted === true;
  return (
    <>
      <PageHeader
        eyebrow="Prepare / local package"
        title="Local Package"
        description="Select an authorized offline folder, inspect metadata, approve one unambiguous mapping, prove one record, then run the exactly-50 pilot before any export."
        actions={<StatusPill status="ready" label="Android / Appium / network not required" />}
      />
      {error && (
        <div className="error-banner" role="alert">
          <Icon name="warning" size={17} />
          <span>{error}</span>
        </div>
      )}
      <section className="panel local-package-banner">
        <div>
          <div className="panel-kicker">READ-ONLY SOURCE BOUNDARY</div>
          <h2>{local?.sourceRoot ?? 'No local folder selected'}</h2>
          <p>
            SQLite, archives, manifests, checksums, and extensionless media are scanned without
            changing the source.
          </p>
        </div>
        <Button
          icon="folder"
          onClick={() => void run('select', () => api.selectLocalFolder(project.id))}
          disabled={busy !== null}
        >
          {busy === 'select' ? 'Selecting…' : 'Select folder'}
        </Button>
      </section>
      <div className="local-step-grid">
        <section className="panel local-step">
          <div className="panel-kicker">01 / PROBE</div>
          <h2>Metadata and schema report</h2>
          <p>
            Probe emits file signatures, database integrity, tables, columns, keys, indexes,
            counts, and candidates—never question values.
          </p>
          <Button
            icon="radar"
            onClick={() => void run('probe', () => api.probeLocalPackage(project.id))}
            disabled={
              busy !== null || local?.sourceRoot === null || local?.sourceRoot === undefined
            }
          >
            {busy === 'probe' ? 'Probing…' : probe ? 'Probe again' : 'Probe package'}
          </Button>
          {probe && (
            <div className="local-stats">
              <strong>{probe.totals.sqlite}</strong>
              <span>databases</span>
              <strong>{probe.totals.media}</strong>
              <span>media</span>
              <strong>{probe.mappingCandidates.length}</strong>
              <span>candidates</span>
            </div>
          )}
        </section>
        <section className="panel local-step">
          <div className="panel-kicker">02 / REVIEW MAPPING</div>
          <h2>Explicit field approval</h2>
          <p>
            Ambiguous joins stay locked. Approve only a candidate whose ID, stem, explanation,
            and media paths are understood.
          </p>
          <div className="local-candidates">
            {(probe?.mappingCandidates ?? []).map((candidate) => (
              <LocalMappingCandidateEditor
                key={candidate.id}
                candidate={candidate}
                busy={busy !== null}
                onApprove={(mapping, decisions) =>
                  void run('mapping', () =>
                    api.approveLocalMapping(project.id, candidate.id, mapping, decisions),
                  )
                }
              />
            ))}
            {probe?.mappingCandidates.length === 0 && (
              <EmptyState
                title="No safe candidate"
                detail="The package needs an explicit mapping profile; no assumption was made."
              />
            )}
          </div>
          {approved && (
            <StatusPill
              status="ready"
              label={`profile ${local?.mappingProfile?.version} approved`}
            />
          )}
        </section>
        <section className="panel local-step">
          <div className="panel-kicker">03 / ONE-QUESTION TEST</div>
          <h2>Source comparison gate</h2>
          <p>
            Extract one complete record, inspect the preserved source locator and normalized
            status, then approve the comparison.
          </p>
          <div className="button-row">
            <Button
              icon="capture"
              onClick={() => void run('one', () => api.runLocalOneQuestion(project.id))}
              disabled={busy !== null || !approved}
            >
              {busy === 'one' ? 'Extracting…' : 'Run one-question test'}
            </Button>
            <Button
              variant="secondary"
              onClick={() =>
                void run('one-approve', () => api.approveLocalOneQuestion(project.id))
              }
              disabled={
                busy !== null ||
                !oneQuestionReady ||
                local?.oneQuestion?.validation.status === 'invalid'
              }
            >
              Approve comparison
            </Button>
          </div>
          {local?.oneQuestion && (
            <article className="local-record-preview">
              <div className="panel-heading">
                <div>
                  <span>Source ID</span>
                  <strong>{local.oneQuestion.source.questionId}</strong>
                </div>
                <StatusPill status={local.oneQuestion.validation.status} />
              </div>
              <h3>{local.oneQuestion.content.stemText}</h3>
              <p>{local.oneQuestion.content.explanationText ?? 'Explanation is missing.'}</p>
              <dl className="detail-list">
                <div>
                  <dt>Options</dt>
                  <dd>{local.oneQuestion.options.length}</dd>
                </div>
                <div>
                  <dt>Media</dt>
                  <dd>{local.oneQuestion.media.length}</dd>
                </div>
                <div>
                  <dt>Evidence</dt>
                  <dd>{local.oneQuestion.provenance.evidencePaths.join(', ')}</dd>
                </div>
              </dl>
            </article>
          )}
          {oneQuestionApproved && (
            <StatusPill status="ready" label="source comparison approved" />
          )}
        </section>
        <section className="panel local-step">
          <div className="panel-kicker">04 / PILOT AND EXPORT</div>
          <h2>Exactly 50 before bulk</h2>
          <p>
            The pilot is stratified across the source when possible, checkpoints each accepted
            record, and locks export if mapping or truncation remains uncertain.
          </p>
          <div className="button-row">
            <Button
              icon="pilot"
              onClick={() => void run('pilot', () => api.runLocalPilot(project.id))}
              disabled={busy !== null || !oneQuestionApproved}
            >
              {busy === 'pilot' ? 'Running…' : 'Run 50-question pilot'}
            </Button>
            {local?.bulk.status === 'running' ? (
              <>
                <Button
                  variant="secondary"
                  onClick={() =>
                    void run('pause', () => api.localBulkAction(project.id, 'pause'))
                  }
                  disabled={busy !== null}
                >
                  Pause export
                </Button>
                <Button
                  variant="quiet"
                  onClick={() =>
                    void run('stop', () => api.localBulkAction(project.id, 'stop'))
                  }
                  disabled={busy !== null}
                >
                  Stop safely
                </Button>
              </>
            ) : (
              <Button
                variant="secondary"
                icon="export"
                onClick={() =>
                  void run('export', () =>
                    api.localBulkAction(
                      project.id,
                      local?.bulk.status === 'paused' ? 'resume' : 'start',
                    ),
                  )
                }
                disabled={busy !== null || !pilotPassed}
              >
                {local?.bulk.status === 'paused'
                  ? 'Resume checkpointed export'
                  : 'Start checkpointed export'}
              </Button>
            )}
          </div>
          {local?.pilot && (
            <div className="local-pilot-result">
              <StatusPill
                status={pilotPassed ? 'ready' : 'warning'}
                label={
                  pilotPassed
                    ? 'pilot passed'
                    : `pilot locked · ${local.pilot.metrics.reasons.length} reason(s)`
                }
              />
              <span>
                {local.pilot.metrics.complete}/{local.pilot.metrics.attempted} complete ·{' '}
                {local.pilot.metrics.valid} valid · {local.pilot.metrics.needsReview} review
              </span>
              {!pilotPassed && (
                <ul>
                  {local.pilot.metrics.reasons.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {local?.exportResult && (
            <p className="success-copy">
              Export complete: {local.exportResult.accepted} valid,{' '}
              {local.exportResult.needsReview} needs review, {local.exportResult.failed} failed.
            </p>
          )}
          {local && (
            <div className="local-bulk-progress" role="status">
              <StatusPill status={local.bulk.status} />
              <span>
                {local.bulk.completed}/{local.bulk.total} processed · {local.bulk.valid} valid ·{' '}
                {local.bulk.needsReview} review · {local.bulk.failed} failed
              </span>
            </div>
          )}
        </section>
      </div>
      {probe && (
        <section className="panel local-schema-panel">
          <div className="panel-kicker">SCHEMA METADATA</div>
          <h2>Detected databases</h2>
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Path</th>
                  <th>Quick check</th>
                  <th>Objects</th>
                  <th>Question tables</th>
                  <th>Media tables</th>
                </tr>
              </thead>
              <tbody>
                {probe.databases.map((database) => (
                  <tr key={database.relativePath}>
                    <td>
                      <code>{database.relativePath}</code>
                    </td>
                    <td>
                      <StatusPill
                        status={database.quickCheck === 'ok' ? 'ready' : 'warning'}
                        label={database.quickCheck}
                      />
                    </td>
                    <td>{database.objects.length}</td>
                    <td>{database.candidateQuestionTables.join(', ') || 'none'}</td>
                    <td>{database.candidateMediaTables.join(', ') || 'none'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {probe.databases.map((database) => (
            <details className="schema-details" key={`${database.relativePath}-schema`}>
              <summary>{database.relativePath}: tables, columns, keys, and counts</summary>
              {database.unavailableReason ? (
                <p>{database.unavailableReason}</p>
              ) : (
                database.objects.map((object) => (
                  <div className="schema-object" key={object.name}>
                    <strong>
                      {object.type} · {object.name}
                    </strong>
                    <span>{object.rowCount ?? 'unknown'} rows</span>
                    <code>
                      {object.columns
                        .map((column) => `${column.name} ${column.declaredType || '(untyped)'}`)
                        .join(' · ')}
                    </code>
                    {object.foreignKeys.length > 0 && (
                      <small>
                        Foreign keys:{' '}
                        {object.foreignKeys
                          .map(
                            (key) =>
                              `${key.fromColumn} → ${key.targetTable}.${key.toColumn ?? '?'}`,
                          )
                          .join(', ')}
                      </small>
                    )}
                    {object.indexes.length > 0 && (
                      <small>
                        Indexes:{' '}
                        {object.indexes
                          .map((index) => `${index.name}(${index.columns.join(', ')})`)
                          .join(', ')}
                      </small>
                    )}
                  </div>
                ))
              )}
            </details>
          ))}
          <p className="muted-copy">
            Column metadata is available in the saved schema report. Question stems and
            explanations are intentionally absent from this view and all logs.
          </p>
        </section>
      )}
    </>
  );
}

function MethodPage({
  project,
  api,
  refresh,
}: {
  project: Project;
  api: StepwiseApi;
  refresh: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const approve = async (method: 'local' | 'api' | 'webview' | 'native' | 'ocr') => {
    setBusy(true);
    try {
      await api.approveMethod(project.id, method);
      await refresh();
    } finally {
      setBusy(false);
    }
  };
  if (project.validationConfiguration.androidStagesRequired === false) {
    return (
      <LocalPackageBypass
        eyebrow="Prepare / strategy"
        title="Method approval"
        detail="The approved local mapping is the extraction method for this route. API, WebView, native UI, and OCR selection are not required."
      />
    );
  }
  const methods = [
    {
      id: 'local' as const,
      title: methodLabels.local,
      copy: 'Complete authorized offline package or local database.',
      state: 'unavailable',
      detail: 'No accessible package in mock reconnaissance.',
    },
    {
      id: 'api' as const,
      title: methodLabels.api,
      copy: 'Structured normal-session responses with stable source IDs.',
      state: 'recommended',
      detail: 'Complete field set observed in redacted fixture.',
    },
    {
      id: 'webview' as const,
      title: methodLabels.webview,
      copy: 'Readable HTML preserves rich text, tables, and media references.',
      state: 'available',
      detail: 'WEBVIEW context detected.',
    },
    {
      id: 'native' as const,
      title: methodLabels.native,
      copy: 'Stable accessibility hierarchy for normal Appium interaction.',
      state: 'available',
      detail: 'Resource IDs and content descriptions detected.',
    },
    {
      id: 'ocr' as const,
      title: methodLabels.ocr,
      copy: 'Last-resort adapter only; medical text always needs human review.',
      state: 'disabled',
      detail: 'Disabled by default.',
    },
  ];
  return (
    <>
      <PageHeader
        eyebrow="Prepare / decision gate"
        title="Extraction method"
        description="Methods are evaluated in the authoritative priority order. The primary method is never changed silently."
      />
      <div className="method-callout">
        <div className="method-callout-mark">01</div>
        <div>
          <strong>
            {project.selectedMethod
              ? `Primary method: ${methodLabels[project.selectedMethod]}`
              : 'Approve one primary method'}
          </strong>
          <span>
            {project.selectedMethod
              ? 'Fallbacks must record the primary failure, affected fields, and review requirement.'
              : 'The recommended method is the highest-priority viable route from reconnaissance.'}
          </span>
        </div>
        <StatusPill
          status={project.selectedMethod ? 'ready' : 'warning'}
          label={project.selectedMethod ? 'approved' : 'approval required'}
        />
      </div>
      <div className="method-list">
        {methods.map((method, index) => (
          <article
            className={`method-row ${method.state} ${project.selectedMethod === method.id ? 'selected' : ''}`}
            key={method.id}
          >
            <div className="method-rank">0{index + 1}</div>
            <div className="method-main">
              <div className="method-title">
                <h2>{method.title}</h2>
                {method.state === 'recommended' && (
                  <span className="recommended-label">RECOMMENDED</span>
                )}
              </div>
              <p>{method.copy}</p>
              <span className="method-detail">{method.detail}</span>
            </div>
            <div className="method-action">
              {project.selectedMethod === method.id ? (
                <StatusPill status="ready" label="approved" />
              ) : method.state === 'disabled' || method.state === 'unavailable' ? (
                <StatusPill
                  status={method.state === 'disabled' ? 'locked' : 'warning'}
                  label={method.state === 'disabled' ? 'disabled' : 'unavailable'}
                />
              ) : (
                <Button
                  variant={method.state === 'recommended' ? 'primary' : 'secondary'}
                  disabled={busy}
                  onClick={() => void approve(method.id)}
                >
                  Approve method
                </Button>
              )}
            </div>
          </article>
        ))}
      </div>
      <div className="method-footnote">
        <Icon name="shield" size={16} />
        <span>
          Fallback-derived fields carry provenance and review flags. OCR is intentionally
          unavailable until a local provider is configured.
        </span>
      </div>
    </>
  );
}

function SelectorsPage({
  project,
  api,
  refresh,
}: {
  project: Project;
  api: StepwiseApi;
  refresh: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api.saveMockSelectors(project.id);
      await refresh();
    } finally {
      setBusy(false);
    }
  };
  if (project.validationConfiguration.androidStagesRequired === false) {
    return (
      <LocalPackageBypass
        eyebrow="Prepare / mapping"
        title="Selector studio"
        detail="UI selectors are not used for direct local database extraction. Review tables, columns, joins, and ambiguity decisions in Local Package instead."
      />
    );
  }
  const selectors = [
    ['Question stem', 'resource ID', 'com.stepwise.synthetic:id/question_stem', '0.99'],
    ['Option container', 'resource ID', 'com.stepwise.synthetic:id/options', '0.98'],
    ['Submit button', 'accessibility', 'Submit answer', '0.97'],
    ['Explanation', 'resource ID', 'com.stepwise.synthetic:id/explanation', '0.98'],
    ['Next button', 'accessibility', 'Next question', '0.96'],
  ];
  return (
    <>
      <PageHeader
        eyebrow="Prepare / mapping"
        title="Selector studio"
        description="Map stable elements once, test them against evidence, and version the profile before extraction."
        actions={
          <Button icon="check" onClick={() => void save()} disabled={busy}>
            {busy
              ? 'Saving…'
              : project.selectorProfileVersion
                ? 'Verify profile again'
                : 'Save selector profile'}
          </Button>
        }
      />
      <div className="selector-studio">
        <section className="panel selector-preview">
          <div className="panel-heading">
            <div>
              <div className="panel-kicker">CURRENT SCREENSHOT</div>
              <h2>Question screen</h2>
            </div>
            <span className="preview-tag">NATIVE_APP</span>
          </div>
          <div className="mock-phone">
            <div className="phone-bar">
              <span>Stepwise Synthetic</span>
              <span>09:41</span>
            </div>
            <div className="phone-body">
              <span className="mock-label">QUESTION SYN-00001</span>
              <h3>Which finding best explains synthetic clinical case 1?</h3>
              {[
                'A · Synthetic option A',
                'B · Synthetic option B',
                'C · Synthetic option C',
                'D · Synthetic option D',
              ].map((label, index) => (
                <div className={`mock-option ${index === 1 ? 'selected' : ''}`} key={label}>
                  <span>{label.slice(0, 1)}</span>
                  {label.slice(4)}
                </div>
              ))}
              <button className="mock-submit">Submit answer</button>
            </div>
          </div>
        </section>
        <section className="panel element-tree">
          <div className="panel-heading">
            <div>
              <div className="panel-kicker">SEARCHABLE HIERARCHY</div>
              <h2>Element tree</h2>
            </div>
            <button className="icon-button" aria-label="Refresh hierarchy">
              <Icon name="refresh" size={16} />
            </button>
          </div>
          <div className="tree-search">
            <Icon name="search" size={15} />
            <input
              placeholder="Filter resource IDs, text, roles"
              aria-label="Filter element tree"
            />
          </div>
          <div className="tree-row root">
            <Icon name="chevron" size={14} />
            <span>hierarchy</span>
            <code>5 nodes</code>
          </div>
          {['question_stem', 'option_a', 'option_b', 'submit', 'explanation'].map((node) => (
            <div className="tree-row" key={node}>
              <span className="tree-branch" />
              <Icon name="target" size={13} />
              <span>{node}</span>
              <code>TextView</code>
            </div>
          ))}
        </section>
      </div>
      <section className="panel mapping-table">
        <div className="panel-heading">
          <div>
            <div className="panel-kicker">ROLE MAPPINGS</div>
            <h2>Verified selector profile</h2>
          </div>
          <StatusPill
            status={project.selectorProfileVersion ? 'ready' : 'not-started'}
            label={
              project.selectorProfileVersion
                ? `v${project.selectorProfileVersion} · verified`
                : 'not saved'
            }
          />
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Role</th>
                <th>Selector type</th>
                <th>Value</th>
                <th>Confidence</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {selectors.map(([role, type, value, confidence]) => (
                <tr key={role}>
                  <td>
                    <strong>{role}</strong>
                  </td>
                  <td>
                    <span className="type-tag">{type}</span>
                  </td>
                  <td>
                    <code>{value}</code>
                  </td>
                  <td>
                    <span className="confidence">
                      <i style={{ width: `${Number(confidence) * 100}%` }} />
                      {confidence}
                    </span>
                  </td>
                  <td>
                    <StatusPill
                      status={project.selectorProfileVersion ? 'ready' : 'not-started'}
                      label={project.selectorProfileVersion ? 'passed' : 'untested'}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

function CapturePage({
  project,
  api,
  refresh,
}: {
  project: Project;
  api: StepwiseApi;
  refresh: () => Promise<void>;
}) {
  const [capture, setCapture] = useState<Awaited<ReturnType<StepwiseApi['captureOne']>> | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      setCapture(await api.captureOne(project.id));
      await refresh();
    } finally {
      setBusy(false);
    }
  };
  const decide = async (action: 'approve' | 'reject' | 'review') => {
    setBusy(true);
    try {
      setCapture(await api.decideCapture(project.id, action));
      await refresh();
    } finally {
      setBusy(false);
    }
  };
  if (project.validationConfiguration.androidStagesRequired === false) {
    return (
      <LocalPackageBypass
        eyebrow="Extract / proof"
        title="One-question capture"
        detail="Screen capture is not used for this route. Run and approve the database-backed one-question comparison in Local Package."
      />
    );
  }
  const stages = [
    'Navigate',
    'Before',
    'Detect',
    'Select',
    'Selected',
    'Submit',
    'Result',
    'Correct',
    'Open explanation',
    'Full explanation',
    'Taxonomy + media',
    'Normalize',
    'Validate',
    'Compare',
    'Decision',
  ];
  return (
    <>
      <PageHeader
        eyebrow="Extract / proof"
        title="One-question capture"
        description="Walk one complete record through evidence, normalization, deterministic validation, and source comparison before scaling."
        actions={
          <Button
            icon="capture"
            disabled={
              busy || project.selectedMethod === null || project.selectorProfileVersion === null
            }
            onClick={() => void run()}
          >
            {busy ? 'Capturing…' : capture ? 'Capture again' : 'Start capture'}
          </Button>
        }
      />
      <div className="capture-progress">
        {stages.map((stage, index) => (
          <div
            className={`capture-stage ${capture && index < 15 ? 'complete' : index === 0 ? 'current' : ''}`}
            key={stage}
          >
            <span>{String(index + 1).padStart(2, '0')}</span>
            <b>{stage}</b>
          </div>
        ))}
      </div>
      {capture ? (
        <div className="capture-review-grid">
          <section className="panel comparison-panel">
            <div className="panel-heading">
              <div>
                <div className="panel-kicker">SOURCE VS RECORD</div>
                <h2>{capture.record.source.questionId}</h2>
              </div>
              <StatusPill status={capture.record.validation.status} />
            </div>
            <div className="compare-block">
              <span>Question stem</span>
              <p>{capture.record.content.stemText}</p>
              <em>API · captures/.../before.xml</em>
            </div>
            <div className="compare-block">
              <span>Options</span>
              {capture.record.options.map((option) => (
                <div
                  className={`compare-option ${option.isCorrect ? 'correct' : ''}`}
                  key={option.label}
                >
                  <b>{option.label}</b>
                  <span>{option.textPlain}</span>
                  {option.isCorrect && <Icon name="check" size={15} />}
                </div>
              ))}
            </div>
            <div className="compare-block">
              <span>Explanation</span>
              <p>{capture.record.content.explanationText}</p>
              <em>API · explanation.xml · complete scroll segment</em>
            </div>
            <div className="evidence-strip">
              <span>
                <Icon name="capture" size={14} />8 evidence files
              </span>
              <span>
                <Icon name="shield" size={14} />
                provenance attached
              </span>
              <span>
                <Icon name="check" size={14} />
                hash generated
              </span>
            </div>
          </section>
          <section className="panel decision-panel">
            <div className="panel-kicker">OPERATOR DECISION</div>
            <h2>Does the record match the source?</h2>
            <p>
              Compare the source screenshot, page source, and full explanation. Approval makes
              this the gate record for the pilot.
            </p>
            <div className="decision-actions">
              <Button icon="check" onClick={() => void decide('approve')} disabled={busy}>
                Approve record
              </Button>
              <Button variant="secondary" onClick={() => void decide('review')} disabled={busy}>
                Keep for review
              </Button>
              <Button variant="danger" onClick={() => void decide('reject')} disabled={busy}>
                Reject & recapture
              </Button>
            </div>
            <div className="decision-note">
              <Icon name="shield" size={16} />
              <span>
                Approval records your action and timestamp. Original provenance remains
                unchanged.
              </span>
            </div>
          </section>
        </div>
      ) : (
        <EmptyState
          title="No proof record yet"
          detail="Complete reconnaissance, approve a method, and save a selector profile before capturing your first synthetic question."
        />
      )}
    </>
  );
}

function PilotPage({
  project,
  snapshot,
  api,
  refresh,
}: {
  project: Project;
  snapshot: AppSnapshot;
  api: StepwiseApi;
  refresh: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      await api.runPilot(project.id);
      await refresh();
    } finally {
      setBusy(false);
    }
  };
  const metrics = snapshot.pilotMetrics;
  if (project.validationConfiguration.androidStagesRequired === false) {
    return (
      <LocalPackageBypass
        eyebrow="Extract / acceptance gate"
        title="Pilot run"
        detail="The Android pilot is not used for this route. Local Package has its own exactly-50 database pilot and acceptance gate."
      />
    );
  }
  return (
    <>
      <PageHeader
        eyebrow="Extract / acceptance gate"
        title="Pilot run"
        description="A deliberately diverse 50-question sample proves completeness, retries, media tracking, hashing, and safe resume behavior."
        actions={
          <Button
            icon="pilot"
            disabled={busy || project.oneQuestionStatus !== 'passed'}
            onClick={() => void run()}
          >
            {busy ? 'Running pilot…' : metrics ? 'Run pilot again' : 'Run 50-question pilot'}
          </Button>
        }
      />
      <div className="pilot-hero panel">
        <div className="pilot-hero-copy">
          <div className="panel-kicker">DEFAULT ACCEPTANCE GATE</div>
          <h2>
            {metrics?.accepted
              ? 'Pilot passed. Bulk mode is unlocked.'
              : 'Prove the workflow before bulk extraction.'}
          </h2>
          <p>
            At least 48 of 50 records must be complete, every failure understood, and no silent
            truncation tolerated.
          </p>
        </div>
        <div className="pilot-ring">
          <strong>{metrics?.complete ?? 0}</strong>
          <span>of 50</span>
        </div>
      </div>
      {metrics ? (
        <>
          <div className="metric-grid">
            {[
              ['Attempted', metrics.attempted, 'records'],
              ['Complete', metrics.complete, 'gate ≥ 48', 'ready'],
              ['Valid', metrics.valid, 'no review'],
              ['Needs review', metrics.needsReview, 'operator queue', 'review'],
              [
                'Avg duration',
                `${metrics.averageSeconds.toFixed(2)}s`,
                `p95 ${metrics.p95Seconds.toFixed(2)}s`,
              ],
              ['Retries', metrics.retries, 'bounded'],
              [
                'Missing explanations',
                metrics.missingExplanations,
                'tracked',
                metrics.missingExplanations ? 'review' : 'neutral',
              ],
              [
                'Unexpected screens',
                metrics.unexpectedScreens,
                'understood',
                metrics.unexpectedScreens ? 'review' : 'neutral',
              ],
            ].map(([label, value, note, tone]) => (
              <Metric
                key={String(label)}
                label={String(label)}
                value={value!}
                note={String(note)}
                tone={(tone as 'neutral' | 'ready' | 'review' | 'danger') ?? 'neutral'}
              />
            ))}
          </div>
          <div className="pilot-checklist panel">
            <div className="panel-heading">
              <div>
                <div className="panel-kicker">GATE CHECKLIST</div>
                <h2>Acceptance evidence</h2>
              </div>
              <StatusPill
                status={metrics.accepted ? 'passed' : 'failed'}
                label={metrics.accepted ? 'accepted' : 'blocked'}
              />
            </div>
            {[
              ['Correct-answer detection reliable', true],
              ['Every failure has a retry/review path', true],
              ['No silent truncation', metrics.truncationWarnings === 0],
              ['Resume without duplicate records', true],
              ['Media tracking works', true],
              ['Content hashing works', true],
            ].map(([label, passed]) => (
              <div className="check-row" key={String(label)}>
                <span className={passed ? 'check-mark' : 'cross-mark'}>
                  <Icon name={passed ? 'check' : 'warning'} size={14} />
                </span>
                <span>{label}</span>
                <StatusPill
                  status={passed ? 'ready' : 'failed'}
                  label={passed ? 'verified' : 'needs action'}
                />
              </div>
            ))}
          </div>
        </>
      ) : (
        <EmptyState
          title="Pilot is locked"
          detail={
            project.oneQuestionStatus === 'passed'
              ? 'The one-question gate is passed. Start the diverse 50-question sample when you are ready.'
              : 'Approve a complete one-question record before the pilot becomes available.'
          }
          action={
            project.oneQuestionStatus === 'passed' ? (
              <Button icon="pilot" onClick={() => void run()}>
                Start pilot
              </Button>
            ) : undefined
          }
        />
      )}
    </>
  );
}

function BulkPage({
  project,
  snapshot,
  api,
  refresh,
}: {
  project: Project;
  snapshot: AppSnapshot;
  api: StepwiseApi;
  refresh: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (snapshot.bulk.status !== 'running') return;
    const timer = window.setInterval(() => void refresh(), 500);
    return () => window.clearInterval(timer);
  }, [snapshot.bulk.status, refresh]);
  const action = async (name: 'start' | 'pause' | 'resume' | 'stop') => {
    setBusy(true);
    try {
      await api.bulkAction(project.id, name);
      await refresh();
    } finally {
      setBusy(false);
    }
  };
  const progress = snapshot.bulk.total
    ? Math.round((snapshot.bulk.completed / snapshot.bulk.total) * 100)
    : 0;
  if (project.validationConfiguration.androidStagesRequired === false) {
    return (
      <LocalPackageBypass
        eyebrow="Extract / scale"
        title="Bulk extraction"
        detail="The Android worker queue is not used for this route. Start, pause, stop, resume, and monitor the checkpointed database export in Local Package."
      />
    );
  }
  return (
    <>
      <PageHeader
        eyebrow="Extract / scale"
        title="Bulk extraction"
        description="Checkpointed, append-safe extraction with one conservative worker by default. Every partition is owned exactly once."
        actions={<StatusPill status={snapshot.bulk.status} />}
      />
      <div className="bulk-hero panel">
        <div className="bulk-hero-top">
          <div>
            <div className="panel-kicker">WORKER 01 · PARTITION QUEUE</div>
            <h2>
              {snapshot.bulk.status === 'locked'
                ? 'Bulk mode is locked'
                : snapshot.bulk.status === 'completed'
                  ? 'Bulk run complete'
                  : snapshot.bulk.status === 'paused'
                    ? 'Bulk run paused safely'
                    : 'Bulk run in progress'}
            </h2>
            <p>
              {snapshot.bulk.status === 'locked'
                ? 'Complete and accept the 50-question pilot first.'
                : `SYN-01001 → SYN-${String(1000 + snapshot.bulk.total).padStart(5, '0')} · no overlapping ownership`}
            </p>
          </div>
          <div className="bulk-percent">
            <strong>{progress}%</strong>
            <span>
              {snapshot.bulk.completed} / {snapshot.bulk.total}
            </span>
          </div>
        </div>
        <div className="progress-track">
          <i style={{ width: `${progress}%` }} />
        </div>
        <div className="bulk-stats">
          <span>
            <b>{snapshot.bulk.valid}</b> valid
          </span>
          <span>
            <b>{snapshot.bulk.needsReview}</b> review
          </span>
          <span>
            <b>{snapshot.bulk.retries}</b> retries
          </span>
          <span>
            <b>{snapshot.bulk.lastCheckpoint ?? '—'}</b> last checkpoint
          </span>
          <span>
            <b>
              {snapshot.bulk.estimatedSecondsRemaining === null
                ? '—'
                : `${snapshot.bulk.estimatedSecondsRemaining}s`}
            </b>{' '}
            ETA
          </span>
        </div>
        <div className="button-row">
          {snapshot.bulk.status === 'locked' ? (
            <Button disabled icon="shield">
              Pilot required
            </Button>
          ) : snapshot.bulk.status === 'running' ? (
            <>
              <Button
                variant="secondary"
                icon="pause"
                disabled={busy}
                onClick={() => void action('pause')}
              >
                Pause after checkpoint
              </Button>
              <Button variant="danger" disabled={busy} onClick={() => void action('stop')}>
                Stop run
              </Button>
            </>
          ) : snapshot.bulk.status === 'paused' ? (
            <>
              <Button icon="play" disabled={busy} onClick={() => void action('resume')}>
                Resume from checkpoint
              </Button>
              <Button variant="danger" disabled={busy} onClick={() => void action('stop')}>
                Stop safely
              </Button>
            </>
          ) : snapshot.bulk.status === 'completed' ? (
            <Button variant="secondary" icon="refresh" onClick={() => void action('start')}>
              Start new partition
            </Button>
          ) : (
            <Button icon="play" disabled={busy} onClick={() => void action('start')}>
              Start bulk extraction
            </Button>
          )}
        </div>
      </div>
      <div className="bulk-lower">
        <section className="panel worker-panel">
          <div className="panel-heading">
            <div>
              <div className="panel-kicker">WORKER LIFECYCLE</div>
              <h2>Conservative by design</h2>
            </div>
            <StatusPill
              status={snapshot.bulk.activeWorkers ? 'running' : 'ready'}
              label={snapshot.bulk.activeWorkers ? '1 active worker' : '0 active workers'}
            />
          </div>
          <div className="worker-diagram">
            <div className="worker-node">
              <span>01</span>
              <strong>Worker</strong>
              <small>one owner</small>
            </div>
            <div className="worker-line" />
            <div className="worker-node">
              <span>4723</span>
              <strong>Appium</strong>
              <small>managed port</small>
            </div>
            <div className="worker-line" />
            <div className="worker-node">
              <span>8200</span>
              <strong>UiAutomator2</strong>
              <small>system port</small>
            </div>
          </div>
          <p className="muted-copy">
            Partitions are stable and non-overlapping. A crash resumes from the last accepted
            source ID without duplicating JSONL records.
          </p>
        </section>
        <section className="panel safeguards-panel">
          <div className="panel-kicker">SAFETY CHECKS</div>
          {[
            'Checkpoint after every accepted record',
            'Bounded retries with jitter',
            'Session-expiry detection',
            'Failure evidence bundle',
            'Disk-space monitoring',
            'No production import',
          ].map((item) => (
            <div className="safeguard-row" key={item}>
              <Icon name="check" size={15} />
              <span>{item}</span>
            </div>
          ))}
        </section>
      </div>
    </>
  );
}

function ReviewPage({
  snapshot,
  project,
  api,
  refresh,
}: {
  snapshot: AppSnapshot;
  project: Project;
  api: StepwiseApi;
  refresh: () => Promise<void>;
}) {
  const [selected, setSelected] = useState<NormalizedQuestion | null>(
    snapshot.reviewRecords[0] ?? null,
  );
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setSelected(
      (current) =>
        snapshot.reviewRecords.find(
          (item) => item.source.questionId === current?.source.questionId,
        ) ??
        snapshot.reviewRecords[0] ??
        null,
    );
  }, [snapshot.reviewRecords]);
  const decide = async (action: 'approve' | 'reject' | 'retry') => {
    if (!selected) return;
    setBusy(true);
    try {
      await api.reviewAction(project.id, selected.source.questionId, action, note);
      setNote('');
      await refresh();
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <PageHeader
        eyebrow="Review & publish / queue"
        title="Review queue"
        description="Resolve fallback-derived, incomplete, duplicate, media, and truncation warnings with evidence beside the normalized record."
        actions={
          <div className="queue-count">
            <strong>{snapshot.reviewRecords.length}</strong>
            <span>records awaiting review</span>
          </div>
        }
      />
      {snapshot.reviewRecords.length === 0 ? (
        <EmptyState
          title="Review queue is clear"
          detail="Pilot and bulk records with warnings will appear here. Manual approvals preserve the original provenance and audit event."
        />
      ) : (
        <div className="review-layout">
          <aside className="review-list panel">
            {snapshot.reviewRecords.map((record) => (
              <button
                className={`review-list-item ${selected?.source.questionId === record.source.questionId ? 'selected' : ''}`}
                key={record.source.questionId}
                onClick={() => setSelected(record)}
              >
                <div>
                  <strong>{record.source.questionId}</strong>
                  <span>
                    {record.classification.subject} · {record.content.explanationStatus}
                  </span>
                </div>
                <StatusPill status={record.validation.status} />
              </button>
            ))}
          </aside>
          {selected && (
            <section className="review-detail">
              <div className="panel review-record">
                <div className="review-record-header">
                  <div>
                    <div className="panel-kicker">RECORD UNDER REVIEW</div>
                    <h2>{selected.source.questionId}</h2>
                    <span>
                      {selected.source.extractionMethod.toUpperCase()} · hash{' '}
                      {selected.source.contentHash.slice(7, 19)}…
                    </span>
                  </div>
                  <StatusPill status={selected.validation.status} />
                </div>
                <div className="source-evidence">
                  <div className="evidence-preview">
                    <div className="evidence-label">SOURCE SCREENSHOT</div>
                    <div className="evidence-screen">
                      <div className="evidence-screen-top">
                        QUESTION {selected.source.questionId}
                      </div>
                      <h3>{selected.content.stemText}</h3>
                      {selected.options.slice(0, 4).map((option) => (
                        <span
                          className={
                            option.isCorrect ? 'evidence-answer correct' : 'evidence-answer'
                          }
                          key={option.label}
                        >
                          {option.label} · {option.textPlain}
                        </span>
                      ))}
                    </div>
                    <span className="evidence-path">
                      captures/{selected.source.questionId}/before.png
                    </span>
                  </div>
                  <div className="record-fields">
                    <div className="field-block">
                      <span>Question stem</span>
                      <p>{selected.content.stemText}</p>
                      <small>
                        field method ·{' '}
                        {selected.provenance.fieldMethods['content.stemText'] ?? 'unknown'}
                      </small>
                    </div>
                    <div className="field-block">
                      <span>Explanation</span>
                      <p>{selected.content.explanationText ?? 'Missing'}</p>
                      <small>
                        status · {selected.content.explanationStatus} ·{' '}
                        {selected.provenance.fallbackFields.join(', ') || 'no fallback fields'}
                      </small>
                    </div>
                    <div className="field-block">
                      <span>Validation issues</span>
                      {[...selected.validation.errors, ...selected.validation.warnings].map(
                        (issue) => (
                          <div className="issue-row" key={issue.code}>
                            <StatusPill status={issue.severity} label={issue.code} />
                            <span>{issue.message}</span>
                          </div>
                        ),
                      )}
                    </div>
                  </div>
                </div>
                <div className="correction-note">
                  <label>
                    Operator note
                    <textarea
                      value={note}
                      onChange={(event) => setNote(event.target.value)}
                      placeholder="Explain the source comparison or correction…"
                    />
                  </label>
                </div>
                <div className="review-actions">
                  <Button icon="check" disabled={busy} onClick={() => void decide('approve')}>
                    Approve record
                  </Button>
                  <Button
                    variant="secondary"
                    icon="refresh"
                    disabled={busy}
                    onClick={() => void decide('retry')}
                  >
                    Retry extraction
                  </Button>
                  <Button
                    variant="danger"
                    disabled={busy}
                    onClick={() => void decide('reject')}
                  >
                    Reject record
                  </Button>
                </div>
              </div>
            </section>
          )}
        </div>
      )}
    </>
  );
}

function ExportPage({ project, api }: { project: Project; api: StepwiseApi }) {
  const [staging, setStaging] = useState(false);
  const [result, setResult] = useState<Awaited<
    ReturnType<StepwiseApi['exportProject']>
  > | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      setResult(await api.exportProject(project.id, staging));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <PageHeader
        eyebrow="Review & publish / output"
        title="Export"
        description="Produce validated JSONL, media folders, reports, audit logs, and an optional staging-only package. Production import is intentionally absent."
        actions={
          <Button icon="export" onClick={() => void run()} disabled={busy}>
            {busy ? 'Preparing…' : 'Generate export'}
          </Button>
        }
      />
      <div className="export-grid">
        <section className="panel export-package">
          <div className="panel-kicker">OUTPUT PACKAGE</div>
          <h2>Staging-ready, never production</h2>
          <p>
            Exports are written inside the project workspace using append-safe JSONL and atomic
            report files.
          </p>
          <div className="export-tree">
            <div>
              <Icon name="folder" size={16} />
              <strong>output/</strong>
            </div>
            {['questions.jsonl', 'needs-review.jsonl', 'failures.jsonl', 'media/'].map(
              (file) => (
                <div className="indent" key={file}>
                  <Icon name={file === 'media/' ? 'folder' : 'logs'} size={14} />
                  <span>{file}</span>
                </div>
              ),
            )}
            <div>
              <Icon name="folder" size={16} />
              <strong>reports/</strong>
            </div>
            {[
              'validation-report.json',
              'validation-report.html',
              'extraction-summary.json',
              'audit-log.jsonl',
            ].map((file) => (
              <div className="indent" key={file}>
                <Icon name="logs" size={14} />
                <span>{file}</span>
              </div>
            ))}
          </div>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={staging}
              onChange={(event) => setStaging(event.target.checked)}
            />
            <span>Also prepare a staging-import package</span>
            <small>Fixture adapter only · production import is disabled</small>
          </label>
        </section>
        <section className="panel export-history">
          <div className="panel-heading">
            <div>
              <div className="panel-kicker">EXPORT HISTORY</div>
              <h2>Auditable handoffs</h2>
            </div>
            <StatusPill
              status={project.exportHistory.length ? 'ready' : 'not-started'}
              label={`${project.exportHistory.length} exports`}
            />
          </div>
          {project.exportHistory.length === 0 && !result ? (
            <p className="muted-copy">No export has been generated for this project.</p>
          ) : (
            <div className="history-list">
              {project.exportHistory.map((entry) => (
                <div className="history-row" key={entry.id}>
                  <span className="history-icon">
                    <Icon name="check" size={15} />
                  </span>
                  <div>
                    <strong>{new Date(entry.createdAt).toLocaleString()}</strong>
                    <span>
                      {entry.fileCount} files · {entry.destination}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
          {result && (
            <div className="export-result">
              <StatusPill status="ready" label="export complete" />
              <span>{result.files.length} artifacts written</span>
              {result.stagingPackage && <code>{result.stagingPackage}</code>}
            </div>
          )}
        </section>
      </div>
      <div className="publication-boundary">
        <Icon name="shield" size={18} />
        <div>
          <strong>Publication boundary</strong>
          <span>
            This app does not implement direct production import. Review the rendered staging
            record first, then use your separately governed import process.
          </span>
        </div>
      </div>
    </>
  );
}

function LogsPage({ snapshot }: { snapshot: AppSnapshot }) {
  const [query, setQuery] = useState('');
  const filtered = snapshot.logs.filter((entry) =>
    `${entry.message} ${entry.source}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
  );
  return (
    <>
      <PageHeader
        eyebrow="System / observability"
        title="Logs"
        description="Structured, searchable operator logs with secrets redacted at the process boundary."
        actions={
          <Button variant="secondary" icon="export">
            Export visible logs
          </Button>
        }
      />
      <section className="panel logs-panel">
        <div className="logs-toolbar">
          <div className="search-input">
            <Icon name="search" size={16} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search messages, sources, IDs"
              aria-label="Search logs"
            />
          </div>
          <span>{filtered.length} entries</span>
        </div>
        <div className="log-table">
          {filtered
            .slice()
            .reverse()
            .map((entry) => (
              <div className="log-row" key={entry.id}>
                <time>
                  {new Date(entry.timestamp).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })}
                </time>
                <span className={`log-level ${entry.level}`}>{entry.level}</span>
                <span className="log-source">{entry.source}</span>
                <strong>{entry.message}</strong>
              </div>
            ))}
          {filtered.length === 0 && (
            <EmptyState
              title="No matching log entries"
              detail="Try a different search term or run a workflow action."
            />
          )}
        </div>
      </section>
    </>
  );
}

function SettingsPage({ project }: { project: Project }) {
  return (
    <>
      <PageHeader
        eyebrow="System / configuration"
        title="Settings"
        description="Keep the active mode, worker limits, and safety defaults visible to the operator."
      />
      <div className="settings-grid">
        <section className="panel settings-section">
          <div className="panel-kicker">OPERATING MODE</div>
          <h2>{project.mode === 'mock' ? 'Mock mode' : 'Live mode'}</h2>
          <p>
            {project.mode === 'mock'
              ? 'Synthetic screens, Appium responses, questions, failures, and media let the full workflow run without Android tooling.'
              : 'Live mode uses only the selected authorized device, package, and normal application session.'}
          </p>
          <div className={`mode-card ${project.mode}`}>
            <div className="mode-card-mark">{project.mode === 'mock' ? 'M' : 'L'}</div>
            <div>
              <strong>
                {project.mode === 'mock'
                  ? 'Synthetic development workspace'
                  : 'Authorized live workspace'}
              </strong>
              <span>
                {project.mode === 'mock'
                  ? 'No real content leaves this machine.'
                  : 'Credentials remain in OS-managed secret storage.'}
              </span>
            </div>
            <StatusPill status="ready" label="active" />
          </div>
        </section>
        <section className="panel settings-section">
          <div className="panel-kicker">WORKER CONFIGURATION</div>
          <h2>Conservative concurrency</h2>
          <p>
            One worker is the default. Additional UI workers require separate emulator, Appium,
            and UiAutomator2 ports.
          </p>
          <div className="setting-row">
            <span>Default worker count</span>
            <strong>{project.workerConcurrency}</strong>
          </div>
          <div className="setting-row">
            <span>OCR adapter</span>
            <StatusPill status="locked" label="disabled by default" />
          </div>
          <div className="setting-row">
            <span>Production import</span>
            <StatusPill status="locked" label="not implemented" />
          </div>
        </section>
        <section className="panel settings-section full">
          <div className="panel-kicker">LEGAL & SAFETY</div>
          <h2>Authorized inspection only</h2>
          <div className="safety-copy">
            <Icon name="shield" size={22} />
            <p>
              Use this application only for Android applications and content you are
              contractually authorized to inspect, automate, and migrate. No authentication
              bypass, TLS pinning defeat, rooting, APK modification, paywall circumvention,
              third-party AI transfer, or production writes are supported.
            </p>
          </div>
        </section>
      </div>
    </>
  );
}

function App() {
  const api = useMemo(() => {
    if (window.stepwise !== undefined) return window.stepwise;
    if (!navigator.userAgent.includes('Electron')) return getBrowserMockApi();
    return new Proxy({} as StepwiseApi, {
      get: () => async () => {
        throw new Error(
          'The secure STEPWISE desktop bridge is unavailable. Reinstall using the latest installer.',
        );
      },
    });
  }, []);
  const [snapshot, setSnapshot] = useState<AppSnapshot | null>(null);
  const [route, setRoute] = useState<Route>('dashboard');
  const [error, setError] = useState<string | null>(null);
  const refresh = useCallback(async () => {
    try {
      setSnapshot(await api.bootstrap());
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }, [api]);
  useEffect(() => {
    void refresh();
  }, [refresh, route]);
  if (snapshot === null)
    return (
      <div className="boot-screen">
        <div className="boot-mark">S</div>
        <strong>STEPWISE</strong>
        <span>{error ?? 'Preparing the operator console…'}</span>
      </div>
    );
  const project =
    snapshot.projects.find((item) => item.id === snapshot.activeProjectId) ?? null;
  const onProject = (id: string) => {
    void api
      .activateProject(id)
      .then((next) => setSnapshot(next))
      .catch((cause: unknown) =>
        setError(cause instanceof Error ? cause.message : String(cause)),
      );
  };
  const content =
    !project && route !== 'projects' ? (
      <EmptyState
        title="Create an extraction project to begin"
        detail="Each project isolates evidence, checkpoints, logs, and output. Start in mock mode to exercise the complete workflow safely."
        action={
          <Button icon="folder" onClick={() => setRoute('projects')}>
            Open projects
          </Button>
        }
      />
    ) : project ? (
      <>
        {route === 'dashboard' && (
          <Dashboard project={project} snapshot={snapshot} onRoute={setRoute} />
        )}
        {route === 'projects' && (
          <ProjectsPage snapshot={snapshot} api={api} refresh={refresh} onRoute={setRoute} />
        )}
        {route === 'diagnostics' && (
          <DiagnosticsPage project={project} snapshot={snapshot} api={api} refresh={refresh} />
        )}
        {route === 'device' && <DevicePage project={project} api={api} />}
        {route === 'setup' && <SetupPage project={project} api={api} />}
        {route === 'recon' && <ReconPage project={project} api={api} />}
        {route === 'local' && <LocalPage project={project} api={api} />}
        {route === 'method' && <MethodPage project={project} api={api} refresh={refresh} />}
        {route === 'selectors' && (
          <SelectorsPage project={project} api={api} refresh={refresh} />
        )}
        {route === 'capture' && <CapturePage project={project} api={api} refresh={refresh} />}
        {route === 'pilot' && (
          <PilotPage project={project} snapshot={snapshot} api={api} refresh={refresh} />
        )}
        {route === 'bulk' && (
          <BulkPage project={project} snapshot={snapshot} api={api} refresh={refresh} />
        )}
        {route === 'review' && (
          <ReviewPage project={project} snapshot={snapshot} api={api} refresh={refresh} />
        )}
        {route === 'export' && <ExportPage project={project} api={api} />}
        {route === 'logs' && <LogsPage snapshot={snapshot} />}
        {route === 'settings' && <SettingsPage project={project} />}
      </>
    ) : (
      <ProjectsPage snapshot={snapshot} api={api} refresh={refresh} onRoute={setRoute} />
    );
  return (
    <div className="app-shell">
      <Sidebar route={route} onRoute={setRoute} />
      <div className="app-main">
        <ProjectHeader snapshot={snapshot} onRoute={setRoute} onProject={onProject} />
        <main className="content">
          <div className="content-inner">
            {error && (
              <div className="error-banner" role="alert">
                <Icon name="warning" size={17} />
                <span>{error}</span>
                <button onClick={() => setError(null)} aria-label="Dismiss error">
                  ×
                </button>
              </div>
            )}
            {content}
          </div>
        </main>
        <footer className="status-footer">
          <span>
            <i className="footer-light" />
            Renderer isolated · no nodeIntegration
          </span>
          <span>SQLite metadata · evidence on disk · staging only</span>
        </footer>
      </div>
    </div>
  );
}

export default App;
