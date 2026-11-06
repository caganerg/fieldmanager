"use client";

import { useEffect, useState } from "react";

import { Link2, Monitor, Moon, Settings, Sun, type LucideIcon } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  readStoredMapTheme,
  readStoredTheme,
  setMapTheme,
  setTheme,
  type MapTheme,
  type Theme,
} from "@/lib/theme";
import { t } from "@/lib/translations";

/**
 * Where the interface's theme and the map's are chosen, separately.
 *
 * The dialog holds the selections because nothing else on the dashboard reads
 * them: applying the classes is `ThemeSync`'s job, on every page, and both go
 * through `@/lib/theme`. The stored value is read on mount rather than during
 * the first render so the server and the browser agree on what to draw.
 */

const OPTIONS = [
  { value: "light" as const, label: t.themeLight, icon: Sun },
  { value: "dark" as const, label: t.themeDark, icon: Moon },
  { value: "system" as const, label: t.themeSystem, icon: Monitor },
];

const MAP_OPTIONS = [
  { value: "light" as const, label: t.themeLight, icon: Sun },
  { value: "dark" as const, label: t.themeDark, icon: Moon },
  { value: "app" as const, label: t.mapThemeFollow, icon: Link2 },
];

function ThemeChoice<T extends string>({
  label,
  options,
  value,
  onChange,
  children,
}: {
  label: string;
  options: { value: T; label: string; icon: LucideIcon }[];
  value: T;
  onChange: (value: T) => void;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-2">
      <Label className="text-sm font-medium">{label}</Label>
      <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={label}>
        {options.map(option => {
          const selected = value === option.value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onChange(option.value)}
              className={`flex flex-col items-center justify-center gap-1.5 min-h-16 px-2 py-3 rounded border text-sm font-medium transition-colors cursor-pointer ${selected
                ? 'border-brand-600 dark:border-brand-400 bg-brand-50 dark:bg-brand-900/30 text-brand-700 dark:text-brand-300'
                : 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800/50'
                }`}
            >
              <option.icon className="w-4 h-4" />
              <span className="text-center leading-tight">{option.label}</span>
            </button>
          );
        })}
      </div>
      <p className="text-xs text-zinc-500 dark:text-zinc-400">{children}</p>
    </div>
  );
}

export default function SettingsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [theme, setThemeChoice] = useState<Theme>("system");
  const [mapTheme, setMapThemeChoice] = useState<MapTheme>("app");

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setThemeChoice(readStoredTheme());
    setMapThemeChoice(readStoredMapTheme());
  }, []);

  const choose = (value: Theme) => {
    setThemeChoice(value);
    setTheme(value);
  };

  const chooseMap = (value: MapTheme) => {
    setMapThemeChoice(value);
    setMapTheme(value);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Settings className="w-4 h-4 text-zinc-500" />
            {t.settingsBtn}
          </DialogTitle>
          <DialogDescription>
            {t.settingsDesc}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-5 py-2">
          <ThemeChoice label={t.theme} options={OPTIONS} value={theme} onChange={choose}>
            {theme === 'system'
              ? t.themeDesc
              : theme === 'dark'
                ? t.themeDarkActive
                : t.themeLightActive}
          </ThemeChoice>
          <ThemeChoice label={t.mapTheme} options={MAP_OPTIONS} value={mapTheme} onChange={chooseMap}>
            {t.mapThemeDesc}
          </ThemeChoice>
        </div>
      </DialogContent>
    </Dialog>
  );
}
