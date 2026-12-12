import { expect, test } from "bun:test";

import { sanitizeMessages } from "@/lib/ai";
import { carryDrafts, type RecordDraft, type ThreadMessage } from "@/lib/record-draft";

/**
 * The drafts an answer proposed have to survive the next question, which
 * rebuilds the thread as plain text. They stay under the answer they came with
 * and under no other.
 */

const draft = (waterM3: number): RecordDraft => ({
  kind: "irrigation",
  fieldId: "f1",
  fieldName: "Kuzey",
  date: "",
  areaSqm: 0,
  waterM3,
  method: null,
  nextDate: "",
});

test("drafts stay under their answers when the next question is asked", () => {
  const thread: ThreadMessage[] = [
    { role: "user", content: "Kuzeyi suladık" },
    { role: "assistant", content: "Taslak hazır.", drafts: [draft(100)] },
    { role: "user", content: "Peki gübre?" },
    { role: "assistant", content: "Son gübreleme yok." },
  ];
  const next = sanitizeMessages([...thread, { role: "user", content: "Güneyi de suladık" }]);
  const carried = carryDrafts(thread, next);

  expect(carried[1].drafts).toEqual([draft(100)]);
  expect(carried[3].drafts).toBeUndefined();
  expect(carried[4]).toEqual({ role: "user", content: "Güneyi de suladık" });
});

test("a failed question merged into the next one does not move a draft", () => {
  // The last question got no answer, so the new one is merged into it.
  const thread: ThreadMessage[] = [
    { role: "user", content: "Kuzeyi suladık" },
    { role: "assistant", content: "Taslak hazır.", drafts: [draft(100)] },
    { role: "user", content: "Güneyi suladık" },
  ];
  const next = sanitizeMessages([...thread, { role: "user", content: "250 m³" }]);
  const carried = carryDrafts(thread, next);

  expect(carried).toHaveLength(3);
  expect(carried[1].drafts).toEqual([draft(100)]);
  expect(carried[2].content).toBe("Güneyi suladık\n\n250 m³");
});

test("answers trimmed off the front take their drafts with them", () => {
  const thread: ThreadMessage[] = [];
  for (let index = 0; index < 25; index += 1) {
    thread.push({ role: "user", content: `soru ${index}` });
    thread.push({ role: "assistant", content: `yanıt ${index}`, drafts: [draft(index + 1)] });
  }
  const next = sanitizeMessages([...thread, { role: "user", content: "son" }]);
  const carried = carryDrafts(thread, next);

  for (const message of carried) {
    if (message.role !== "assistant") continue;
    const index = Number(message.content.replace("yanıt ", ""));
    expect(message.drafts).toEqual([draft(index + 1)]);
  }
});
