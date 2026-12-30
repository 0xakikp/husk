import { shareCommandResult, useCommandResultHeld } from "../ai/commandFollowup";
import { toast } from "../toast";

/** Production Guard: a command result held out of the chat (credentials,
 *  customer data, or a terminal that is not Trusted development) reaches the
 *  chat, and so the AI provider, only when the person chooses this. */
export function CommandResultShare({ sessionId, messageId }: { sessionId: string; messageId: string | undefined }) {
  const held = useCommandResultHeld(messageId);
  if (!held || messageId === undefined) return null;
  const share = () => {
    if (shareCommandResult(sessionId, messageId)) {
      toast({ title: "Output added to this chat", message: "It goes to the AI with your next message.", variant: "info", duration: 2600 });
    } else {
      toast({ title: "The output is no longer available", message: "Copy it from the terminal if you want to share it.", variant: "info" });
    }
  };
  return (
    <button type="button" className="composer-command-result-share" onClick={share}
      title="Add this command’s output to the chat. It goes to the AI with your next message.">
      Share with AI
    </button>
  );
}
