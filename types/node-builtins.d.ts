declare const process: {
  argv: string[];
  env: Record<string, string | undefined>;
  pid: number;
  execPath: string;
  platform: string;
  exitCode?: number;
  cwd(): string;
  exit(code?: number): never;
  kill(pid: number, signal?: string | number): boolean;
  stdin: any;
  stdout: any;
  stderr: any;
  on(event: string, listener: (...args: any[]) => void): any;
  once(event: string, listener: (...args: any[]) => void): any;
  off(event: string, listener: (...args: any[]) => void): any;
};

declare module 'node:fs' {
  export function existsSync(p: string): boolean;
  export function lstatSync(p: string): any;
  export function statSync(p: string): any;
  export function realpathSync(p: string): string;
  export function readFileSync(p: string | URL, enc?: string): any;
  export const promises: any;
}
declare module 'node:path' {
  const path: any;
  export default path;
  export function join(...p: string[]): string;
  export function resolve(...p: string[]): string;
  export function dirname(p: string): string;
  export function basename(p: string): string;
  export function isAbsolute(p: string): boolean;
}
declare module 'node:url' {
  export function fileURLToPath(u: string | URL): string;
}
declare module 'node:crypto' {
  export function randomUUID(): string;
  export function createHash(alg: string): any;
}
declare module 'node:child_process' {
  export function spawn(cmd: string, args?: string[], opts?: any): any;
}
