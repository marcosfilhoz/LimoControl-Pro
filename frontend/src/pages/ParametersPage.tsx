import React, { useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "../auth/AuthContext";
import { Button } from "../components/Button";
import { api, SubscriptionPayment, SubscriptionSettings } from "../lib/api";

type SettingsState = {
  ownerCompanyId?: string | null;
  logoDataUrl?: string | null;
  useVerticalLogo?: boolean;
  useLogoColor?: boolean;
  enabledModules: string[];
  pdfCompany?: string | null;
  pdfEmail?: string | null;
  pdfPhone?: string | null;
};

const moduleOptions = [
  { id: "home", label: "Home" },
  { id: "dashboard", label: "Dashboard" },
  { id: "driver-trips", label: "Driver Trips" },
  { id: "trips", label: "Trips" },
  { id: "drivers", label: "Drivers" },
  { id: "clients", label: "Clients" },
  { id: "companies", label: "Companies" },
  { id: "vehicles", label: "Vehicles" },
  { id: "users", label: "Users" },
];

const backupSections = [
  ["companies", "Empresas"],
  ["drivers", "Motoristas"],
  ["vehicles", "Veículos"],
  ["clients", "Clientes"],
  ["users", "Usuários"],
  ["settings", "Configurações"],
  ["subscription", "Cobrança"],
  ["subscriptionPayments", "Pagamentos"],
  ["trips", "Viagens"],
] as const;

function readBackupFile(text: string) {
  const trimmed = text.replace(/^\uFEFF/, "").trim();
  if (!trimmed) throw new Error("O arquivo está vazio.");
  const jsonText = trimmed.startsWith("LIMOCONTROL_BACKUP_V1")
    ? trimmed.slice("LIMOCONTROL_BACKUP_V1".length).trim()
    : trimmed;
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(jsonText);
  } catch {
    throw new Error("O arquivo não é um backup de texto válido.");
  }
  if (!data || data.version !== 1) throw new Error("O arquivo não é um backup de texto válido.");
  return data;
}

function backupSteps(data: Record<string, unknown>) {
  return backupSections
    .map(([section, label]) => {
      if (section === "settings" || section === "subscription") {
        return { section, label, records: data[section] ? [data[section]] : [] };
      }
      const records = data[section];
      return { section, label, records: Array.isArray(records) ? records : [] };
    })
    .filter((step) => step.records.length > 0);
}

