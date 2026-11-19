import type { ReactNode } from "react";

export function Shell({ top, nav, merchant, children }: { top: ReactNode; nav: ReactNode; merchant?: boolean; children: ReactNode }) {
  return (
    <div data-merchant-ui={merchant ? "" : undefined} className="flex min-h-dvh w-full flex-1 flex-col gap-2 bg-shell p-2 lg:grid lg:grid-cols-[16rem_minmax(0,1fr)] lg:grid-rows-[auto_1fr] lg:gap-2.5 lg:p-2.5">
      <div className="sticky top-0 z-20 -mt-2 grid min-w-0 gap-2 bg-shell pt-2 lg:contents">
        <header className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-1 px-2 text-white lg:col-span-2">{top}</header>
        <aside className="min-w-0 rounded-panel bg-white p-2 lg:sticky lg:top-2.5 lg:max-h-[calc(100dvh-1.25rem)] lg:self-start lg:overflow-y-auto lg:p-3">{nav}</aside>
      </div>
      <main className="min-w-0 rounded-panel bg-canvas">
        <div className="mx-auto w-full max-w-5xl p-4 sm:p-6">{children}</div>
      </main>
    </div>
  );
}
