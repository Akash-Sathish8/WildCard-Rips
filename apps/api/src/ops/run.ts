/**
 * Running one ops command and capturing what it prints. Files the command reads (a price feed CSV,
 * an invite list) arrive as text from the laptop and are written to a private temp dir first.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import type { CoreContext } from '@rip/core';
import type { Env } from '../env';
import type { EmailSender } from '../providers';
import { makeOps } from './commands';

const fmt = (parts: unknown[]) => parts.map((p) => (typeof p === 'string' ? p : JSON.stringify(p, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)))).join(' ');

export function opsRunner(env: Env, ctx: CoreContext, email?: EmailSender) {
  return async (command: string, args: string[], files: Record<string, string>, actor?: string) => {
    const lines: string[] = [];
    const io = { out: (...p: unknown[]) => void lines.push(fmt(p)), err: (...p: unknown[]) => void lines.push(fmt(p)) };
    const commands = makeOps(env, ctx, io, actor, email);
    const run = commands[command];
    if (!run) return { ok: false, output: `Commands: ${Object.keys(commands).join(', ')}`, error: `unknown command ${command}` };
    const dir = Object.keys(files).length ? await mkdtemp(join(tmpdir(), 'ops-')) : null;
    try {
      const mapped = [...args];
      for (const [name, content] of Object.entries(files)) {
        const path = join(dir!, basename(name));
        await writeFile(path, content, { mode: 0o600 });
        for (let i = 0; i < mapped.length; i++) if (mapped[i] === name) mapped[i] = path;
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
