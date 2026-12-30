"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, ShieldAlert } from "lucide-react";

import TeamPanel from "@/components/TeamPanel";
import AccountDialog from "@/components/AccountDialog";
import ChangePasswordDialog from "@/components/ChangePasswordDialog";
import { useAuth } from "@/components/AuthProvider";
import { useFieldData } from "@/components/FieldDataProvider";
import { Avatar, personName } from "@/components/Person";
import { ROLE_SHORT_TITLES, type PublicAccount } from "@/lib/auth";
import { t } from "@/lib/translations";
import { useFarmActions } from "@/lib/use-farm-actions";
import { useNotice } from "@/lib/use-notice";


/**
 * Who is signed in, at the end of the header, and the team panel under it.
 *
 * The two dialogs the panel opens are mounted here, beside it: they are drawn
 * over the whole page, so a press inside one is a press outside the panel.
 */
export default function UsersMenu() {
  const { user } = useAuth();
  const { fields } = useFieldData();
  const { log } = useFarmActions();

  const [isOpen, setIsOpen] = useState(false);
  const [dialog, setDialog] = useState<"account" | "password" | null>(null);
  // Null adds somebody new. Kept after closing, for the dialog to close on.
  const [editing, setEditing] = useState<PublicAccount | null>(null);
  const notice = useNotice();

  const menuRef = useRef<HTMLDivElement>(null);
  // Not while a dialog is up, or using it would close the panel behind it, and
  // with it the message saying what was changed.
  const isFrontmost = isOpen && dialog === null;
  useEffect(() => {
    if (!isFrontmost) return;
    const handlePress = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setIsOpen(false);
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsOpen(false);
    };
    document.addEventListener("mousedown", handlePress);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handlePress);
      document.removeEventListener("keydown", handleKey);
    };
  }, [isFrontmost]);

  if (!user) return null;

  const closeDialog = (open: boolean) => {
    if (!open) setDialog(null);
  };

  return (
    <div className="relative" ref={menuRef}>
      <button
        onClick={() => setIsOpen(!isOpen)}
        aria-expanded={isOpen}
        className={`flex items-center gap-2.5 px-3 py-1.5 rounded-lg border text-sm font-medium transition-all shadow-xs cursor-pointer ${
          isOpen
            ? "bg-zinc-100 border-zinc-300 text-zinc-900 dark:bg-zinc-800 dark:border-zinc-700 dark:text-zinc-100 ring-2 ring-brand-500/20"
            : "bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800/80 hover:border-zinc-300"
        }`}
        title={t.usersTitle}
      >
        <span className="relative">
          <Avatar person={user} size="xs" />
          {user.mustChangePassword && (
            <ShieldAlert className="absolute -top-1.5 -right-1.5 w-3 h-3 text-amber-500" />
          )}
        </span>
        <span className="flex-col text-left leading-tight hidden @4xl:flex">
          <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-100 truncate max-w-[110px]">
            {personName(user)}
          </span>
          <span className="text-[10px] text-zinc-500 dark:text-zinc-400 truncate max-w-[110px]">
            {ROLE_SHORT_TITLES[user.role]}
          </span>
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-zinc-400 transition-transform duration-200 ${
            isOpen ? "rotate-180 text-zinc-700 dark:text-zinc-200" : ""
          }`}
        />
      </button>

      {isOpen && (
        <TeamPanel
          user={user}
          notice={notice.message}
          onDismissNotice={notice.dismiss}
          onClose={() => setIsOpen(false)}
          onChangePassword={() => setDialog("password")}
          onEditPerson={(account) => {
            setEditing(account);
            setDialog("account");
          }}
        />
      )}

      <AccountDialog
        open={dialog === "account"}
        onOpenChange={closeDialog}
        account={editing}
        fields={fields}
        onDone={(message) => {
          notice.show(message);
          log(message, editing ? "user_edit" : "user_add");
        }}
      />
      <ChangePasswordDialog open={dialog === "password"} onOpenChange={closeDialog} />
    </div>
  );
}
