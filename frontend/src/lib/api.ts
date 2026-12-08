import { clearToken, getToken } from "./storage";

const API_URL: string = import.meta.env.VITE_API_URL || "";

export type ApiError = { error: string } | { error: unknown };

export type SubscriptionState = "active" | "due_soon" | "overdue_grace" | "blocked";

export type SubscriptionSettings = {
  id: string;
  enabled: boolean;
  dueDate: string | null;
  warningDays: number;
  graceDays: number;
  monthlyAmount: number | null;
  supportMessage: string | null;
  createdAt: string;
  updatedAt: string;
};

export type SubscriptionStatus = SubscriptionSettings & {
  state: SubscriptionState;
  blocked: boolean;
  daysUntilDue: number | null;
  daysOverdue: number;
  graceUntil: string | null;
};

export type SubscriptionPayment = {
  id: string;
  paidAt: string;
  amount: number | null;
  previousDueDate: string | null;
  newDueDate: string;
  notes: string | null;
  recordedByUserId: string;
  createdAt: string;
};

async function request<T>(path: string, init?: RequestInit, timeoutMs = 15000): Promise<T> {
  if (!API_URL) {
    throw {
      status: 0,
      body: { error: "VITE_API_URL is not configured in the frontend (Vercel)." },
    };
  }

  const token = getToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(init?.headers as Record<string, string> | undefined),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { ...init, headers, signal: controller.signal });
  } catch (e: any) {
    // e.name === 'AbortError' when timed out
    throw {
      status: 0,
      body: {
        error:
          e?.name === "AbortError"
            ? `Timeout (${timeoutMs}ms) while connecting to the API.`
            : "Network error while connecting to the API.",
      },
    };
  } finally {
    clearTimeout(t);
  }
  if (res.status === 401) {
    clearToken();
  }
  const isJson = (res.headers.get("content-type") || "").includes("application/json");
  const body = isJson ? await res.json() : await res.text();
  if (!res.ok) {
    if (
      res.status === 402 &&
      typeof window !== "undefined" &&
      typeof body === "object" &&
      body &&
      "code" in body &&
      body.code === "SUBSCRIPTION_BLOCKED"
    ) {
      window.dispatchEvent(new CustomEvent("limocontrol:subscription-blocked"));
    }
    throw { status: res.status, body };
  }
  return body as T;
}

