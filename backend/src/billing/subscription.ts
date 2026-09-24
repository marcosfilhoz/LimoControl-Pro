import type { SubscriptionSettings, SubscriptionStatus } from "../store/types";

const DAY_MS = 24 * 60 * 60 * 1000;

function parseDateOnly(value: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) throw new Error(`Invalid date: ${value}`);
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
}

function formatDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function todayUtc(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export function addDays(date: string, days: number): string {
  const parsed = parseDateOnly(date);
  parsed.setUTCDate(parsed.getUTCDate() + days);
  return formatDateOnly(parsed);
}

export function calculateSubscriptionStatus(
  settings: SubscriptionSettings,
  now: Date = new Date(),
): SubscriptionStatus {
  if (!settings.enabled || !settings.dueDate) {
    return {
      ...settings,
      state: "active",
      blocked: false,
      daysUntilDue: null,
      daysOverdue: 0,
      graceUntil: settings.dueDate ? addDays(settings.dueDate, settings.graceDays) : null,
    };
  }

  const due = parseDateOnly(settings.dueDate);
  const today = todayUtc(now);
  const daysUntilDue = Math.round((due.getTime() - today.getTime()) / DAY_MS);
  const daysOverdue = Math.max(0, -daysUntilDue);
  const graceUntil = addDays(settings.dueDate, settings.graceDays);

  let state: SubscriptionStatus["state"] = "active";
  if (daysUntilDue < -settings.graceDays) {
    state = "blocked";
  } else if (daysUntilDue < 0) {
    state = "overdue_grace";
  } else if (daysUntilDue <= settings.warningDays) {
    state = "due_soon";
  }

  return {
    ...settings,
    state,
    blocked: state === "blocked",
    daysUntilDue,
    daysOverdue,
    graceUntil,
  };
}
