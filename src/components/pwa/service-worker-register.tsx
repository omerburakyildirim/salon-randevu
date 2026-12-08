"use client";

import { useEffect } from "react";
import { toast } from "sonner";

const UPDATE_CHECK_MS = 30 * 60_000;

/**
 * Service Worker kaydı ve güncelleme yöneticisi.
 *  - `/sw.js` her deploy'da değişir; tarayıcı yeni sürümü indirir, tüm sayfa ve dosyaları önbelleğe alır,
 *    sonra devreye girer (eski önbellek silinir).
 *  - Yeni sürüm devreye girdiğinde kullanıcıyı bölmeyiz: uygulama arka plandaysa sessizce yenilenir,
 *    öndeyse "Yeni sürüm hazır" bildirimi çıkar ve bir sonraki arka plana geçişte yenilenir.
 *  - Ön plana dönünce, internet gelince ve periyodik olarak güncelleme kontrol edilir.
 */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;

    const sw = navigator.serviceWorker;
    let registration: ServiceWorkerRegistration | null = null;
    const hadController = Boolean(sw.controller);
    let reloadPending = false;
    let reloading = false;

    const reload = () => {
      if (reloading) return;
      reloading = true;
      window.location.reload();
    };

    const checkForUpdate = () => {
      if (!navigator.onLine) return;
      void registration?.update().catch(() => {});
    };

    const onControllerChange = () => {
      // İlk kurulumda (önceden SW yoktu) sayfayı yenilemeye gerek yok
      if (!hadController) return;
      if (document.visibilityState === "hidden") {
        reload();
        return;
      }
      reloadPending = true;
      toast("Yeni sürüm hazır", {
        description: "Uygulama bir sonraki açılışta güncellenecek.",
        duration: 10_000,
        action: { label: "Şimdi yenile", onClick: reload },
      });
    };

    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        if (reloadPending) reload();
      } else {
        checkForUpdate();
      }
    };

    sw.addEventListener("controllerchange", onControllerChange);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", checkForUpdate);
    const timer = window.setInterval(checkForUpdate, UPDATE_CHECK_MS);

    sw.register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then((reg) => {
        registration = reg;
      })
      .catch(() => {});

    return () => {
      sw.removeEventListener("controllerchange", onControllerChange);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", checkForUpdate);
      window.clearInterval(timer);
    };
  }, []);

  return null;
}