export const api = {
  login: (email: string, password: string) =>
    request<{ token: string; user: { id: string; name: string; email: string; role: string } }>(
      "/auth/login",
      { method: "POST", body: JSON.stringify({ email, password }) },
    ),

  subscriptionStatus: () => request<SubscriptionStatus>("/billing/status"),
  subscriptionConfig: () => request<SubscriptionSettings>("/billing/config"),
  subscriptionUpdate: (data: Partial<Pick<
    SubscriptionSettings,
    "enabled" | "dueDate" | "warningDays" | "graceDays" | "monthlyAmount" | "supportMessage"
  >>) =>
    request<SubscriptionSettings>("/billing/config", {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  subscriptionPayments: () => request<SubscriptionPayment[]>("/billing/payments"),
  subscriptionRecordPayment: (data: {
    paidAt: string;
    amount?: number | null;
    newDueDate: string;
    notes?: string | null;
  }) =>
    request<{ settings: SubscriptionSettings; payment: SubscriptionPayment }>("/billing/payments", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  dashboard: () =>
    request<{ totalTrips: number; totalRevenue: number; totalMiles: number; avgDurationMinutes: number }>(
      "/dashboard",
    ),

  driversList: () => request<Array<{ id: string; name: string; phone?: string; license?: string; active: boolean }>>("/drivers"),
  driverCreate: (data: { name: string; phone?: string; license?: string }) =>
    request("/drivers", { method: "POST", body: JSON.stringify(data) }),
  driverUpdate: (id: string, data: { name: string; phone?: string; license?: string }) =>
    request(`/drivers/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  driverDelete: (id: string) => request(`/drivers/${id}`, { method: "DELETE" }),
  driverSetActive: (id: string, active: boolean) =>
    request(`/drivers/${id}/active`, { method: "PATCH", body: JSON.stringify({ active }) }),

  clientsList: () => request<Array<{ id: string; name: string; phone?: string; address?: string; companyId?: string; active: boolean }>>("/clients"),
  clientCreate: (data: { name: string; phone?: string; address?: string; companyId?: string }) =>
    request("/clients", { method: "POST", body: JSON.stringify(data) }),
  clientUpdate: (id: string, data: { name: string; phone?: string; address?: string; companyId?: string }) =>
    request(`/clients/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  clientDelete: (id: string) => request(`/clients/${id}`, { method: "DELETE" }),
  clientSetActive: (id: string, active: boolean) =>
    request(`/clients/${id}/active`, { method: "PATCH", body: JSON.stringify({ active }) }),

  companiesList: () => request<Array<{ id: string; name: string; phone?: string; active: boolean }>>("/companies"),
  companyCreate: (data: { name: string; phone?: string }) => request("/companies", { method: "POST", body: JSON.stringify(data) }),
  companyUpdate: (id: string, data: { name: string; phone?: string }) =>
    request(`/companies/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  companyDelete: (id: string) => request(`/companies/${id}`, { method: "DELETE" }),
  companySetActive: (id: string, active: boolean) =>
    request(`/companies/${id}/active`, { method: "PATCH", body: JSON.stringify({ active }) }),

  vehiclesList: () =>
    request<Array<{ id: string; name: string; brand?: string; model?: string; color?: string; plate?: string; active: boolean }>>(
      "/vehicles"
    ),
  vehicleCreate: (data: { name: string; brand?: string; model?: string; color?: string; plate?: string }) =>
    request("/vehicles", { method: "POST", body: JSON.stringify(data) }),
  vehicleUpdate: (id: string, data: { name: string; brand?: string; model?: string; color?: string; plate?: string }) =>
    request(`/vehicles/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  vehicleDelete: (id: string) => request(`/vehicles/${id}`, { method: "DELETE" }),
  vehicleSetActive: (id: string, active: boolean) =>
    request(`/vehicles/${id}/active`, { method: "PATCH", body: JSON.stringify({ active }) }),

  usersList: () => request<Array<{ id: string; name: string; email: string; role: string; driverId?: string; createdAt: string }>>("/users"),
  userCreate: (data: { name: string; email: string; password: string; role: "admin" | "user" | "driver" | "dev"; driverId?: string }) =>
    request("/users", { method: "POST", body: JSON.stringify(data) }),
  userUpdate: (id: string, data: { name?: string; role?: "admin" | "user" | "driver" | "dev"; driverId?: string | null }) =>
    request(`/users/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  userDelete: (id: string) => request(`/users/${id}`, { method: "DELETE" }),
  userResetPassword: (id: string) => request(`/users/${id}/reset-password`, { method: "POST" }),

  settingsGet: () =>
    request<{
      ownerCompanyId?: string | null;
      logoDataUrl?: string | null;
      useVerticalLogo?: boolean;
      useLogoColor?: boolean;
      enabledModules: string[];
      pdfCompany?: string | null;
      pdfEmail?: string | null;
      pdfPhone?: string | null;
    }>("/settings"),
  settingsUpdate: (data: {
    ownerCompanyId?: string | null;
    logoDataUrl?: string | null;
    useVerticalLogo?: boolean;
    useLogoColor?: boolean;
    enabledModules?: string[];
    pdfCompany?: string | null;
    pdfEmail?: string | null;
    pdfPhone?: string | null;
  }) =>
    request<{
      ownerCompanyId?: string | null;
      logoDataUrl?: string | null;
      useVerticalLogo?: boolean;
      useLogoColor?: boolean;
      enabledModules: string[];
      pdfCompany?: string | null;
      pdfEmail?: string | null;
      pdfPhone?: string | null;
    }>("/settings", {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  settingsExport: () => request<string>("/settings/export", undefined, 120000),
  settingsImport: (text: string) =>
    request<{
      imported: {
        companies: number;
        drivers: number;
        clients: number;
        vehicles: number;
        users: number;
        trips: number;
        subscriptionPayments: number;
      };
    }>("/settings/import", { method: "POST", body: JSON.stringify({ text }) }, 120000),

  tripsList: () =>
    request<
      Array<{
        id: string;
        driverId: string;
        clientId: string | null;
        companyId: string;
        vehicleId?: string | null;
        tripType?: "transfer" | "hourly";
        hourlyStartTime?: string;
        hourlyEndTime?: string;
        vehicleType?: "SUV" | "Sedan" | "Economy" | "First Class" | null;
        cnf?: string;
        flightNumber?: string;
        // Free-text (e.g., greeter name / instructions). Empty/undefined means no meet & greet.
        meetGreet?: string | null;
        clientPhone?: string;
        startAt: string;
        endAt: string;
        origin: string;
        destination: string;
        stop?: string;
        miles: number;
        durationMinutes: number;
        price: number;
        received: boolean;
        status: "pending" | "in_progress" | "on_stop" | "completed";
        startedAt?: string;
        finishedAt?: string;
        notes?: string;
      }>
    >("/trips"),
  tripCreate: (data: {
    driverId: string;
    clientId?: string;
    clientName?: string;
    companyId: string;
    vehicleId?: string | null;
    tripType?: "transfer" | "hourly";
    hourlyStartTime?: string;
    hourlyEndTime?: string;
    vehicleType?: "SUV" | "Sedan" | "Economy" | "First Class" | null;
    cnf?: string;
    flightNumber?: string;
    flightDetails?: string;
    meetGreet?: string;
    clientPhone?: string;
    startAt: string;
    endAt: string;
    origin: string;
    destination: string;
    stop?: string;
    miles: number;
    durationMinutes: number;
    price: number;
    driverValue?: number | null;
    received?: boolean;
    notes?: string;
  }) => request("/trips", { method: "POST", body: JSON.stringify(data) }),
  tripUpdate: (id: string, data: {
    driverId: string;
    clientId?: string;
    clientName?: string;
    companyId: string;
    vehicleId?: string | null;
    tripType?: "transfer" | "hourly";
    hourlyStartTime?: string;
    hourlyEndTime?: string;
    vehicleType?: "SUV" | "Sedan" | "Economy" | "First Class" | null;
    cnf?: string;
    flightNumber?: string;
    flightDetails?: string;
    meetGreet?: string;
    clientPhone?: string;
    startAt: string;
    endAt: string;
    origin: string;
    destination: string;
    stop?: string;
    miles: number;
    durationMinutes: number;
    price: number;
    driverValue?: number | null;
    received?: boolean;
    notes?: string;
  }) => request(`/trips/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  tripSetReceived: (id: string, received: boolean) =>
    request(`/trips/${id}/received`, { method: "PATCH", body: JSON.stringify({ received }) }),
  tripStart: (id: string) =>
    request<Awaited<ReturnType<typeof api.tripsList>>[0]>(`/trips/${id}/start`, { method: "PATCH" }),
  tripPause: (id: string) =>
    request<Awaited<ReturnType<typeof api.tripsList>>[0]>(`/trips/${id}/pause`, { method: "PATCH" }),
  tripResume: (id: string) =>
    request<Awaited<ReturnType<typeof api.tripsList>>[0]>(`/trips/${id}/resume`, { method: "PATCH" }),
  tripFinish: (id: string) =>
    request<Awaited<ReturnType<typeof api.tripsList>>[0]>(`/trips/${id}/finish`, { method: "PATCH" }),
  tripDelete: (id: string) => request(`/trips/${id}`, { method: "DELETE" }),
};


