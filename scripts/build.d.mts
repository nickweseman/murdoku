export declare const MIGRATE_COMMAND: string;
export declare const APP_BUILD_COMMAND: string;

export interface BuildStep {
  name: 'migrate' | 'build';
  command: string;
}

export interface RunBuildOptions {
  env?: Record<string, string | undefined>;
  run?: (command: string, env: Record<string, string | undefined>) => number;
  log?: (message: string) => void;
}

export declare function shouldRunRemoteMigrations(
  env?: Record<string, string | undefined>,
): boolean;
export declare function buildPlan(env?: Record<string, string | undefined>): BuildStep[];
export declare function runBuild(options?: RunBuildOptions): number;
