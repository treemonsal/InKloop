import { publishSubmission } from "./bridge";
import { submissionImage } from "./ink";
import {
  buildPrompt,
  type Handoff,
  type Notebook,
  type Submission,
} from "./model";

/** What a chat needs to know about an answer it reads through the plugin. */
export const pluginRequest = (submissionId: string) =>
  `Lies meine Inkloop-Abgabe ${submissionId} mit dem Inkloop-Plugin. Transkribiere die Handschrift originalgetreu, gib anschliessend Lernfeedback und speichere beides mit inkloop_write_response zurück. Nutze den Kontext unseres Chats.`;

/** A submission as picture and instruction, ready for any chat. */
export type Prepared = {
  submission: Submission;
  blob: Blob;
  prompt: string;
  /** The plugin can read it. */
  shared: boolean;
  /** The upload was attempted and failed. */
  failed: boolean;
};

/** Draws the answer and, if wanted, hands it to the plugin. */
export async function handOver(
  notebook: Notebook,
  pageId: string,
  submission: Submission,
  handoff: Handoff,
  upload: boolean,
): Promise<Prepared> {
  const { subject, language, samples } = handoff;
  const source = { ...notebook, subject, language };
  const blob = await submissionImage(source, submission, samples);
  const prompt = buildPrompt(source, submission, samples.length);
  let sent = false;
  if (upload)
    try {
      await publishSubmission(source, pageId, submission, blob, prompt);
      sent = true;
    } catch {
      // Stays on this device; the sheet offers the way by hand.
    }
  return {
    submission,
    blob,
    prompt,
    shared: handoff.sent || sent,
    failed: upload && !sent,
  };
}
