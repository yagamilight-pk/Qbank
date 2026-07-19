import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import type { ProjectRepository } from '@stepwise/domain';
import {
  createProjectInputSchema,
  projectSchema,
  selectorProfileSchema,
  type CreateProjectInput,
  type Project,
  type SelectorProfile,
} from '@stepwise/schemas';

const migrations: readonly { version: number; sql: string }[] = [
  {
    version: 1,
    sql: `
      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS audit_events (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        event_type TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES projects(id)
      );
      CREATE INDEX IF NOT EXISTS audit_events_project_created
        ON audit_events(project_id, created_at);
      CREATE TABLE IF NOT EXISTS workflow_state (
        project_id TEXT NOT NULL,
        state_key TEXT NOT NULL,
        state_json TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY(project_id, state_key),
        FOREIGN KEY (project_id) REFERENCES projects(id)
      );
      CREATE TABLE IF NOT EXISTS selector_profiles (
        project_id TEXT NOT NULL,
        version TEXT NOT NULL,
        profile_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY(project_id, version),
        FOREIGN KEY (project_id) REFERENCES projects(id)
      );
      CREATE TABLE IF NOT EXISTS corrections (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        question_id TEXT NOT NULL,
        field_path TEXT NOT NULL,
        original_json TEXT NOT NULL,
        corrected_json TEXT NOT NULL,
        note TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES projects(id)
      );
    `,
  },
];

function ensureRelativeSegment(value: string): void {
  if (
    value.length === 0 ||
    isAbsolute(value) ||
    value === '..' ||
    value.includes('../') ||
    value.includes('..\\')
  ) {
    throw new Error(`Unsafe workspace path segment: ${value}`);
  }
}

export function resolveWithin(root: string, ...segments: string[]): string {
  for (const segment of segments) ensureRelativeSegment(segment);
  const absoluteRoot = resolve(root);
  const target = resolve(absoluteRoot, ...segments);
  const pathFromRoot = relative(absoluteRoot, target);
  if (pathFromRoot.startsWith('..') || isAbsolute(pathFromRoot)) {
    throw new Error('Resolved path escapes the project workspace.');
  }
  return target;
}

async function writeAtomic(path: string, data: string | Uint8Array): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temporaryPath = `${path}.${process.pid}.${randomUUID()}.tmp`;
  await writeFile(temporaryPath, data);
  await rename(temporaryPath, path);
}

export class ProjectStore implements ProjectRepository {
  readonly #database: DatabaseSync;
  readonly #workspaceRoot: string;

