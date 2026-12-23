/**
 * Command Composer specifications (Phase 10A).
 *
 * Local, static data: subcommands and common flags for the tools named in the
 * Command Composer brief. Nothing here is executed and nothing is read from
 * the system; a spec only proposes text the person can accept with Tab. It is
 * deliberately partial: anything not listed simply gets no suggestion.
 */
export type FlagSpec = { name: string; description: string };
export type SubcommandSpec = { description: string; flags?: FlagSpec[] };
export type CommandSpec = { subcommands?: Record<string, SubcommandSpec>; flags?: FlagSpec[] };

const f = (name: string, description: string): FlagSpec => ({ name, description });

const K8S_COMMON = [f("--namespace", "Namespace"), f("-n", "Namespace"), f("--context", "Kubeconfig context"), f("--output", "Output format"), f("-o", "Output format"), f("--selector", "Label selector"), f("-l", "Label selector")];
const NPM_RUN = [f("--workspace", "Run in a workspace"), f("--if-present", "Skip if the script is missing"), f("--silent", "Less output")];

export const COMMAND_SPECS: Record<string, CommandSpec> = {
  git: {
    flags: [f("-C", "Run as if started in a directory"), f("--no-pager", "Do not page output")],
    subcommands: {
      status: { description: "Show the working tree status", flags: [f("--short", "Short format"), f("--branch", "Show branch"), f("--porcelain", "Machine-readable")] },
      add: { description: "Stage changes", flags: [f("--patch", "Choose hunks"), f("--all", "Stage everything"), f("--update", "Stage tracked files"), f("--dry-run", "Show what would be staged")] },
      commit: { description: "Record staged changes", flags: [f("--message", "Commit message"), f("-m", "Commit message"), f("--amend", "Replace the last commit"), f("--no-edit", "Keep the message"), f("--signoff", "Add Signed-off-by")] },
      diff: { description: "Show changes", flags: [f("--staged", "Staged changes"), f("--stat", "Summary only"), f("--name-only", "File names only"), f("--word-diff", "Word-level diff")] },
      log: { description: "Show commit history", flags: [f("--oneline", "One line per commit"), f("--graph", "Draw the graph"), f("--stat", "Files changed"), f("--author", "Filter by author"), f("--since", "Filter by date")] },
      switch: { description: "Switch branches", flags: [f("--create", "Create the branch"), f("-c", "Create the branch"), f("--detach", "Detached HEAD")] },
      checkout: { description: "Switch branches or restore files", flags: [f("-b", "Create the branch")] },
      branch: { description: "List, create or delete branches", flags: [f("--all", "Include remote branches"), f("--delete", "Delete a merged branch"), f("--show-current", "Current branch name"), f("--verbose", "Show last commit")] },
      fetch: { description: "Download objects and refs", flags: [f("--prune", "Remove deleted remote branches"), f("--all", "All remotes"), f("--tags", "Fetch tags")] },
      pull: { description: "Fetch and integrate", flags: [f("--rebase", "Rebase instead of merge"), f("--ff-only", "Fast-forward only")] },
      push: { description: "Update remote refs", flags: [f("--set-upstream", "Track the remote branch"), f("-u", "Track the remote branch"), f("--force-with-lease", "Safer force push"), f("--tags", "Push tags"), f("--dry-run", "Show what would be pushed")] },
      merge: { description: "Join histories", flags: [f("--no-ff", "Always create a merge commit"), f("--ff-only", "Fast-forward only"), f("--abort", "Abort the merge")] },
      rebase: { description: "Reapply commits on another base", flags: [f("--continue", "Continue after resolving"), f("--abort", "Abort the rebase"), f("--onto", "New base")] },
      stash: { description: "Set changes aside", flags: [f("push", "Stash changes"), f("list", "List stashes"), f("--include-untracked", "Include untracked files"), f("--message", "Describe the stash")] },
      restore: { description: "Restore working tree files", flags: [f("--staged", "Unstage"), f("--source", "Restore from a commit")] },
      remote: { description: "Manage remotes", flags: [f("--verbose", "Show URLs")] },
      show: { description: "Show an object", flags: [f("--stat", "Files changed"), f("--name-only", "File names only")] },
      worktree: { description: "Manage worktrees", flags: [f("list", "List worktrees"), f("add", "Add a worktree")] },
      "cherry-pick": { description: "Apply an existing commit", flags: [f("--continue", "Continue after resolving"), f("--abort", "Abort")] },
      tag: { description: "Create or list tags", flags: [f("--list", "List tags"), f("--annotate", "Annotated tag")] },
      blame: { description: "Show who changed each line", flags: [f("-L", "Line range")] },
    },
  },
  docker: {
    subcommands: {
      ps: { description: "List containers", flags: [f("--all", "Include stopped"), f("--quiet", "IDs only"), f("--format", "Output template")] },
      images: { description: "List images", flags: [f("--all", "Include intermediate"), f("--quiet", "IDs only")] },
      run: { description: "Run a new container", flags: [f("--rm", "Remove when it exits"), f("--interactive", "Keep stdin open"), f("--tty", "Allocate a TTY"), f("--detach", "Run in the background"), f("--name", "Container name"), f("--publish", "Publish a port"), f("--env", "Set a variable"), f("--volume", "Mount a volume")] },
      exec: { description: "Run a command in a container", flags: [f("--interactive", "Keep stdin open"), f("--tty", "Allocate a TTY"), f("--workdir", "Working directory")] },
      logs: { description: "Show container logs", flags: [f("--follow", "Follow output"), f("--tail", "Lines from the end"), f("--since", "Since a time"), f("--timestamps", "Show timestamps")] },
      build: { description: "Build an image", flags: [f("--tag", "Name and tag"), f("--file", "Dockerfile path"), f("--no-cache", "Do not use cache"), f("--platform", "Target platform")] },
      compose: { description: "Docker Compose", flags: [f("up", "Create and start"), f("down", "Stop and remove"), f("ps", "List services"), f("logs", "Service logs")] },
      stop: { description: "Stop containers" },
      start: { description: "Start containers" },
      pull: { description: "Download an image" },
      inspect: { description: "Low-level details", flags: [f("--format", "Output template")] },
      context: { description: "Manage contexts", flags: [f("ls", "List contexts"), f("use", "Switch context")] },
    },
  },
  kubectl: {
    flags: K8S_COMMON,
    subcommands: {
      get: { description: "Display resources", flags: [...K8S_COMMON, f("--all-namespaces", "Across all namespaces"), f("-A", "Across all namespaces"), f("--watch", "Watch for changes"), f("--show-labels", "Show labels")] },
      describe: { description: "Show resource details", flags: K8S_COMMON },
      logs: { description: "Print container logs", flags: [...K8S_COMMON, f("--follow", "Stream logs"), f("-f", "Stream logs"), f("--tail", "Lines from the end"), f("--previous", "Previous container"), f("--container", "Container name"), f("-c", "Container name"), f("--since", "Since a duration"), f("--timestamps", "Show timestamps")] },
      apply: { description: "Apply a configuration", flags: [...K8S_COMMON, f("--filename", "File or directory"), f("-f", "File or directory"), f("--dry-run", "Preview only"), f("--server-side", "Server-side apply")] },
      delete: { description: "Delete resources", flags: [...K8S_COMMON, f("--filename", "File or directory"), f("--dry-run", "Preview only"), f("--wait", "Wait for deletion")] },
      exec: { description: "Run a command in a container", flags: [...K8S_COMMON, f("--stdin", "Pass stdin"), f("--tty", "Allocate a TTY"), f("--container", "Container name")] },
      "port-forward": { description: "Forward local ports", flags: K8S_COMMON },
      rollout: { description: "Manage rollouts", flags: [f("status", "Rollout status"), f("restart", "Restart"), f("history", "Revision history"), f("undo", "Roll back")] },
      config: { description: "Modify kubeconfig", flags: [f("get-contexts", "List contexts"), f("current-context", "Current context"), f("use-context", "Switch context")] },
      top: { description: "Resource usage", flags: [f("pod", "Pods"), f("node", "Nodes")] },
      explain: { description: "Field documentation", flags: [f("--recursive", "All fields")] },
      scale: { description: "Set replica count", flags: [...K8S_COMMON, f("--replicas", "Replica count")] },
      "auth": { description: "Inspect authorization", flags: [f("can-i", "Check an action")] },
    },
  },
  ssh: {
    flags: [f("-i", "Identity file"), f("-p", "Port"), f("-L", "Local port forward"), f("-R", "Remote port forward"), f("-J", "Jump host"), f("-v", "Verbose"), f("-o", "Option"), f("-N", "No remote command"), f("-A", "Forward the agent")],
  },
  npm: {
    subcommands: {
      install: { description: "Install dependencies", flags: [f("--save-dev", "Dev dependency"), f("--save-exact", "Exact version"), f("--global", "Install globally"), f("--no-audit", "Skip audit")] },
      ci: { description: "Clean install from the lockfile" },
      run: { description: "Run a package script", flags: NPM_RUN },
      test: { description: "Run tests" },
      outdated: { description: "List outdated packages" },
      audit: { description: "Security audit", flags: [f("--omit", "Skip a dependency type"), f("--json", "JSON output")] },
      ls: { description: "List installed packages", flags: [f("--depth", "Tree depth"), f("--all", "All packages")] },
      exec: { description: "Run a package binary" },
      publish: { description: "Publish a package", flags: [f("--dry-run", "Preview only"), f("--access", "Public or restricted")] },
    },
  },
  pnpm: {
    subcommands: {
      install: { description: "Install dependencies", flags: [f("--frozen-lockfile", "Fail if the lockfile changes"), f("--filter", "Select workspace packages")] },
      add: { description: "Add a dependency", flags: [f("--save-dev", "Dev dependency"), f("-D", "Dev dependency"), f("--filter", "Select workspace packages")] },
      run: { description: "Run a package script", flags: [f("--filter", "Select workspace packages"), f("--recursive", "In every package")] },
      test: { description: "Run tests" },
      exec: { description: "Run a command in the package" },
      dlx: { description: "Run a package without installing" },
      outdated: { description: "List outdated packages" },
      why: { description: "Explain why a package is installed" },
    },
  },
  cargo: {
    subcommands: {
      build: { description: "Compile the package", flags: [f("--release", "Optimized build"), f("--features", "Enable features"), f("--target", "Target triple"), f("--offline", "No network")] },
      check: { description: "Check without building", flags: [f("--all-targets", "Include tests and examples"), f("--offline", "No network")] },
      test: { description: "Run tests", flags: [f("--release", "Optimized build"), f("--no-fail-fast", "Run all tests"), f("--offline", "No network"), f("--lib", "Library tests only")] },
      run: { description: "Run a binary", flags: [f("--release", "Optimized build"), f("--bin", "Binary name")] },
      clippy: { description: "Lint", flags: [f("--all-targets", "Include tests and examples"), f("--fix", "Apply suggestions")] },
      fmt: { description: "Format", flags: [f("--check", "Check only")] },
      add: { description: "Add a dependency", flags: [f("--dev", "Dev dependency"), f("--features", "Enable features")] },
      update: { description: "Update the lockfile", flags: [f("--package", "One package")] },
      doc: { description: "Build documentation", flags: [f("--open", "Open in a browser"), f("--no-deps", "Skip dependencies")] },
      tree: { description: "Dependency tree", flags: [f("--invert", "Reverse dependencies")] },
    },
  },
};
