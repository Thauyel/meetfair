"use client";

import { useRouter } from "@/i18n/navigation";
import { startLeaving } from "@/lib/leaving";

/** Navigation inside the app. Always through here: it keeps delayed address updates from cancelling it. */
export function useGo() {
  const router = useRouter();
  return (path: string) => {
    startLeaving();
    router.push(path);
  };
}