function formatUsDate(value: string | null) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-US", {
    month: "2-digit",
    day: "2-digit",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${value.slice(0, 10)}T00:00:00Z`));
}

export function ParametersPage() {
  const { refreshSubscription, user } = useAuth();
  const isDev = user?.role === "dev";

  const [companies, setCompanies] = useState<Array<{ id: string; name: string }>>([]);
  const [settings, setSettings] = useState<SettingsState | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [billing, setBilling] = useState<SubscriptionSettings | null>(null);
  const [payments, setPayments] = useState<SubscriptionPayment[]>([]);
  const [billingSaving, setBillingSaving] = useState(false);
  const [paymentSaving, setPaymentSaving] = useState(false);
  const [paymentDate, setPaymentDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [paymentAmount, setPaymentAmount] = useState("");
  const [newDueDate, setNewDueDate] = useState("");
  const [paymentNotes, setPaymentNotes] = useState("");
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<{ label: string; completed: number; total: number } | null>(null);
  const [backupMessage, setBackupMessage] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isDev) return;
    let alive = true;
    setLoading(true);
    Promise.all([
      api.settingsGet(),
      api.companiesList(),
      api.subscriptionConfig(),
      api.subscriptionPayments(),
    ])
      .then(([s, c, billingConfig, billingPayments]) => {
        if (!alive) return;
        setSettings({
          ownerCompanyId: s.ownerCompanyId ?? null,
          logoDataUrl: s.logoDataUrl ?? null,
          useVerticalLogo: s.useVerticalLogo ?? false,
          useLogoColor: s.useLogoColor ?? false,
          enabledModules: s.enabledModules || [],
          pdfCompany: s.pdfCompany ?? null,
          pdfEmail: s.pdfEmail ?? null,
          pdfPhone: s.pdfPhone ?? null,
        });
        setCompanies(c.map((item) => ({ id: item.id, name: item.name })));
        setBilling(billingConfig);
        setPayments(billingPayments);
        setPaymentAmount(billingConfig.monthlyAmount == null ? "" : String(billingConfig.monthlyAmount));
        setNewDueDate(billingConfig.dueDate || "");
      })
      .catch(() => {
        if (alive) setError("Could not load settings.");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [isDev]);

  const enabledModules = settings?.enabledModules ?? [];

  const ownerCompanyName = useMemo(() => {
    if (!settings?.ownerCompanyId) return "No linked company";
    const company = companies.find((c) => c.id === settings.ownerCompanyId);
    return company?.name || "Company not found";
  }, [companies, settings?.ownerCompanyId]);

  function toggleModule(moduleId: string) {
    if (!settings) return;
    const next = enabledModules.includes(moduleId)
      ? enabledModules.filter((id) => id !== moduleId)
      : [...enabledModules, moduleId];
    setSettings({ ...settings, enabledModules: next });
    setSaved(false);
  }

  async function onLogoChange(file?: File | null) {
    if (!settings) return;
    setSaved(false);
    if (!file) {
      setSettings({ ...settings, logoDataUrl: null });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : null;
      setSettings({ ...settings, logoDataUrl: result });
    };
    reader.readAsDataURL(file);
  }

  async function save() {
    if (!settings) return;
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const updated = await api.settingsUpdate({
        ownerCompanyId: settings.ownerCompanyId ?? null,
        logoDataUrl: settings.logoDataUrl ?? null,
        useVerticalLogo: settings.useVerticalLogo ?? false,
        useLogoColor: settings.useLogoColor ?? false,
        enabledModules: settings.enabledModules,
        pdfCompany: settings.pdfCompany ?? null,
        pdfEmail: settings.pdfEmail ?? null,
        pdfPhone: settings.pdfPhone ?? null,
      });
      setSettings(updated);
      setSaved(true);
    } catch {
      setError("Could not save settings.");
    } finally {
      setSaving(false);
    }
  }

  async function exportData() {
    setExporting(true);
    setError(null);
    setBackupMessage(null);
    try {
      const text = await api.settingsExport();
      const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const stamp = new Date().toISOString().slice(0, 10);
      link.href = url;
      link.download = `limocontrol-dados-${stamp}.txt`;
      link.click();
      URL.revokeObjectURL(url);
      setBackupMessage("Arquivo de texto gerado.");
    } catch {
      setError("Não foi possível exportar os dados.");
    } finally {
      setExporting(false);
    }
  }

  async function importData(file?: File | null) {
    if (!file) return;
    const confirmed = window.confirm(
      "Importar este arquivo? Registros com o mesmo id serão atualizados e os que faltam serão criados. Nada é apagado."
    );
    if (importInputRef.current) importInputRef.current.value = "";
    if (!confirmed) return;
    setImporting(true);
    setError(null);
    setBackupMessage(null);
    setImportProgress({ label: "Lendo arquivo", completed: 0, total: 1 });
    try {
      const text = await file.text();
      const backup = readBackupFile(text);
      const steps = backupSteps(backup);
      const total = steps.reduce((sum, step) => sum + step.records.length, 0);
      let completed = 0;
      setImportProgress({ label: "Iniciando importação", completed: 0, total: Math.max(total, 1) });
      const counts = { companies: 0, drivers: 0, clients: 0, vehicles: 0, users: 0, trips: 0, subscriptionPayments: 0 };
      for (const step of steps) {
        for (let index = 0; index < step.records.length; index += 30) {
          const records = step.records.slice(index, index + 30);
          setImportProgress({ label: step.label, completed, total: Math.max(total, 1) });
          const result = await api.settingsImportSection(step.section, records);
          completed += result.imported;
          if (step.section in counts) counts[step.section as keyof typeof counts] += result.imported;
          setImportProgress({ label: step.label, completed, total: Math.max(total, 1) });
        }
      }
      setBackupMessage(
        `Importado: ${counts.companies} empresas, ${counts.drivers} motoristas, ${counts.clients} clientes, ${counts.vehicles} veículos, ${counts.users} usuários, ${counts.trips} viagens e ${counts.subscriptionPayments} pagamentos.`
      );
      const [nextSettings, nextCompanies, billingConfig, billingPayments] = await Promise.all([
        api.settingsGet(),
        api.companiesList(),
        api.subscriptionConfig(),
        api.subscriptionPayments(),
      ]);
      setSettings({
        ownerCompanyId: nextSettings.ownerCompanyId ?? null,
        logoDataUrl: nextSettings.logoDataUrl ?? null,
        useVerticalLogo: nextSettings.useVerticalLogo ?? false,
        useLogoColor: nextSettings.useLogoColor ?? false,
        enabledModules: nextSettings.enabledModules || [],
        pdfCompany: nextSettings.pdfCompany ?? null,
        pdfEmail: nextSettings.pdfEmail ?? null,
        pdfPhone: nextSettings.pdfPhone ?? null,
      });
      setCompanies(nextCompanies.map((item) => ({ id: item.id, name: item.name })));
      setBilling(billingConfig);
      setPayments(billingPayments);
      await refreshSubscription();
    } catch (err: any) {
      const message = err?.body?.error || err?.message;
      setError(typeof message === "string" ? message : "Não foi possível importar o arquivo.");
    } finally {
      setImporting(false);
      setImportProgress(null);
    }
  }

  async function saveBilling() {
    if (!billing) return;
    setBillingSaving(true);
    setError(null);
    setSaved(false);
    try {
      const updated = await api.subscriptionUpdate({
        enabled: billing.enabled,
        dueDate: billing.dueDate,
        warningDays: billing.warningDays,
        graceDays: billing.graceDays,
        monthlyAmount: billing.monthlyAmount,
        supportMessage: billing.supportMessage,
      });
      setBilling(updated);
      await refreshSubscription();
      setSaved(true);
    } catch {
      setError("Could not save billing settings.");
    } finally {
      setBillingSaving(false);
    }
  }

  async function recordPayment() {
    if (!newDueDate) {
      setError("Enter the new due date.");
      return;
    }
    setPaymentSaving(true);
    setError(null);
    setSaved(false);
    try {
      const result = await api.subscriptionRecordPayment({
        paidAt: new Date(`${paymentDate}T12:00:00`).toISOString(),
        amount: paymentAmount === "" ? null : Number(paymentAmount),
        newDueDate,
        notes: paymentNotes.trim() || null,
      });
      setBilling(result.settings);
      setPayments(await api.subscriptionPayments());
      setPaymentNotes("");
      await refreshSubscription();
      setSaved(true);
    } catch {
      setError("Could not record payment.");
    } finally {
      setPaymentSaving(false);
    }
  }

  if (!isDev) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="text-sm font-semibold">Settings</div>
        <div className="mt-1 text-sm text-slate-600">Only users with the Dev role can access this page.</div>
      </div>
    );
  }

  if (loading || !settings || !billing) {
    return <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">Loading...</div>;
  }

  return (
    <div className="space-y-4">
      <div>
        <div className="text-xl font-semibold">Settings</div>
        <div className="text-sm text-slate-600">Base configuration and enabled modules.</div>
      </div>

      {error ? <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div> : null}
      {saved ? <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">Settings saved.</div> : null}

      <div className="space-y-6 rounded-xl border border-slate-200 bg-white p-4">
        <div>
          <div className="text-sm font-medium text-slate-700">Base owner company</div>
          <div className="mt-1 text-xs text-slate-500">Current: {ownerCompanyName}</div>
          <select
            className="mt-2 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-200 md:text-sm"
            value={settings.ownerCompanyId ?? ""}
            onChange={(e) => {
              setSettings({ ...settings, ownerCompanyId: e.target.value || null });
              setSaved(false);
            }}
          >
            <option value="">No link</option>
            {companies.map((company) => (
              <option key={company.id} value={company.id}>
                {company.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <div className="text-sm font-medium text-slate-700">Upload logo</div>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <input
              type="file"
              accept="image/*"
              onChange={(e) => onLogoChange(e.target.files?.[0] || null)}
            />
            {settings.logoDataUrl ? (
              <button
                type="button"
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
                onClick={() => onLogoChange(null)}
              >
                Remove logo
              </button>
            ) : null}
          </div>
          {settings.logoDataUrl ? (
            <div className="mt-3 flex items-center gap-3">
              <img src={settings.logoDataUrl} alt="Company logo" className="h-12 w-12 rounded object-cover" />
              <div className="text-xs text-slate-500">Preview</div>
            </div>
          ) : null}
          <label className="mt-3 flex items-start gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-300"
              checked={!!settings.useVerticalLogo}
              onChange={(e) => {
                setSettings({ ...settings, useVerticalLogo: e.target.checked });
                setSaved(false);
              }}
            />
            <span>
              <span className="font-medium">Usar logo vertical</span>
              <span className="block text-xs text-slate-500">
                Ajusta a logo no PDF para ocupar a largura da tabela e empurra as informações para baixo.
              </span>
            </span>
          </label>
          <label className="mt-3 flex items-start gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-300"
              checked={!!settings.useLogoColor}
              onChange={(e) => {
                setSettings({ ...settings, useLogoColor: e.target.checked });
                setSaved(false);
              }}
            />
            <span>
              <span className="font-medium">Usar cor logo</span>
              <span className="block text-xs text-slate-500">
                Aplica preto e dourado na tabela do PDF para combinar com a logo.
              </span>
            </span>
          </label>
        </div>

        <div>
          <div className="text-sm font-medium text-slate-700">Enabled screens for this company</div>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {moduleOptions.map((module) => (
              <label key={module.id} className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-300"
                  checked={enabledModules.includes(module.id)}
                  onChange={() => toggleModule(module.id)}
                />
                {module.label}
              </label>
            ))}
          </div>
        </div>

        <div>
          <div className="text-sm font-medium text-slate-700">PDF footer (US format)</div>
          <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <input
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-200 md:text-sm"
              placeholder="Company"
              value={settings.pdfCompany || ""}
              onChange={(e) => {
                setSettings({ ...settings, pdfCompany: e.target.value });
                setSaved(false);
              }}
            />
            <input
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-200 md:text-sm"
              placeholder="Email"
              value={settings.pdfEmail || ""}
              onChange={(e) => {
                setSettings({ ...settings, pdfEmail: e.target.value });
                setSaved(false);
              }}
            />
            <input
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-200 md:text-sm"
              placeholder="Phone (US)"
              value={settings.pdfPhone || ""}
              onChange={(e) => {
                setSettings({ ...settings, pdfPhone: e.target.value });
                setSaved(false);
              }}
            />
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button onClick={save} disabled={saving}>
            {saving ? "Saving..." : "Save settings"}
          </Button>
        </div>
      </div>

      <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
        <div>
          <div className="text-lg font-semibold text-slate-900">Backup dos dados</div>
          <div className="mt-1 text-sm text-slate-600">
            Exporta um arquivo de texto com empresas, motoristas, clientes, veículos, usuários, viagens, configurações e cobrança.
            O arquivo inclui o hash de senha dos usuários. Importar o mesmo arquivo preenche as tabelas: cria o que falta e atualiza o que já existe com o mesmo id.
          </div>
        </div>
        {backupMessage ? (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{backupMessage}</div>
        ) : null}
        {importProgress ? (
          <div>
            <div className="mb-1 flex items-center justify-between text-xs text-slate-600">
              <span>{importProgress.label}</span>
              <span>
                {importProgress.total
                  ? `${Math.min(100, Math.round((importProgress.completed / importProgress.total) * 100))}%`
                  : "0%"}
              </span>
            </div>
            <div
              className="h-2 overflow-hidden rounded-full bg-slate-100"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={
                importProgress.total
                  ? Math.min(100, Math.round((importProgress.completed / importProgress.total) * 100))
                  : 0
              }
              aria-label="Progresso da importação"
            >
              <div
                className="h-full rounded-full bg-slate-900 transition-[width] duration-200"
                style={{
                  width: `${
                    importProgress.total
                      ? Math.min(100, Math.round((importProgress.completed / importProgress.total) * 100))
                      : 0
                  }%`,
                }}
              />
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {importProgress.completed} de {importProgress.total} registros
            </div>
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={exportData} disabled={exporting || importing}>
            {exporting ? "Exportando..." : "Exportar em texto"}
          </Button>
          <Button
            variant="ghost"
            onClick={() => importInputRef.current?.click()}
            disabled={exporting || importing}
          >
            {importing ? "Importando..." : "Importar arquivo"}
          </Button>
          <input
            ref={importInputRef}
            type="file"
            accept=".txt,text/plain,application/json"
            className="hidden"
            onChange={(e) => importData(e.target.files?.[0] || null)}
          />
        </div>
      </div>

      <div className="space-y-6 rounded-xl border border-slate-200 bg-white p-4">
        <div>
          <div className="text-lg font-semibold text-slate-900">System billing</div>
          <div className="mt-1 text-sm text-slate-600">
            Configure payment notices and access control for this installation. DEV users are never blocked.
          </div>
        </div>

        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            className="h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-300"
            checked={billing.enabled}
            onChange={(e) => setBilling({ ...billing, enabled: e.target.checked })}
          />
          Enable monthly billing control
        </label>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-sm text-slate-700">
            <span className="mb-1 block font-medium">Current due date (MM/DD/YYYY)</span>
            <input
              type="date"
              lang="en-US"
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3"
              value={billing.dueDate || ""}
              onChange={(e) => setBilling({ ...billing, dueDate: e.target.value || null })}
            />
            <span className="mt-1 block text-xs text-slate-500">{formatUsDate(billing.dueDate)}</span>
          </label>
          <label className="text-sm text-slate-700">
            <span className="mb-1 block font-medium">Warning period (days)</span>
            <input
              type="number"
              min={0}
              max={365}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3"
              value={billing.warningDays}
              onChange={(e) => setBilling({ ...billing, warningDays: Number(e.target.value) })}
            />
          </label>
          <label className="text-sm text-slate-700">
            <span className="mb-1 block font-medium">Grace period (days)</span>
            <input
              type="number"
              min={0}
              max={365}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3"
              value={billing.graceDays}
              onChange={(e) => setBilling({ ...billing, graceDays: Number(e.target.value) })}
            />
          </label>
          <label className="text-sm text-slate-700">
            <span className="mb-1 block font-medium">Monthly amount</span>
            <input
              type="number"
              min={0}
              step="0.01"
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3"
              value={billing.monthlyAmount ?? ""}
              onChange={(e) =>
                setBilling({ ...billing, monthlyAmount: e.target.value === "" ? null : Number(e.target.value) })
              }
            />
          </label>
        </div>

        <label className="block text-sm text-slate-700">
          <span className="mb-1 block font-medium">Contact/support message</span>
          <textarea
            className="min-h-20 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
            placeholder="Example: Send the payment receipt to..."
            value={billing.supportMessage || ""}
            onChange={(e) => setBilling({ ...billing, supportMessage: e.target.value || null })}
          />
        </label>

        <Button onClick={saveBilling} disabled={billingSaving}>
          {billingSaving ? "Saving..." : "Save billing settings"}
        </Button>

        <div className="border-t border-slate-200 pt-5">
          <div className="text-base font-semibold text-slate-900">Confirm payment</div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="text-sm text-slate-700">
              <span className="mb-1 block font-medium">Paid on (MM/DD/YYYY)</span>
              <input
                type="date"
                lang="en-US"
                className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3"
                value={paymentDate}
                onChange={(e) => setPaymentDate(e.target.value)}
              />
            </label>
            <label className="text-sm text-slate-700">
              <span className="mb-1 block font-medium">Amount paid</span>
              <input
                type="number"
                min={0}
                step="0.01"
                className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3"
                value={paymentAmount}
                onChange={(e) => setPaymentAmount(e.target.value)}
              />
            </label>
            <label className="text-sm text-slate-700">
              <span className="mb-1 block font-medium">New due date (MM/DD/YYYY)</span>
              <input
                type="date"
                lang="en-US"
                className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3"
                value={newDueDate}
                onChange={(e) => setNewDueDate(e.target.value)}
              />
            </label>
            <label className="text-sm text-slate-700">
              <span className="mb-1 block font-medium">Notes</span>
              <input
                className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3"
                value={paymentNotes}
                onChange={(e) => setPaymentNotes(e.target.value)}
              />
            </label>
          </div>
          <div className="mt-3">
            <Button onClick={recordPayment} disabled={paymentSaving || !paymentDate || !newDueDate}>
              {paymentSaving ? "Recording..." : "Confirm payment"}
            </Button>
          </div>
        </div>

        <div className="border-t border-slate-200 pt-5">
          <div className="text-base font-semibold text-slate-900">Payment history</div>
          {payments.length ? (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs uppercase text-slate-500">
                  <tr>
                    <th className="pb-2 pr-4">Payment date</th>
                    <th className="pb-2 pr-4">Amount</th>
                    <th className="pb-2 pr-4">Previous due date</th>
                    <th className="pb-2 pr-4">New due date</th>
                    <th className="pb-2">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {payments.map((payment) => (
                    <tr key={payment.id}>
                      <td className="py-2 pr-4">{formatUsDate(payment.paidAt)}</td>
                      <td className="py-2 pr-4">
                        {payment.amount == null ? "—" : payment.amount.toFixed(2)}
                      </td>
                      <td className="py-2 pr-4">{formatUsDate(payment.previousDueDate)}</td>
                      <td className="py-2 pr-4">{formatUsDate(payment.newDueDate)}</td>
                      <td className="py-2">{payment.notes || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="mt-2 text-sm text-slate-500">No payments recorded.</div>
          )}
        </div>
      </div>
    </div>
  );
}
