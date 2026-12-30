import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  APP_BUILD_COMMAND,
  MIGRATE_COMMAND,
  buildPlan,
  runBuild,
  shouldRunRemoteMigrations,
} from '../scripts/build.mjs';

describe('Pages build wrapper', () => {
  it('enables remote D1 migrations only on Cloudflare Pages master builds', () => {
    expect(shouldRunRemoteMigrations({ CF_PAGES: '1', CF_PAGES_BRANCH: 'master' })).toBe(true);
    expect(shouldRunRemoteMigrations({ CF_PAGES: '1', CF_PAGES_BRANCH: 'mc/issue-1' })).toBe(false);
    expect(shouldRunRemoteMigrations({ CF_PAGES: '1' })).toBe(false);
    expect(shouldRunRemoteMigrations({ CF_PAGES_BRANCH: 'master' })).toBe(false);
    expect(shouldRunRemoteMigrations({})).toBe(false);
  });

  it('orders remote D1 migrations strictly before the app build on Pages master', () => {
    expect(buildPlan({ CF_PAGES: '1', CF_PAGES_BRANCH: 'master' })).toEqual([
      { name: 'migrate', command: MIGRATE_COMMAND },
      { name: 'build', command: APP_BUILD_COMMAND },
    ]);
    expect(MIGRATE_COMMAND).toContain('d1 migrations apply DB --remote --force');
    expect(buildPlan({})).toEqual([{ name: 'build', command: APP_BUILD_COMMAND }]);
  });

  it('runs migrations first with CI=true, then builds the app on Pages master', () => {
    const calls: Array<{ command: string; ci: string | undefined }> = [];
    const logs: string[] = [];
    const code = runBuild({
      env: { CF_PAGES: '1', CF_PAGES_BRANCH: 'master' },
      run: (command, env) => {
        calls.push({ command, ci: env.CI });
        return 0;
      },
      log: (msg) => logs.push(msg),
    });

    expect(code).toBe(0);
    expect(calls).toEqual([
      { command: MIGRATE_COMMAND, ci: 'true' },
      { command: APP_BUILD_COMMAND, ci: undefined },
    ]);
    expect(logs.some((line) => line.includes('applying remote D1 migrations first'))).toBe(true);
  });

  it('aborts before building the app when remote D1 migration fails', () => {
    const calls: string[] = [];
    const logs: string[] = [];
    const code = runBuild({
      env: { CF_PAGES: '1', CF_PAGES_BRANCH: 'master' },
      run: (command) => {
        calls.push(command);
        return 1;
      },
      log: (msg) => logs.push(msg),
    });

    expect(code).toBe(1);
    expect(calls).toEqual([MIGRATE_COMMAND]);
    expect(logs.some((line) => line.includes('aborting build'))).toBe(true);
  });

  it('aborts before building the app when migration fails to start', () => {
    const calls: string[] = [];
    const logs: string[] = [];
    const code = runBuild({
      env: { CF_PAGES: '1', CF_PAGES_BRANCH: 'master' },
      run: (command) => {
        calls.push(command);
        throw new Error('spawn failed');
      },
      log: (msg) => logs.push(msg),
    });

    expect(code).toBe(1);
    expect(calls).toEqual([MIGRATE_COMMAND]);
    expect(logs.some((line) => line.includes('spawn failed'))).toBe(true);
  });

  it('propagates app build failure after migrations succeed', () => {
    const calls: string[] = [];
    const code = runBuild({
      env: { CF_PAGES: '1', CF_PAGES_BRANCH: 'master' },
      run: (command) => {
        calls.push(command);
        return command === MIGRATE_COMMAND ? 0 : 2;
      },
      log: () => {},
    });

    expect(code).toBe(2);
    expect(calls).toEqual([MIGRATE_COMMAND, APP_BUILD_COMMAND]);
  });

  it('skips remote D1 migrations outside Cloudflare Pages master builds', () => {
    const calls: string[] = [];
    const code = runBuild({
      env: {},
      run: (command) => {
        calls.push(command);
        return 0;
      },
      log: () => {},
    });

    expect(code).toBe(0);
    expect(calls).toEqual([APP_BUILD_COMMAND]);
  });

  it('wires package.json build script through scripts/build.mjs', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
      scripts: Record<string, string>;
    };
    expect(pkg.scripts.build).toBe('node scripts/build.mjs');
    expect(pkg.scripts['build:app']).toBe('npm run typecheck && vite build');
  });
});
