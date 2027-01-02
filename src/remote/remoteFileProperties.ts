import { remoteCall } from "./remoteFs";

export type RemoteFileProperties = { size?: number | null; modified?: number | null; created?: number | null; mode?: string | null; readonly?: boolean | null; link_target?: string | null };

/** The Files explorer's Properties dialog for a remote entry. This lives apart
 * from remoteFs.ts so that only the main window, which renders the explorer,
 * reaches the command (windowCommands.test.ts grants each window exactly what
 * its code can call). */
export const sshFileProperties = (host: string, path: string) => remoteCall<RemoteFileProperties>("ssh_file_properties", host, { path });
