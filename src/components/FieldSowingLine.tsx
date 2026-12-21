"use client";

import { useMemo } from "react";
import { t } from "@/lib/translations";
import { formatDay } from "@/lib/utils";
import { cropWithVariety } from "@/lib/harvest";
import { seedClassLabel, sowingsForField } from "@/lib/sowing";
import { useFieldData } from "@/components/FieldDataProvider";

/** The field's last sowing record, under the sowing date in the side panel. */
export default function FieldSowingLine({ fieldId }: { fieldId: string }) {
  const { sowingLogs } = useFieldData();
  const last = useMemo(() => sowingsForField(sowingLogs, fieldId)[0], [sowingLogs, fieldId]);
  if (!last) return null;
  return (
    <p className="text-xs text-zinc-500 dark:text-zinc-400">
      {t.sowing.lastTitle}:{" "}
      {[formatDay(last.date), cropWithVariety(last), seedClassLabel(last.seedClass)]
        .filter(Boolean)
        .join(" · ")}
    </p>
  );
}
