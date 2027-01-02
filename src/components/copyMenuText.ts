import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { toast } from "../toast";

export async function copyMenuText(value: string, label: string) {
  try {
    await writeText(value);
    toast({ title: `${label} copied`, variant: "success", group: "clipboard-copy" });
  } catch {
    toast({ title: `Could not copy ${label.toLowerCase()}`, variant: "error" });
  }
}
