"use client";

import { Trees } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { t } from "@/lib/translations";

/** The greeting a browser gets once; `welcome.ts` remembers that it has. */
export default function WelcomeDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-brand-600">
            <Trees className="w-6 h-6" />
            {t.welcomeTitle}
          </DialogTitle>
          <DialogDescription className="text-sm pt-2">
            {t.welcomeSubtitle}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2 text-sm text-zinc-600 dark:text-zinc-300">
          <p>
            <strong>{t.howToUse}</strong>
            <br/>
            {t.howToUseDesc}
          </p>
          <p>
            <strong>{t.weatherFeature}</strong>
            <br/>
            {t.weatherDesc}
          </p>
          <Button
            className="w-full mt-4 bg-primary hover:bg-primary/90 text-primary-foreground"
            onClick={onClose}
          >
            {t.startBtn}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
