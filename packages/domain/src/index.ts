import type {
  BulkSnapshot,
  DiagnosticResult,
  ExtractionMethod,
  NormalizedQuestion,
  PilotMetrics,
  Project,
  SelectorProfile,
} from '@stepwise/schemas';

export type OperationalError = {
  code: string;
  message: string;
  technicalDetails?: string;
  recoverable: boolean;
  remediation?: string;
  cause?: unknown;
};

export type Result<T> = { ok: true; value: T } | { ok: false; error: OperationalError };

export function ok<T>(value: T): Result<T> {
  return { ok: true, value };
}

export function err<T = never>(error: OperationalError): Result<T> {
  return { ok: false, error };
}

export const EXTRACTION_METHOD_PRIORITY: readonly {
  id: Exclude<ExtractionMethod, 'hybrid'>;
  rank: number;
  title: string;
  description: string;
  enabledByDefault: boolean;
}[] = [
  {
    id: 'local',
    rank: 1,
    title: 'Accessible local database or package',
    description:
      'Reads an authorized, normally accessible offline cache or downloaded package.',
    enabledByDefault: true,
  },
  {
    id: 'api',
    rank: 2,
    title: 'Authenticated structured API',
    description: 'Uses structured responses from the normal authorized application session.',
    enabledByDefault: true,
  },
  {
    id: 'webview',
    rank: 3,
    title: 'WebView DOM extraction',
    description: 'Captures readable HTML from an Appium-exposed WebView context.',
    enabledByDefault: true,
  },
  {
    id: 'native',
    rank: 4,
    title: 'Native Appium accessibility hierarchy',
    description: 'Uses stable native accessibility selectors and explicit screen states.',
    enabledByDefault: true,
  },
  {
    id: 'ocr',
    rank: 5,
    title: 'Screenshot / OCR fallback',
    description:
      'Adapter-only fallback for otherwise inaccessible fields; disabled by default.',
    enabledByDefault: false,
  },
];

export type MethodAvailability = {
  method: Exclude<ExtractionMethod, 'hybrid'>;
  available: boolean;
  evidence: string;
  unavailableReason: string | null;
};

export function recommendExtractionMethod(
  availability: readonly MethodAvailability[],
): MethodAvailability | null {
  const availableByMethod = new Map(availability.map((item) => [item.method, item]));
  for (const method of EXTRACTION_METHOD_PRIORITY) {
    const candidate = availableByMethod.get(method.id);
    if (candidate?.available === true && method.enabledByDefault) return candidate;
  }
  return null;
}

export type ScreenState =
  | 'login'
  | 'home'
  | 'question'
  | 'selected-answer'
  | 'submitted-result'
  | 'explanation'
  | 'loading'
  | 'error'
  | 'subscription'
  | 'session-expired'
  | 'unexpected';

const screenRules: readonly { state: ScreenState; patterns: readonly RegExp[] }[] = [
  { state: 'session-expired', patterns: [/session\s+expired/iu, /sign\s+in\s+again/iu] },
  {
    state: 'subscription',
    patterns: [/subscription/iu, /upgrade\s+to\s+continue/iu, /paywall/iu],
  },
  { state: 'login', patterns: [/log\s*in/iu, /sign\s*in/iu, /password/iu] },
  { state: 'loading', patterns: [/loading/iu, /please\s+wait/iu, /progressbar/iu] },
  { state: 'error', patterns: [/something\s+went\s+wrong/iu, /network\s+error/iu] },
  { state: 'explanation', patterns: [/explanation/iu, /educational\s+objective/iu] },
  { state: 'submitted-result', patterns: [/correct\s+answer/iu, /your\s+answer/iu] },
  { state: 'selected-answer', patterns: [/selected=['"]true/iu, /selected\s+answer/iu] },
  { state: 'question', patterns: [/question[_\s-]?stem/iu, /option[_\s-]?[a-f]/iu] },
  { state: 'home', patterns: [/dashboard/iu, /question\s+bank/iu, /home/iu] },
];

export function classifyScreen(source: string): ScreenState {
  const normalized = source.slice(0, 1_000_000);
  for (const rule of screenRules) {
    if (rule.patterns.some((pattern) => pattern.test(normalized))) return rule.state;
  }
  return 'unexpected';
}

export type PilotGateInput = {
  metrics: PilotMetrics;
  correctAnswerReliable: boolean;
  failuresUnderstood: boolean;
  retryPathsDocumented: boolean;
  silentTruncationDetected: boolean;
  resumeVerified: boolean;
  mediaTrackingVerified: boolean;
  hashingVerified: boolean;
};

export function evaluatePilotGate(input: PilotGateInput): {
  accepted: boolean;
  reasons: string[];
} {
  const reasons: string[] = [];
  if (input.metrics.attempted !== 50)
    reasons.push('The pilot must attempt exactly 50 questions.');
  if (input.metrics.complete < 48)
    reasons.push('Fewer than 48 complete records were captured.');
  if (!input.correctAnswerReliable) reasons.push('Correct-answer detection is not reliable.');
  if (!input.failuresUnderstood) reasons.push('At least one failure has no understood cause.');
  if (!input.retryPathsDocumented)
    reasons.push('At least one failure lacks a retry or review path.');
  if (input.silentTruncationDetected) reasons.push('Possible silent truncation was detected.');
  if (!input.resumeVerified) reasons.push('Resume without duplication was not verified.');
  if (!input.mediaTrackingVerified) reasons.push('Media tracking was not verified.');
  if (!input.hashingVerified) reasons.push('Content hashing was not verified.');
  return { accepted: reasons.length === 0, reasons };
}

export type ExtractionAdapter = {
  readonly method: Exclude<ExtractionMethod, 'hybrid'>;
  probe(): Promise<MethodAvailability>;
  extract(reference: string): Promise<Result<NormalizedQuestion>>;
};

export type ProjectRepository = {
  list(): Promise<Project[]>;
  get(id: string): Promise<Project | null>;
  save(project: Project): Promise<void>;
};

export type RuntimeSnapshot = {
  project: Project;
  diagnostics: DiagnosticResult[];
  selectorProfile: SelectorProfile | null;
  pilotMetrics: PilotMetrics | null;
  bulk: BulkSnapshot;
};

export type SecretStore = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
};

export class MemorySecretStore implements SecretStore {
  readonly #values = new Map<string, string>();

  async get(key: string): Promise<string | null> {
    return this.#values.get(key) ?? null;
  }

  async set(key: string, value: string): Promise<void> {
    this.#values.set(key, value);
  }

  async delete(key: string): Promise<void> {
    this.#values.delete(key);
  }
}
