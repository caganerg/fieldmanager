"use client";

import { useRef, useState } from "react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { t } from "@/lib/translations";

/**
 * A group's name in the side panel, saved when the box is left or Enter is
 * pressed. Saving on every key made each letter a step of the undo history,
 * which holds fifty, and stored whatever half a name was there in between.
 *
 * Escape and an empty box both go back to the name the group has. Key it by the
 * group's id: a name typed for one group must not follow to the next.
 */
export default function GroupNameField({
  name,
  disabled,
  onRename,
}: {
  name: string;
  disabled: boolean;
  onRename: (name: string) => void;
}) {
  // Null while nobody is typing, so a rename made elsewhere shows here.
  const [draft, setDraft] = useState<string | null>(null);
  // Escape leaves the box, and leaving it is what saves. The state it cleared is
  // not visible to that handler yet; this is.
  const discardRef = useRef(false);

  const commit = () => {
    const next = discardRef.current ? "" : (draft ?? "").trim();
    discardRef.current = false;
    setDraft(null);
    if (next !== "" && next !== name) onRename(next);
  };

  return (
    <div className="space-y-2">
      <Label htmlFor="groupName">{t.groupName}</Label>
      <Input
        id="groupName"
        value={draft ?? name}
        // Typed back to what it was is not an edit, and must not undo a rename
        // that arrives before the box is left.
        onChange={(event) => setDraft(event.target.value === name ? null : event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key !== "Enter" && event.key !== "Escape") return;
          discardRef.current = event.key === "Escape";
          event.currentTarget.blur();
        }}
        placeholder={t.groupName}
        disabled={disabled}
      />
    </div>
  );
}
