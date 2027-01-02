import { invoke } from "@tauri-apps/api/core";
import { resolveRemoteTarget } from "./remoteTarget";

export type DirEntry = { name: string; path: string; is_dir: boolean; is_symlink?: boolean };

/** Every remote file operation names its host by target label. The label is
 * resolved to the explicit user, port, jump host and identity file before the
 * native side runs `ssh`; a label Glyph can't resolve is refused here.
 * `windowCommands.test.ts` reads the command names from these calls, so each
 * one is a literal: a window is granted exactly the commands its code reaches.
 * Commands only one surface uses live beside that surface (remoteFileProperties.ts),
 * so the Settings window, which reaches this file through the quit guard, is not
 * granted them. */
export const remoteCall = <T>(command: string, host: string, args: Record<string, unknown> = {}) => {
  let target;
  try {
    target = resolveRemoteTarget(host);
  } catch (error) {
    return Promise.reject(error);
  }
  return invoke<T>(command, { target, ...args });
};

export const sshReadDir = (host: string, path: string) => remoteCall<DirEntry[]>("ssh_read_dir", host, { path });
export const sshReadDirScoped = (host: string, root: string, path: string) => remoteCall<DirEntry[]>("ssh_read_dir_scoped", host, { root, path });
export const sshReadFile = (host: string, path: string) => remoteCall<string>("ssh_read_file", host, { path });
export const sshReadFileScoped = (host: string, root: string, path: string) => remoteCall<string>("ssh_read_file_scoped", host, { root, path });
export const sshWriteFile = (host: string, path: string, contents: string) => remoteCall<void>("ssh_write_file", host, { path, contents });
export const sshWriteFileScoped = (host: string, root: string, path: string, contents: string) => remoteCall<void>("ssh_write_file_scoped", host, { root, path, contents });
export const sshCreateFileScoped = (host: string, root: string, path: string, contents: string) => remoteCall<void>("ssh_create_file_scoped", host, { root, path, contents });
export const sshDeleteFileScoped = (host: string, root: string, path: string) => remoteCall<void>("ssh_delete_file_scoped", host, { root, path });
export const sshCreateFile = (host: string, path: string) => remoteCall<void>("ssh_create_file", host, { path });
export const sshCreateDir = (host: string, path: string) => remoteCall<void>("ssh_create_dir", host, { path });
export const sshRenamePath = (host: string, from: string, to: string) => remoteCall<void>("ssh_rename_path", host, { from, to });
export const sshCopyPath = (host: string, from: string, to: string) => remoteCall<void>("ssh_copy_path", host, { from, to });
export const sshDeletePath = (host: string, path: string) => remoteCall<void>("ssh_delete_path", host, { path });
export const sshHomeDir = (host: string) => remoteCall<string>("ssh_home_dir", host);
export const sshPwd = (host: string) => remoteCall<string>("ssh_pwd", host);
