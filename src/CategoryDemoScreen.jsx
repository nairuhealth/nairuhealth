import React, { useLayoutEffect, useRef } from "react";
import { ChevronLeft, ShieldCheck } from "lucide-react";
import { focusWithoutScrolling } from "./focusWithoutScrolling.js";
import { REVIEW_CATEGORIES } from "../demo/owasp/categories.js";

const TEXT = "#1C2333";
const MUTED = "#6B7280";
const SURFACE = "#FFFFFF";
const BORDER = "#ECEAE1";
const CORAL = "#E3492F";
const CORAL_DIM = "#FCE1DA";
const FONT_DISPLAY = "'Fraunces', ui-serif, Georgia, serif";
const FONT_BODY = "'Inter', ui-sans-serif, system-ui, sans-serif";
const FONT_MONO = "'IBM Plex Mono', ui-monospace, monospace";

export default function CategoryDemoScreen({ onBack }) {
  const headingRef = useRef(null);

  useLayoutEffect(() => {
    const scroller = document.querySelector("[data-app-scroll]");
    if (scroller) scroller.scrollTop = 0;
    focusWithoutScrolling(headingRef.current);
  }, []);

  return (
    <div className="px-5 pb-6 pt-6">
      <div className="flex items-center gap-3">
        <h1
          ref={headingRef}
          tabIndex={-1}
          style={{ order: 3, fontFamily: FONT_DISPLAY, color: TEXT, fontSize: 22, fontWeight: 500 }}
        >
          Review categories
        </h1>
        <button onClick={onBack} className="p-1 -ml-1" type="button" aria-label="Back" style={{ order: 1 }}>
          <ChevronLeft size={20} color={MUTED} />
        </button>
        <div className="w-9 h-9 rounded-full flex items-center justify-center" style={{ order: 2, background: CORAL_DIM }}>
          <ShieldCheck size={16} color={CORAL} />
        </div>
      </div>
      <p style={{ fontFamily: FONT_BODY, color: MUTED, fontSize: 12.5, marginTop: 8, lineHeight: 1.45 }}>
        Dummy findings for a pull-request demo. One example for each OWASP Top 10:2025 category.
      </p>
      <div className="flex flex-col gap-2.5 mt-5">
        {REVIEW_CATEGORIES.map((item) => (
          <article key={item.id} className="rounded-2xl p-4" style={{ background: SURFACE, border: `1px solid ${BORDER}` }}>
            <div className="flex items-center justify-between gap-2">
              <span
                className="px-2 py-0.5 rounded-full"
                style={{ background: CORAL_DIM, color: TEXT, fontFamily: FONT_MONO, fontSize: 10, fontWeight: 500 }}
              >
                {item.id}
              </span>
            </div>
            <p style={{ fontFamily: FONT_BODY, color: TEXT, fontSize: 13.5, fontWeight: 600, marginTop: 8 }}>{item.name}</p>
            <p style={{ fontFamily: FONT_BODY, color: MUTED, fontSize: 12, lineHeight: 1.45, marginTop: 4 }}>{item.impact}</p>
          </article>
        ))}
      </div>
    </div>
  );
}
