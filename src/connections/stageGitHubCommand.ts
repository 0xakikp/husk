import { validGitHubHost, validGitHubLogin } from "./connectionModel";
import { stageLocalToolCommand } from "../tools-hub/stageLocalToolCommand";

/* gh's own sign-in commands, which Glyph only types (PHASE10B §12). Glyph
   never runs gh auth login, switch or logout itself: it types one of these
   three into the active local terminal at a verified idle prompt, never
   presses Return, and never types into an SSH session. Each changes gh for
   every program on this computer, which the person is told first. */

export type GitHubCliStep =
  | { kind: "login"; host: string }
  | { kind: "switch"; host: string; login: string }
  | { kind: "logout"; host: string; login: string };

/** The exact command. Host and login are checked by the same rules as the
 *  native runner, so neither can carry a shell character or an option. */
export function gitHubCliCommand(step: GitHubCliStep): string {
  if (!validGitHubHost(step.host)) throw new Error("That GitHub host is not valid.");
  if (step.kind === "login") return `gh auth login --hostname ${step.host}`;
  if (!validGitHubLogin(step.login)) throw new Error("That GitHub account name is not valid.");
  return `gh auth ${step.kind} --hostname ${step.host} --user ${step.login}`;
}

/** Types the command; resolves with it once it waits at the prompt. */
export async function stageGitHubCommand(step: GitHubCliStep): Promise<string> {
  const command = gitHubCliCommand(step);
  await stageLocalToolCommand(command);
  return command;
}
