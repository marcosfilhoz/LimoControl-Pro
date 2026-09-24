import React, { useState } from "react";
import { useAuth } from "../auth/AuthContext";
import { Button } from "../components/Button";

function formatDate(value: string | null) {
  if (!value) return "";
  return new Intl.DateTimeFormat("en-US", {
    month: "2-digit",
    day: "2-digit",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${value}T00:00:00Z`));
}

export function SubscriptionBlockedPage() {
  const { logout, refreshSubscription, subscription } = useAuth();
  const [checking, setChecking] = useState(false);

  async function checkAgain() {
    setChecking(true);
    try {
      await refreshSubscription();
    } finally {
      setChecking(false);
    }
  }

  return (
    <div className="grid min-h-screen place-items-center bg-slate-50 px-4">
      <div className="w-full max-w-lg rounded-2xl border border-red-200 bg-white p-6 shadow-sm">
        <div className="text-xs font-semibold uppercase tracking-wide text-red-600">Access suspended</div>
        <h1 className="mt-2 text-2xl font-semibold text-slate-900">Payment required</h1>
        <p className="mt-3 text-sm leading-6 text-slate-600">
          The payment due on {formatDate(subscription?.dueDate || null)} has exceeded the grace period.
        </p>
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <div className="font-semibold">Action required to restore access</div>
          <div className="mt-1">
            Please regularize the outstanding payment and contact support. Access will be restored after payment
            confirmation.
          </div>
          {subscription?.supportMessage ? <div className="mt-2">{subscription.supportMessage}</div> : null}
        </div>
        <div className="mt-6 flex flex-wrap gap-2">
          <Button onClick={checkAgain} disabled={checking}>
            {checking ? "Checking..." : "Check access again"}
          </Button>
          <Button variant="ghost" onClick={logout}>
            Sign out
          </Button>
        </div>
      </div>
    </div>
  );
}
