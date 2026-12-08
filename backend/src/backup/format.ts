import { z } from "zod";

export const BACKUP_HEADER = "LIMOCONTROL_BACKUP_V1";

const idSchema = z.string().trim().min(1).max(120);
const optionalText = z.string().nullish();

const companySchema = z.object({
  id: idSchema,
  name: z.string().trim().min(1).max(300),
  phone: optionalText,
  active: z.boolean().optional().default(true),
  createdAt: z.string().optional(),
});

const driverSchema = z.object({
  id: idSchema,
  name: z.string().trim().min(1).max(300),
  phone: optionalText,
  license: optionalText,
  active: z.boolean().optional().default(true),
  createdAt: z.string().optional(),
});

const clientSchema = z.object({
  id: idSchema,
  name: z.string().trim().min(1).max(300),
  phone: optionalText,
  address: optionalText,
  companyId: optionalText,
  active: z.boolean().optional().default(true),
  createdAt: z.string().optional(),
});

const vehicleSchema = z.object({
  id: idSchema,
  name: z.string().trim().min(1).max(300),
  brand: optionalText,
  model: optionalText,
  color: optionalText,
  plate: optionalText,
  active: z.boolean().optional().default(true),
  createdAt: z.string().optional(),
});

const userSchema = z.object({
  id: idSchema,
  name: z.string().trim().min(1).max(300),
  email: z.string().trim().min(3).max(320),
  passwordHash: z.string().min(1).max(500),
  role: z.enum(["admin", "user", "driver", "dev"]),
  driverId: optionalText,
  createdAt: z.string().optional(),
});

const settingsSchema = z.object({
  id: z.string().optional(),
  ownerCompanyId: optionalText,
  logoDataUrl: z.string().nullish(),
  useVerticalLogo: z.boolean().optional().default(false),
  useLogoColor: z.boolean().optional().default(false),
  enabledModules: z.array(z.string()).optional().default([]),
  pdfCompany: optionalText,
  pdfEmail: optionalText,
  pdfPhone: optionalText,
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
});

const subscriptionSchema = z.object({
  id: z.string().optional(),
  enabled: z.boolean().optional().default(false),
  dueDate: optionalText,
  warningDays: z.coerce.number().int().min(0).max(3650).optional().default(5),
  graceDays: z.coerce.number().int().min(0).max(3650).optional().default(3),
  monthlyAmount: z.coerce.number().nullish(),
  supportMessage: optionalText,
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
});

const paymentSchema = z.object({
  id: idSchema,
  paidAt: z.string().min(1),
  amount: z.coerce.number().nullish(),
  previousDueDate: optionalText,
  newDueDate: z.string().min(1),
  notes: optionalText,
  recordedByUserId: idSchema,
  createdAt: z.string().optional(),
});

const tripSchema = z.object({
  id: idSchema,
  createdByUserId: idSchema,
  driverId: idSchema,
  clientId: optionalText,
  companyId: idSchema,
  vehicleId: optionalText,
  tripType: z.enum(["transfer", "hourly"]).optional().default("transfer"),
  hourlyStartTime: optionalText,
  hourlyEndTime: optionalText,
  vehicleType: z.enum(["SUV", "Sedan", "Economy", "First Class"]).nullish(),
  cnf: optionalText,
  flightNumber: optionalText,
  flightDetails: optionalText,
  meetGreet: optionalText,
  clientPhone: optionalText,
  startAt: z.string().min(1),
  endAt: z.string().min(1),
  origin: z.string().trim().min(1),
  destination: z.string().trim().min(1),
  stop: optionalText,
  miles: z.coerce.number(),
  durationMinutes: z.coerce.number().int(),
  price: z.coerce.number(),
  driverValue: z.coerce.number().nullish(),
  received: z.boolean().optional().default(false),
  status: z.enum(["pending", "in_progress", "on_stop", "completed"]).optional().default("pending"),
  startedAt: optionalText,
  finishedAt: optionalText,
  notes: optionalText,
  createdAt: z.string().optional(),
});

