"use client";

import { lazy, Suspense, useSyncExternalStore } from "react";

// The app reads the URL and browser storage on first render, so it only runs in the browser. Until it is there, the
// page already says what this is: the introduction and the footer are part of the HTML.
const MeetApp = lazy(() => import("./meet-app"));
const never = () => () => {};

export function AppLoader({ intro, footer }: { intro: React.ReactNode; footer: React.ReactNode }) {
  const inBrowser = useSyncExternalStore(never, () => true, () => false);
  const shell = (
    <>
      <div className="mf-map"><div className="tb-skel" style={{ height: "100%" }} /></div>
      <div className="mf-panel" aria-busy="true">
        {intro}
        <div className="tb-skel" style={{ height: 132 }} />
        <div className="tb-skel" style={{ height: 132 }} />
        {footer}
      </div>
    </>
  );
  return inBrowser ? <Suspense fallback={shell}><MeetApp intro={intro} footer={footer} /></Suspense> : shell;
}
