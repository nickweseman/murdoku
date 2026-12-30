// Build wrapper for local development and Cloudflare Pages deploys.
// On Cloudflare Pages production builds (CF_PAGES=1 and CF_PAGES_BRANCH=master),
// applies pending remote D1 migrations BEFORE typecheck and vite build so a
// migration failure aborts the deploy and code never ships ahead of its schema.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const MIGRATE_COMMAND = 'npx --yes wrangler@4 d1 migrations apply DB --remote --force';
export const APP_BUILD_COMMAND = 'npm run build:app';

/**
 * Returns true only during a Cloudflare Pages build of the production branch (`master`).
 * Local builds and non-master preview builds skip remote D1 migrations.
 */
export function shouldRunRemoteMigrations(env = process.env) {
  return env.CF_PAGES === '1' && env.CF_PAGES_BRANCH === 'master';
}

/**
 * Returns the ordered build steps for the given environment.
 * On Cloudflare Pages `master` builds, remote D1 migrations always run first.
 */
export function buildPlan(env = process.env) {
  if (shouldRunRemoteMigrations(env)) {
    return [
      { name: 'migrate', command: MIGRATE_COMMAND },
      { name: 'build', command: APP_BUILD_COMMAND },
    ];
  }
  return [{ name: 'build', command: APP_BUILD_COMMAND }];
}

function defaultRun(command, env) {
  const result = spawnSync(command, {
    stdio: 'inherit',
    env,
    shell: true,
  });
  if (result.error) {
    throw result.error;
  }
  if (result.signal) {
    return 1;
  }
  return result.status ?? 1;
}

/**
 * Runs the build plan strictly in order, aborting immediately on the first failure.
 * Returns the process exit code (0 on success, non-zero on failure).
 */
export function runBuild({ env = process.env, run = defaultRun, log = console.log } = {}) {
  const steps = buildPlan(env);
  for (const step of steps) {
    if (step.name === 'migrate') {
      log('[build] Cloudflare Pages master build: applying remote D1 migrations first...');
    }
    const stepEnv = step.name === 'migrate' ? { ...env, CI: 'true' } : env;
    let code;
    try {
      code = run(step.command, stepEnv);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      log(`[build] Step "${step.name}" failed to start (${detail}); aborting build.`);
      return 1;
    }
    if (code !== 0) {
      if (step.name === 'migrate') {
        log(
          `[build] Remote D1 migration failed (exit ${code}); aborting build so code does not deploy ahead of schema.`,
        );
      } else {
        log(`[build] Step "${step.name}" failed (exit ${code}); aborting build.`);
      }
      return code;
    }
  }
  return 0;
}

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  process.exit(runBuild());
}
