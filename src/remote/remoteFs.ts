import { invoke } from "@tauri-apps/api/core";
import { resolveRemoteTarget } from "./remoteTarget";

export type DirEntry = { name: string; path: string; is_dir: boolean; is_symlink?: boolean };
export type RemoteFileProperties = { size?: number | null; modified?: number | null; created?: number | null; mode?: string | null; readonly?: boolean | null; link_target?: string | null };

/** Every remote file operation names its host by target label. The label is
 * resolved to the explicit user, port, jump host and identity file before the
 * native side runs `ssh`; a label Glyph can't resolve is refused here. */
const call = <T>(command: string, host: string, args: Record<string, unknown> = {}) => {
  let target;
  try {
    target = resolveRemoteTarget(host);
  } catch (error) {
    return Promise.reject(error);
  }
  return invoke<T>(command, { target, ...args });
};

export const sshReadDir = (host: string, path: string) => call<DirEntry[]>("ssh_read_dir", host, { path });
export const sshReadDirScoped = (host: string, root: string, path: string) => call<DirEntry[]>("ssh_read_dir_scoped", host, { root, path });
export const sshReadFile = (host: string, path: string) => call<string>("ssh_read_file", host, { path });
export const sshReadFileScoped = (host: string, root: string, path: string) => call<string>("ssh_read_file_scoped", host, { root, path });
export const sshWriteFile = (host: string, path: string, contents: string) => call<void>("ssh_write_file", host, { path, contents });
export const sshWriteFileScoped = (host: string, root: string, path: string, contents: string) => call<void>("ssh_write_file_scoped", host, { root, path, contents });
export const sshCreateFileScoped = (host: string, root: string, path: string, contents: string) => call<void>("ssh_create_file_scoped", host, { root, path, contents });
export const sshDeleteFileScoped = (host: string, root: string, path: string) => call<void>("ssh_delete_file_scoped", host, { root, path });
export const sshCreateFile = (host: string, path: string) => call<void>("ssh_create_file", host, { path });
export const sshCreateDir = (host: string, path: string) => call<void>("ssh_create_dir", host, { path });
export const sshRenamePath = (host: string, from: string, to: string) => call<void>("ssh_rename_path", host, { from, to });
export const sshCopyPath = (host: string, from: string, to: string) => call<void>("ssh_copy_path", host, { from, to });
export const sshDeletePath = (host: string, path: string) => call<void>("ssh_delete_path", host, { path });
export const sshHomeDir = (host: string) => call<string>("ssh_home_dir", host);
export const sshPwd = (host: string) => call<string>("ssh_pwd", host);
export const sshFileProperties = (host: string, path: string) => call<RemoteFileProperties>("ssh_file_properties", host, { path });
