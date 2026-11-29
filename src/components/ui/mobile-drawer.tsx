"use client";

import { Menu, X } from "lucide-react";
import { Dialog } from "radix-ui";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";

export function MobileDrawer({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>
        <Button
          aria-label={`Open ${label.toLowerCase()}`}
          variant="outline"
          size="icon-lg"
          className="size-11"
        >
          <Menu aria-hidden="true" />
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/55" />
        <Dialog.Content className="fixed inset-y-0 right-0 z-50 w-[min(22rem,100%)] overflow-y-auto bg-white p-5 shadow-2xl">
          <div className="mb-6 flex items-center justify-between gap-3">
            <Dialog.Title className="text-ink text-lg font-bold">{label}</Dialog.Title>
            <Dialog.Close asChild>
              <Button
                aria-label="Close navigation"
                variant="ghost"
                size="icon-lg"
                className="size-11"
              >
                <X aria-hidden="true" />
              </Button>
            </Dialog.Close>
          </div>
          <Dialog.Description className="sr-only">
            Choose a destination.
          </Dialog.Description>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export const DrawerLink = Dialog.Close;
