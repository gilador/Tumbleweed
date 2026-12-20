import { execFileSync } from "child_process";

/** Short git commit of this build, or "unknown" when git cannot be read. */
export function readBuildId(run: (command: string, args: string[]) => string = git): string {
  try {
    const id = run("git", ["rev-parse", "--short", "HEAD"]).trim();
    return id ? id : "unknown";
  } catch {
    return "unknown";
  }
}

function git(command: string, args: string[]): string {
  return execFileSync(command, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
}