  constructor(databasePath: string, workspaceRoot: string) {
    if (!isAbsolute(databasePath) || !isAbsolute(workspaceRoot)) {
      throw new Error('Project database and workspace paths must be absolute.');
    }
    this.#workspaceRoot = workspaceRoot;
    this.#database = new DatabaseSync(databasePath);
    this.#database.exec(
      'PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;',
    );
    this.#migrate();
  }

  #migrate(): void {
    this.#database.exec(
      'CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL);',
    );
    const appliedRows = this.#database
      .prepare('SELECT version FROM schema_migrations')
      .all() as {
      version: number;
    }[];
    const applied = new Set(appliedRows.map((row) => row.version));
    for (const migration of migrations) {
      if (applied.has(migration.version)) continue;
      this.#database.exec('BEGIN IMMEDIATE;');
      try {
        this.#database.exec(migration.sql);
        this.#database
          .prepare('INSERT INTO schema_migrations(version, applied_at) VALUES (?, ?)')
          .run(migration.version, new Date().toISOString());
        this.#database.exec('COMMIT;');
      } catch (error) {
        this.#database.exec('ROLLBACK;');
        throw error;
      }
    }
  }

  async create(input: CreateProjectInput): Promise<Project> {
    const validInput = createProjectInputSchema.parse(input);
    const id = randomUUID();
    const timestamp = new Date().toISOString();
    const outputDirectory = this.projectPath(id, 'output');
    const project: Project = {
      id,
      displayName: validInput.displayName,
      providerName: validInput.providerName,
      bankName: validInput.bankName,
      createdAt: timestamp,
      updatedAt: timestamp,
      mode: validInput.mode,
      apkPath: null,
      installedPackage: null,
      packageName: validInput.mode === 'mock' ? 'com.stepwise.synthetic' : null,
      launchActivity: validInput.mode === 'mock' ? '.MainActivity' : null,
      deviceId: validInput.mode === 'mock' ? 'mock-emulator-5554' : null,
      outputDirectory,
      selectedMethod: null,
      selectedMethodApprovedAt: null,
      selectorProfileVersion: null,
      oneQuestionStatus: 'not-started',
      pilotStatus: 'locked',
      bulkStatus: 'locked',
      workerConcurrency: 1,
      validationConfiguration: {},
      exportHistory: [],
    };
    await this.createWorkspace(id);
    await this.save(project);
    await this.appendAudit(id, 'project.created', {
      displayName: project.displayName,
      providerName: project.providerName,
      bankName: project.bankName,
      mode: project.mode,
    });
    return project;
  }

  async createWorkspace(projectId: string): Promise<void> {
    for (const directory of [
      'captures',
      'failures',
      'media',
      'output',
      'reports',
      'logs',
      'reconnaissance',
      'checkpoints',
      'network-fixtures',
    ]) {
      await mkdir(this.projectPath(projectId, directory), { recursive: true });
    }
  }

  projectPath(projectId: string, ...segments: string[]): string {
    ensureRelativeSegment(projectId);
    return resolveWithin(this.#workspaceRoot, projectId, ...segments);
  }

  async writeEvidence(
    projectId: string,
    relativePath: string,
    data: string | Uint8Array,
  ): Promise<string> {
    ensureRelativeSegment(relativePath);
    const target = this.projectPath(projectId, relativePath);
    await writeAtomic(target, data);
    return target;
  }

  async list(): Promise<Project[]> {
    const rows = this.#database
      .prepare('SELECT json FROM projects ORDER BY updated_at DESC')
      .all() as {
      json: string;
    }[];
    return rows.map((row) => projectSchema.parse(JSON.parse(row.json)));
  }

  async get(id: string): Promise<Project | null> {
    const row = this.#database.prepare('SELECT json FROM projects WHERE id = ?').get(id) as
      { json: string } | undefined;
    return row === undefined ? null : projectSchema.parse(JSON.parse(row.json));
  }

  async save(input: Project): Promise<void> {
    const project = projectSchema.parse({ ...input, updatedAt: new Date().toISOString() });
    this.#database
      .prepare(
        `INSERT INTO projects(id, json, created_at, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at`,
      )
      .run(project.id, JSON.stringify(project), project.createdAt, project.updatedAt);
  }

  async update(id: string, update: (project: Project) => Project): Promise<Project> {
    this.#database.exec('BEGIN IMMEDIATE;');
    try {
      const row = this.#database.prepare('SELECT json FROM projects WHERE id = ?').get(id) as
        { json: string } | undefined;
      if (row === undefined) throw new Error(`Project ${id} was not found.`);
      const current = projectSchema.parse(JSON.parse(row.json));
      const next = projectSchema.parse({
        ...update(current),
        id,
        updatedAt: new Date().toISOString(),
      });
      this.#database
        .prepare('UPDATE projects SET json = ?, updated_at = ? WHERE id = ?')
        .run(JSON.stringify(next), next.updatedAt, id);
      this.#database.exec('COMMIT;');
      return next;
    } catch (error) {
      this.#database.exec('ROLLBACK;');
      throw error;
    }
  }

  async saveWorkflowState(projectId: string, key: string, value: unknown): Promise<void> {
    this.#database
      .prepare(
        `INSERT INTO workflow_state(project_id, state_key, state_json, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(project_id, state_key)
         DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at`,
      )
      .run(projectId, key, JSON.stringify(value), new Date().toISOString());
  }

  async getWorkflowState<T>(projectId: string, key: string): Promise<T | null> {
    const row = this.#database
      .prepare('SELECT state_json FROM workflow_state WHERE project_id = ? AND state_key = ?')
      .get(projectId, key) as { state_json: string } | undefined;
    return row === undefined ? null : (JSON.parse(row.state_json) as T);
  }

  async saveSelectorProfile(projectId: string, input: SelectorProfile): Promise<void> {
    const profile = selectorProfileSchema.parse(input);
    this.#database
      .prepare(
        `INSERT INTO selector_profiles(project_id, version, profile_json, created_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(project_id, version) DO UPDATE SET profile_json = excluded.profile_json`,
      )
      .run(projectId, profile.version, JSON.stringify(profile), profile.createdAt);
  }

  async latestSelectorProfile(projectId: string): Promise<SelectorProfile | null> {
    const row = this.#database
      .prepare(
        'SELECT profile_json FROM selector_profiles WHERE project_id = ? ORDER BY created_at DESC LIMIT 1',
      )
      .get(projectId) as { profile_json: string } | undefined;
    return row === undefined ? null : selectorProfileSchema.parse(JSON.parse(row.profile_json));
  }

  async appendAudit(projectId: string, eventType: string, payload: unknown): Promise<void> {
    this.#database
      .prepare(
        'INSERT INTO audit_events(id, project_id, event_type, payload_json, created_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run(
        randomUUID(),
        projectId,
        eventType,
        JSON.stringify(payload),
        new Date().toISOString(),
      );
  }

  async listAudit(projectId: string): Promise<Record<string, unknown>[]> {
    const rows = this.#database
      .prepare(
        'SELECT id, event_type, payload_json, created_at FROM audit_events WHERE project_id = ? ORDER BY created_at',
      )
      .all(projectId) as {
      id: string;
      event_type: string;
      payload_json: string;
      created_at: string;
    }[];
    return rows.map((row) => ({
      id: row.id,
      type: row.event_type,
      payload: JSON.parse(row.payload_json) as unknown,
      createdAt: row.created_at,
    }));
  }

  async recordCorrection(input: {
    projectId: string;
    questionId: string;
    fieldPath: string;
    originalValue: unknown;
    correctedValue: unknown;
    note: string;
  }): Promise<void> {
    this.#database
      .prepare(
        `INSERT INTO corrections(
          id, project_id, question_id, field_path, original_json, corrected_json, note, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        randomUUID(),
        input.projectId,
        input.questionId,
        input.fieldPath,
        JSON.stringify(input.originalValue),
        JSON.stringify(input.correctedValue),
        input.note,
        new Date().toISOString(),
      );
  }

  close(): void {
    this.#database.close();
  }
}

export const projectStoreMigrations = migrations.map(({ version }) => version);
