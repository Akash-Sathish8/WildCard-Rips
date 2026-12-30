/**
 * Running one ops command and capturing what it prints. Files the command reads (a price feed CSV,
 * an invite list) arrive as text from the laptop and are written to a private temp dir first.
 */
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import type { CoreContext } from '@rip/core';
import type { Env } from '../env';
import type { AlertHistory, RequestMetrics } from '../metrics';
import type { EmailSender } from '../providers';
import { defaultOpsActorEmail, makeOps, resolveOpsFileArgs } from './commands';

const fmt = (parts: unknown[]) => parts.map((p) => (typeof p === 'string' ? p : JSON.stringify(p, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)))).join(' ');

export interface OpsRunnerOptions {
  makeCommands?: typeof makeOps;
  /** The admin every command run here is audited as. Default: this process's OPS_ACTOR_EMAIL. */
  actor?: string;
  metrics?: RequestMetrics;
  alertHistory?: AlertHistory;
}

function uploadBasename(name: string): string {
  if (!name || name.includes('\0') || name.endsWith('/') || name.endsWith('\\')) {
    throw new Error(`invalid uploaded file name "${name}"`);
  }
  const base = basename(name.replace(/\\/g, '/'));
  if (!base || base === '.' || base === '..' || base.includes('\0') || base.includes('/') || base.includes('\\')) {
    throw new Error(`invalid uploaded file name "${name}"`);
  }
  return base;
}

function parseUploads(files: Record<string, string>): Map<string, string> {
  if (!files || typeof files !== 'object' || Array.isArray(files)) {
    throw new Error('files must be a map of filename to text');
  }
  const map = new Map<string, string>();
  for (const [k, v] of Object.entries(files)) {
    if (typeof v !== 'string') throw new Error(`uploaded file "${k}" must be text`);
    map.set(k, v);
  }
  return map;
}

export function opsRunner(env: Env, ctx: CoreContext, email?: EmailSender, opts?: OpsRunnerOptions) {
  const makeCommands = opts?.makeCommands ?? makeOps;
  // Fixed when the runner is built, never per request: the shared secret proves one identity, so
  // whoever holds it can't choose which admin the audit log names.
  const actor = (opts?.actor ?? defaultOpsActorEmail()).trim().toLowerCase();
  return async (command: string, args: string[], files: Record<string, string>) => {
    const lines: string[] = [];
    const io = { out: (...p: unknown[]) => void lines.push(fmt(p)), err: (...p: unknown[]) => void lines.push(fmt(p)) };
    const allowedPaths = new Set<string>();
    const readTextFile = async (filePath: string) => {
      const resolved = resolve(filePath);
      if (!allowedPaths.has(resolved)) {
        throw new Error(`refused to read file outside ops uploads: ${basename(filePath)}`);
      }
      return readFile(resolved, 'utf8');
    };
    const commands = makeCommands(env, ctx, io, actor, email, { readTextFile, metrics: opts?.metrics, alertHistory: opts?.alertHistory });
    const run = commands[command];
    if (!run) return { ok: false, output: `Commands: ${Object.keys(commands).join(', ')}`, error: `unknown command ${command}` };

    let dir: string | null = null;
    try {
      if (command === 'catalog:facts' && !args.length) throw new Error('Run catalog:facts with the ops CLI to save the item ids locally');
      const uploads = parseUploads(files);
      const slots = resolveOpsFileArgs(command, args);
      if (slots.length === 0 && uploads.size > 0) {
        throw new Error(`command ${command} does not accept uploaded files`);
      }

      const usedNames = new Set<string>();
      const seenBasenames = new Set<string>();
      const planned: { argIndex: number; base: string; content: string }[] = [];
      for (const slot of slots) {
        if (usedNames.has(slot.name)) throw new Error(`duplicate upload alias "${slot.name}"`);
        if (!uploads.has(slot.name)) throw new Error(`file argument "${slot.name}" was not uploaded`);
        const base = uploadBasename(slot.name);
        if (seenBasenames.has(base)) throw new Error(`duplicate uploaded file basename "${base}"`);
        usedNames.add(slot.name);
        seenBasenames.add(base);
        planned.push({ argIndex: slot.argIndex, base, content: uploads.get(slot.name)! });
      }
      for (const key of uploads.keys()) {
        if (!usedNames.has(key)) throw new Error(`unexpected uploaded file "${key}"`);
      }

      const mapped = [...args];
      if (planned.length > 0) {
        dir = await mkdtemp(join(tmpdir(), 'ops-'));
        const resolvedDir = resolve(dir);
        for (const item of planned) {
          const target = join(dir, item.base);
          const resolvedTarget = resolve(target);
          if (dirname(resolvedTarget) !== resolvedDir) {
            throw new Error(`refused to write uploaded file outside temp dir: ${item.base}`);
          }
          await writeFile(resolvedTarget, item.content, { mode: 0o600 });
          allowedPaths.add(resolvedTarget);
          allowedPaths.add(await realpath(resolvedTarget));
          mapped[item.argIndex] = resolvedTarget;
        }
      }

      await run(mapped);
      return { ok: true, output: lines.join('\n') };
    } catch (err) {
      return { ok: false, output: lines.join('\n'), error: err instanceof Error ? err.message : String(err) };
    } finally {
      if (dir) await rm(dir, { recursive: true, force: true });
    }
  };
}