export const backupSchema = z.object({
  version: z.literal(1),
  exportedAt: z.string().optional(),
  companies: z.array(companySchema).optional().default([]),
  drivers: z.array(driverSchema).optional().default([]),
  clients: z.array(clientSchema).optional().default([]),
  vehicles: z.array(vehicleSchema).optional().default([]),
  users: z.array(userSchema).optional().default([]),
  settings: settingsSchema,
  subscription: subscriptionSchema,
  subscriptionPayments: z.array(paymentSchema).optional().default([]),
  trips: z.array(tripSchema).optional().default([]),
});

export type BackupFile = z.infer<typeof backupSchema>;

export class BackupError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

const sectionSchemas = {
  companies: z.array(companySchema),
  drivers: z.array(driverSchema),
  vehicles: z.array(vehicleSchema),
  clients: z.array(clientSchema),
  users: z.array(userSchema),
  settings: z.array(settingsSchema).max(1),
  subscription: z.array(subscriptionSchema).max(1),
  subscriptionPayments: z.array(paymentSchema),
  trips: z.array(tripSchema),
} as const;

export type ImportSection = keyof typeof sectionSchemas;

export function parseBackupSection(section: string, records: unknown[]) {
  if (!(section in sectionSchemas)) throw new BackupError("Seção de importação inválida.");
  const schema = sectionSchemas[section as ImportSection];
  const parsed = schema.safeParse(records);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path?.length ? issue.path.join(".") : section;
    throw new BackupError(`Arquivo inválido em ${section}.${path}: ${issue?.message || "dados incorretos"}.`);
  }
  const seen = new Set<string>();
  const emails = new Set<string>();
  for (const row of parsed.data as Array<{ id?: string; email?: string }>) {
    if (row.id) {
      if (seen.has(row.id)) throw new BackupError(`Id duplicado em ${section}: ${row.id}`);
      seen.add(row.id);
    }
    if (row.email) {
      const email = row.email.toLowerCase();
      if (emails.has(email)) throw new BackupError(`E-mail duplicado no arquivo: ${row.email}`);
      emails.add(email);
    }
  }
  return parsed.data;
}

export function serializeBackup(data: BackupFile): string {
  return `${BACKUP_HEADER}\n${JSON.stringify(data, null, 2)}\n`;
}

export function parseBackupText(text: string): BackupFile {
  const trimmed = text.replace(/^\uFEFF/, "").trim();
  if (!trimmed) throw new BackupError("O arquivo está vazio.");
  const jsonText = trimmed.startsWith(BACKUP_HEADER) ? trimmed.slice(BACKUP_HEADER.length).trim() : trimmed;
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch {
    throw new BackupError("O arquivo não é um backup de texto válido.");
  }
  const parsed = backupSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path?.length ? issue.path.join(".") : "arquivo";
    throw new BackupError(`Arquivo inválido em ${path}: ${issue?.message || "dados incorretos"}.`);
  }
  assertUniqueIds(parsed.data);
  return parsed.data;
}

function assertUniqueIds(data: BackupFile) {
  const groups: Array<[string, Array<{ id: string }>]> = [
    ["companies", data.companies],
    ["drivers", data.drivers],
    ["clients", data.clients],
    ["vehicles", data.vehicles],
    ["users", data.users],
    ["subscriptionPayments", data.subscriptionPayments],
    ["trips", data.trips],
  ];
  for (const [name, rows] of groups) {
    const seen = new Set<string>();
    for (const row of rows) {
      if (seen.has(row.id)) throw new BackupError(`Id duplicado em ${name}: ${row.id}`);
      seen.add(row.id);
    }
  }
  const emails = new Set<string>();
  for (const user of data.users) {
    const email = user.email.toLowerCase();
    if (emails.has(email)) throw new BackupError(`E-mail duplicado no arquivo: ${user.email}`);
    emails.add(email);
  }
}
