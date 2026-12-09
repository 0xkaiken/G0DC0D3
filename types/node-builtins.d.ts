declare const process: {
  argv: string[];
  env: Record<string, string | undefined>;
  pid: number;
  execPath: string;
  platform: string;
  exitCode?: number;
  cwd(): string;
  uptime(): number;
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
  export const constants: Record<string, number>;
  export function accessSync(p: string, mode?: number): void;
  export function existsSync(p: string): boolean;
  export function lstatSync(p: string): any;
  export function openSync(path: string, flags: number): number;
  export function fstatSync(fd: number): { size: number; isFile(): boolean };
  export function readSync(fd: number, buffer: Uint8Array, offset: number, length: number, position: number): number;
  export function closeSync(fd: number): void;
  export function statSync(p: string): any;
  export function realpathSync(p: string): string;
  export function readFileSync(p: string | URL, enc?: string): any;
  export function mkdirSync(p: string, opts?: any): any;
  export function rmSync(p: string, opts?: any): void;
  export function writeFileSync(p: string, data: any, enc?: any): void;
  export const promises: any;
}
declare module 'node:os' {
  const os: { homedir(): string; tmpdir(): string; platform(): string; arch(): string };
  export default os;
  export function homedir(): string;
  export function tmpdir(): string;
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
  export function execFile(cmd: string, args?: string[], opts?: any, cb?: any): any;
  export function execFileSync(cmd: string, args?: string[], opts?: any): any;
}
