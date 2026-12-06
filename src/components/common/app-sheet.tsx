"use client";

import type { ReactNode } from "react";
import { Drawer as DrawerPrimitive } from "@base-ui/react/drawer";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { cn } from "@/lib/utils";

/**
 * Uygulamanın standart alt çekmecesi (Bottom Sheet): tutamaç, başlık, kaydırılabilir gövde,
 * isteğe bağlı sabit alt aksiyon alanı. Masaüstünde ortalanır.
 *
 * Mobil klavye: Base UI `VirtualKeyboardProvider` odaklanan alanı görünür tutar ve
 * `--drawer-keyboard-inset` değişkenini verir; alt aksiyon alanı bu kadar yukarı itilerek
 * "Kaydet" butonu klavye açıkken de görünür kalır. Başlık/alt alan kaydırılmaz (touch-none),
 * yalnızca gövde dikey kayar — sayfa arkada kilitli kalır, çekmece "donmaz".
 */
export function AppSheet({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  className,
  bodyClassName,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <Drawer open={open} onOpenChange={onOpenChange} showSwipeHandle>
      <DrawerPrimitive.VirtualKeyboardProvider>
        <DrawerContent
          className={cn(
            "touch-none border-border bg-card md:mx-auto md:max-w-lg data-[swipe-direction=down]:rounded-t-[1.75rem]",
            className,
          )}
        >
          <DrawerHeader className="px-5 pt-3 pb-2 text-left group-data-[swipe-axis=y]/drawer-popup:text-left">
            <DrawerTitle className="font-display text-xl font-semibold">{title}</DrawerTitle>
            {description && <DrawerDescription>{description}</DrawerDescription>}
          </DrawerHeader>
          <div
            className={cn(
              "min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain px-5 pt-2 pb-4",
              bodyClassName,
            )}
          >
            {children}
          </div>
          {footer && (
            <div className="shrink-0 border-t border-border/70 bg-card px-5 pt-3 pb-[calc(max(1rem,env(safe-area-inset-bottom))+var(--drawer-keyboard-inset,0px))]">
              {footer}
            </div>
          )}
        </DrawerContent>
      </DrawerPrimitive.VirtualKeyboardProvider>
    </Drawer>
  );
}
