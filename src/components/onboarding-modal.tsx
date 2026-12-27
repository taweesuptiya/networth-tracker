"use client";

import Link from "next/link";
import { useState } from "react";

export const ONBOARDING_KEY = "ledger_onboarded_v1";

// One step per item in the menu, in the same order.
const steps = [
  {
    num: "01",
    tag: "Dashboard",
    href: "/",
    title: "Start here.",
    body: "The dashboard shows what you are worth, what to fix next, and the key answers from the other pages. Most days it is all you need.",
  },
  {
    num: "02",
    tag: "Own & owe",
    href: "/own",
    title: "What you have, less your debts.",
    body: "Investments, cash, the home, loans and bills. Each line gives the answer, and a button when something needs you.",
  },
  {
    num: "03",
    tag: "Money in & out",
    href: "/money",
    title: "Where the money goes.",
    body: "Income, spending, subscriptions, work costs and the household. Open a line to see the detail behind it.",
  },
  {
    num: "04",
    tag: "Plan ahead",
    href: "/ahead",
    title: "What comes next.",
    body: "Cash for the coming weeks, budget, savings, goals and the long-term projection.",
  },
  {
    num: "05",
    tag: "Records",
    href: "/records",
    title: "Keep it right.",
    body: "Upload bank and card statements, look up a transaction, and answer the questions the tracker isn't sure about. Can't find something? Use Find a tool in the menu.",
  },
];

export function OnboardingModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [step, setStep] = useState(0);
  const current = steps[step];
  const isLast = step === steps.length - 1;
  const isFirst = step === 0;

  function handleClose() {
    localStorage.setItem(ONBOARDING_KEY, "1");
    setStep(0);
    onClose();
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/50" onClick={handleClose} />

      {/* Card */}
      <div className="relative bg-paper border rounded-2xl w-full max-w-sm shadow-2xl overflow-hidden">

        {/* Progress bar */}
        <div className="h-px bg-ink/10 w-full">
          <div
            className="h-px bg-oxblood transition-all duration-500"
            style={{ width: `${((step + 1) / steps.length) * 100}%` }}
          />
        </div>

        <div className="p-8">
          {/* Tag + step counter */}
          <div className="flex items-center justify-between mb-6">
            <span className="text-[10px] font-mono uppercase tracking-[0.2em] text-oxblood">
              {current.tag}
            </span>
            <span className="text-[10px] font-mono text-ink-faint">
              {current.num} / {String(steps.length).padStart(2, "0")}
            </span>
          </div>

          {/* Title */}
          <h2 className="display text-3xl leading-tight mb-4">
            {current.title}
          </h2>

          {/* Body */}
          <p className="text-sm text-ink-subtle leading-relaxed min-h-[72px]">
            {current.body}
          </p>
          <Link href={current.href} onClick={handleClose} className="text-sm underline hover:text-ink inline-block mt-3">
            Open {current.tag}
          </Link>

          {/* Dot indicators */}
          <div className="flex gap-1.5 mt-6 mb-8">
            {steps.map((_, i) => (
              <button
                key={i}
                aria-label={`Step ${i + 1}: ${steps[i].tag}`}
                onClick={() => setStep(i)}
                className={
                  "h-1 rounded-full transition-all duration-300 " +
                  (i === step ? "w-5 bg-oxblood" : "w-1.5 bg-ink/20 hover:bg-ink/40")
                }
              />
            ))}
          </div>

          {/* Actions */}
          <div className="flex items-center justify-between">
            <button
              className="text-[11px] uppercase tracking-[0.18em] text-ink-faint hover:text-ink transition-colors"
              onClick={handleClose}
            >
              Skip
            </button>

            <div className="flex gap-2">
              {!isFirst && (
                <button
                  className="text-[11px] uppercase tracking-[0.18em] px-4 py-2 border rounded-lg text-ink-subtle hover:text-ink transition-colors"
                  onClick={() => setStep(step - 1)}
                >
                  Back
                </button>
              )}
              <button
                className="text-[11px] uppercase tracking-[0.18em] px-4 py-2 bg-ink text-paper rounded-lg hover:opacity-90 transition-opacity"
                onClick={() => (isLast ? handleClose() : setStep(step + 1))}
              >
                {isLast ? "Get started" : "Next →"}
              </button>
            </div>
          </div>
        </div>

        {/* Close × */}
        <button
          className="absolute top-4 right-4 text-ink-faint hover:text-ink transition-colors p-1"
          onClick={handleClose}
          aria-label="Close"
        >
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <path d="M1 1l12 12M13 1L1 13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
      </div>
    </div>
  );
}
