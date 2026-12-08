import type { PoolClient } from "pg";
import { pool } from "../db/pool";
import {
  clients as memClients,
  companies as memCompanies,
  drivers as memDrivers,
  settings as memSettings,
  subscriptionPayments as memSubscriptionPayments,
  subscriptionSettings as memSubscriptionSettings,
  trips as memTrips,
  users as memUsers,
  vehicles as memVehicles,
} from "../store/memory";
import { store } from "../store/store";
import { BackupError, BackupFile, ImportSection, parseBackupSection, parseBackupText, serializeBackup } from "./format";

export type ImportCounts = {
  companies: number;
  drivers: number;
  clients: number;
  vehicles: number;
  users: number;
  trips: number;
  subscriptionPayments: number;
};

function nowIso() {
  return new Date().toISOString();
}

function textOrNull(value: string | null | undefined) {
  if (value == null) return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function dateOnly(value: string | null | undefined, label: string) {
  if (!value) return null;
  const day = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new BackupError(`Data inválida em ${label}.`);
  return day;
}

function stamp(value: string | null | undefined) {
  if (!value) return nowIso();
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new BackupError("Data/hora inválida no arquivo.");
  return date.toISOString();
}

export async function exportBackupText() {
  const [companies, drivers, clients, vehicles, settings, subscription, subscriptionPayments, trips] = await Promise.all([
    store.companies.list(),
    store.drivers.list(),
    store.clients.list(),
    store.vehicles.list(),
    store.settings.get(),
    store.subscription.get(),
    store.subscription.listPayments(),
    store.trips.list({}),
  ]);

  const users = pool
    ? (
        await pool.query(
          `select id, name, email, password_hash, role, driver_id, created_at from users order by created_at asc`
        )
      ).rows.map((row) => ({
        id: row.id as string,
        name: row.name as string,
        email: row.email as string,
        passwordHash: row.password_hash as string,
        role: row.role as BackupFile["users"][number]["role"],
        driverId: (row.driver_id as string | null) ?? null,
        createdAt: new Date(row.created_at as string).toISOString(),
      }))
    : memUsers.map((user) => ({
        id: user.id,
        name: user.name,
        email: user.email,
        passwordHash: user.passwordHash,
        role: user.role,
        driverId: user.driverId ?? null,
        createdAt: user.createdAt,
      }));

  const data = {
    version: 1,
    exportedAt: nowIso(),
    companies,
    drivers,
    clients,
    vehicles,
    users,
    settings,
    subscription,
    subscriptionPayments,
    trips,
  };
  return serializeBackup(data as BackupFile);
}

export async function importBackupText(text: string): Promise<ImportCounts> {
  const data = parseBackupText(text);
  if (pool) return importDatabase(data);
  return importMemory(data);
}

function importMemory(data: BackupFile): ImportCounts {
  const companyIds = new Set([...memCompanies.map((row) => row.id), ...data.companies.map((row) => row.id)]);
  const driverIds = new Set([...memDrivers.map((row) => row.id), ...data.drivers.map((row) => row.id)]);
  const clientIds = new Set([...memClients.map((row) => row.id), ...data.clients.map((row) => row.id)]);
  const vehicleIds = new Set([...memVehicles.map((row) => row.id), ...data.vehicles.map((row) => row.id)]);
  const userIds = new Set([...memUsers.map((row) => row.id), ...data.users.map((row) => row.id)]);

  for (const client of data.clients) {
    const companyId = textOrNull(client.companyId);
    if (companyId && !companyIds.has(companyId)) throw new BackupError(`Cliente ${client.name} aponta para uma empresa inexistente.`);
  }
  for (const user of data.users) {
    const driverId = textOrNull(user.driverId);
    if (driverId && !driverIds.has(driverId)) throw new BackupError(`Usuário ${user.email} aponta para um motorista inexistente.`);
  }
  const ownerId = textOrNull(data.settings.ownerCompanyId);
  if (ownerId && !companyIds.has(ownerId)) throw new BackupError("A empresa dona das configurações não existe.");
  for (const payment of data.subscriptionPayments) {
    if (!userIds.has(payment.recordedByUserId)) throw new BackupError("Um pagamento aponta para um usuário inexistente.");
  }
  for (const trip of data.trips) {
    if (!driverIds.has(trip.driverId)) throw new BackupError(`A viagem ${trip.id} aponta para um motorista inexistente.`);
    if (!companyIds.has(trip.companyId)) throw new BackupError(`A viagem ${trip.id} aponta para uma empresa inexistente.`);
    if (!userIds.has(trip.createdByUserId)) throw new BackupError(`A viagem ${trip.id} aponta para um usuário inexistente.`);
    const clientId = textOrNull(trip.clientId);
    if (clientId && !clientIds.has(clientId)) throw new BackupError(`A viagem ${trip.id} aponta para um cliente inexistente.`);
    const vehicleId = textOrNull(trip.vehicleId);
    if (vehicleId && !vehicleIds.has(vehicleId)) throw new BackupError(`A viagem ${trip.id} aponta para um veículo inexistente.`);
  }

  const emails = new Map(memUsers.map((user) => [user.email.toLowerCase(), user.id]));
  for (const user of data.users) {
    const owner = emails.get(user.email.toLowerCase());
    if (owner && owner !== user.id) throw new BackupError(`O e-mail ${user.email} já pertence a outro usuário.`);
    emails.set(user.email.toLowerCase(), user.id);
  }

  upsert(memCompanies, data.companies.map((row) => ({ ...row, phone: textOrNull(row.phone) ?? undefined, createdAt: stamp(row.createdAt) })));
  upsert(memDrivers, data.drivers.map((row) => ({
    ...row,
    phone: textOrNull(row.phone) ?? undefined,
    license: textOrNull(row.license) ?? undefined,
    createdAt: stamp(row.createdAt),
  })));
  upsert(memClients, data.clients.map((row) => ({
    ...row,
    phone: textOrNull(row.phone) ?? undefined,
    address: textOrNull(row.address) ?? undefined,
    companyId: textOrNull(row.companyId) ?? undefined,
    createdAt: stamp(row.createdAt),
  })));
  upsert(memVehicles, data.vehicles.map((row) => ({
    ...row,
    brand: textOrNull(row.brand) ?? undefined,
    model: textOrNull(row.model) ?? undefined,
    color: textOrNull(row.color) ?? undefined,
    plate: textOrNull(row.plate) ?? undefined,
    createdAt: stamp(row.createdAt),
  })));
  upsert(memUsers, data.users.map((row) => ({
    id: row.id,
    name: row.name,
    email: row.email.toLowerCase(),
    passwordHash: row.passwordHash,
    role: row.role,
    driverId: textOrNull(row.driverId) ?? undefined,
    createdAt: stamp(row.createdAt),
  })));
  Object.assign(memSettings, {
    ownerCompanyId: textOrNull(data.settings.ownerCompanyId),
    logoDataUrl: data.settings.logoDataUrl ?? null,
    useVerticalLogo: data.settings.useVerticalLogo,
    useLogoColor: data.settings.useLogoColor,
    enabledModules: data.settings.enabledModules,
    pdfCompany: textOrNull(data.settings.pdfCompany),
    pdfEmail: textOrNull(data.settings.pdfEmail),
    pdfPhone: textOrNull(data.settings.pdfPhone),
    updatedAt: nowIso(),
  });
  Object.assign(memSubscriptionSettings, {
    enabled: data.subscription.enabled,
    dueDate: dateOnly(data.subscription.dueDate, "assinatura"),
    warningDays: data.subscription.warningDays,
    graceDays: data.subscription.graceDays,
    monthlyAmount: data.subscription.monthlyAmount ?? null,
    supportMessage: textOrNull(data.subscription.supportMessage),
    updatedAt: nowIso(),
  });
  upsert(memSubscriptionPayments, data.subscriptionPayments.map((row) => ({
    ...row,
    paidAt: stamp(row.paidAt),
    amount: row.amount ?? null,
    previousDueDate: dateOnly(row.previousDueDate, "pagamento"),
    newDueDate: dateOnly(row.newDueDate, "pagamento") || "",
    notes: textOrNull(row.notes),
    createdAt: stamp(row.createdAt),
  })));
  upsert(memTrips, data.trips.map((row) => ({
    ...row,
    clientId: textOrNull(row.clientId),
    vehicleId: textOrNull(row.vehicleId),
    hourlyStartTime: textOrNull(row.hourlyStartTime) ?? undefined,
    hourlyEndTime: textOrNull(row.hourlyEndTime) ?? undefined,
    vehicleType: row.vehicleType ?? null,
    cnf: textOrNull(row.cnf) ?? undefined,
    flightNumber: textOrNull(row.flightNumber) ?? undefined,
    flightDetails: textOrNull(row.flightDetails) ?? undefined,
    meetGreet: textOrNull(row.meetGreet),
    clientPhone: textOrNull(row.clientPhone) ?? undefined,
    stop: textOrNull(row.stop) ?? undefined,
    driverValue: row.driverValue ?? null,
    startedAt: row.startedAt ? stamp(row.startedAt) : undefined,
    finishedAt: row.finishedAt ? stamp(row.finishedAt) : undefined,
    notes: textOrNull(row.notes) ?? undefined,
    createdAt: stamp(row.createdAt),
  })));

  return countsOf(data);
}

function upsert<T extends { id: string }>(rows: T[], incoming: T[]) {
  for (const item of incoming) {
    const index = rows.findIndex((row) => row.id === item.id);
    if (index >= 0) rows[index] = item;
    else rows.push(item);
  }
}

async function importDatabase(data: BackupFile): Promise<ImportCounts> {
  const client = await pool!.connect();
  try {
    await client.query("begin");
    for (const row of data.companies) await upsertCompany(client, row);
    for (const row of data.drivers) await upsertDriver(client, row);
    for (const row of data.vehicles) await upsertVehicle(client, row);
    for (const row of data.clients) await upsertClient(client, row);
    for (const row of data.users) await upsertUser(client, row);
    await upsertSettings(client, data.settings);
    await upsertSubscription(client, data.subscription);
    for (const row of data.subscriptionPayments) await upsertPayment(client, row);
    for (const row of data.trips) await upsertTrip(client, row);
    await client.query("commit");
    return countsOf(data);
  } catch (err) {
    await client.query("rollback");
    if (err instanceof BackupError) throw err;
    const pg = err as { code?: string; detail?: string };
    if (pg.code === "23503") throw new BackupError(pg.detail || "O arquivo aponta para um registro que não existe.");
    if (pg.code === "23505") throw new BackupError(pg.detail || "O arquivo conflita com um valor único já cadastrado, como um e-mail.");
    throw err;
  } finally {
    client.release();
  }
}

export async function importBackupSection(section: string, records: unknown[]): Promise<number> {
  const rows = parseBackupSection(section, records);
  if (pool) return writeSection(section as ImportSection, rows as never[]);
  writeSectionMemory(section as ImportSection, rows as never[]);
  return rows.length;
}

async function writeSection(section: ImportSection, rows: never[]): Promise<number> {
  const client = await pool!.connect();
  try {
    await client.query("begin");
    if (section === "companies") for (const row of rows as BackupFile["companies"]) await upsertCompany(client, row);
    if (section === "drivers") for (const row of rows as BackupFile["drivers"]) await upsertDriver(client, row);
    if (section === "vehicles") for (const row of rows as BackupFile["vehicles"]) await upsertVehicle(client, row);
    if (section === "clients") for (const row of rows as BackupFile["clients"]) await upsertClient(client, row);
    if (section === "users") for (const row of rows as BackupFile["users"]) await upsertUser(client, row);
    if (section === "settings") for (const row of rows as BackupFile["settings"][]) await upsertSettings(client, row);
    if (section === "subscription") for (const row of rows as BackupFile["subscription"][]) await upsertSubscription(client, row);
    if (section === "subscriptionPayments") for (const row of rows as BackupFile["subscriptionPayments"]) await upsertPayment(client, row);
    if (section === "trips") for (const row of rows as BackupFile["trips"]) await upsertTrip(client, row);
    await client.query("commit");
    return rows.length;
  } catch (err) {
    await client.query("rollback");
    if (err instanceof BackupError) throw err;
    const pg = err as { code?: string; detail?: string };
    if (pg.code === "23503") throw new BackupError(pg.detail || "O arquivo aponta para um registro que não existe.");
    if (pg.code === "23505") throw new BackupError(pg.detail || "O arquivo conflita com um valor único já cadastrado, como um e-mail.");
    throw err;
  } finally {
    client.release();
  }
}

function writeSectionMemory(section: ImportSection, rows: never[]) {
  if (section === "companies") {
    upsert(memCompanies, (rows as BackupFile["companies"]).map((row) => ({ ...row, phone: textOrNull(row.phone) ?? undefined, createdAt: stamp(row.createdAt) })));
  }
  if (section === "drivers") {
    upsert(memDrivers, (rows as BackupFile["drivers"]).map((row) => ({
      ...row,
      phone: textOrNull(row.phone) ?? undefined,
      license: textOrNull(row.license) ?? undefined,
      createdAt: stamp(row.createdAt),
    })));
  }
  if (section === "clients") {
    upsert(memClients, (rows as BackupFile["clients"]).map((row) => ({
      ...row,
      phone: textOrNull(row.phone) ?? undefined,
      address: textOrNull(row.address) ?? undefined,
      companyId: textOrNull(row.companyId) ?? undefined,
      createdAt: stamp(row.createdAt),
    })));
  }
  if (section === "vehicles") {
    upsert(memVehicles, (rows as BackupFile["vehicles"]).map((row) => ({
      ...row,
      brand: textOrNull(row.brand) ?? undefined,
      model: textOrNull(row.model) ?? undefined,
      color: textOrNull(row.color) ?? undefined,
      plate: textOrNull(row.plate) ?? undefined,
      createdAt: stamp(row.createdAt),
    })));
  }
  if (section === "users") {
    upsert(memUsers, (rows as BackupFile["users"]).map((row) => ({
      id: row.id,
      name: row.name,
      email: row.email.toLowerCase(),
      passwordHash: row.passwordHash,
      role: row.role,
      driverId: textOrNull(row.driverId) ?? undefined,
      createdAt: stamp(row.createdAt),
    })));
  }
  if (section === "settings") {
    const row = (rows as BackupFile["settings"][])[0];
    if (!row) return;
    Object.assign(memSettings, {
      ownerCompanyId: textOrNull(row.ownerCompanyId),
      logoDataUrl: row.logoDataUrl ?? null,
      useVerticalLogo: row.useVerticalLogo,
      useLogoColor: row.useLogoColor,
      enabledModules: row.enabledModules,
      pdfCompany: textOrNull(row.pdfCompany),
      pdfEmail: textOrNull(row.pdfEmail),
      pdfPhone: textOrNull(row.pdfPhone),
      updatedAt: nowIso(),
    });
  }
  if (section === "subscription") {
    const row = (rows as BackupFile["subscription"][])[0];
    if (!row) return;
    Object.assign(memSubscriptionSettings, {
      enabled: row.enabled,
      dueDate: dateOnly(row.dueDate, "assinatura"),
      warningDays: row.warningDays,
      graceDays: row.graceDays,
      monthlyAmount: row.monthlyAmount ?? null,
      supportMessage: textOrNull(row.supportMessage),
      updatedAt: nowIso(),
    });
  }
  if (section === "subscriptionPayments") {
    upsert(memSubscriptionPayments, (rows as BackupFile["subscriptionPayments"]).map((row) => ({
      ...row,
      paidAt: stamp(row.paidAt),
      amount: row.amount ?? null,
      previousDueDate: dateOnly(row.previousDueDate, "pagamento"),
      newDueDate: dateOnly(row.newDueDate, "pagamento") || "",
      notes: textOrNull(row.notes),
      createdAt: stamp(row.createdAt),
    })));
  }
  if (section === "trips") {
    upsert(memTrips, (rows as BackupFile["trips"]).map((row) => ({
      ...row,
      clientId: textOrNull(row.clientId),
      vehicleId: textOrNull(row.vehicleId),
      hourlyStartTime: textOrNull(row.hourlyStartTime) ?? undefined,
      hourlyEndTime: textOrNull(row.hourlyEndTime) ?? undefined,
      vehicleType: row.vehicleType ?? null,
      cnf: textOrNull(row.cnf) ?? undefined,
      flightNumber: textOrNull(row.flightNumber) ?? undefined,
      flightDetails: textOrNull(row.flightDetails) ?? undefined,
      meetGreet: textOrNull(row.meetGreet),
      clientPhone: textOrNull(row.clientPhone) ?? undefined,
      stop: textOrNull(row.stop) ?? undefined,
      driverValue: row.driverValue ?? null,
      startedAt: row.startedAt ? stamp(row.startedAt) : undefined,
      finishedAt: row.finishedAt ? stamp(row.finishedAt) : undefined,
      notes: textOrNull(row.notes) ?? undefined,
      createdAt: stamp(row.createdAt),
    })));
  }
}

function countsOf(data: BackupFile): ImportCounts {
  return {
    companies: data.companies.length,
    drivers: data.drivers.length,
    clients: data.clients.length,
    vehicles: data.vehicles.length,
    users: data.users.length,
    trips: data.trips.length,
    subscriptionPayments: data.subscriptionPayments.length,
  };
}

async function upsertCompany(client: PoolClient, row: BackupFile["companies"][number]) {
  await client.query(
    `insert into companies (id, name, phone, active, created_at)
     values ($1,$2,$3,$4,$5)
     on conflict (id) do update set name=excluded.name, phone=excluded.phone, active=excluded.active, created_at=excluded.created_at`,
    [row.id, row.name, textOrNull(row.phone), row.active, stamp(row.createdAt)]
  );
}

async function upsertDriver(client: PoolClient, row: BackupFile["drivers"][number]) {
  await client.query(
    `insert into drivers (id, name, phone, license, active, created_at)
     values ($1,$2,$3,$4,$5,$6)
     on conflict (id) do update set name=excluded.name, phone=excluded.phone, license=excluded.license, active=excluded.active, created_at=excluded.created_at`,
    [row.id, row.name, textOrNull(row.phone), textOrNull(row.license), row.active, stamp(row.createdAt)]
  );
}

async function upsertVehicle(client: PoolClient, row: BackupFile["vehicles"][number]) {
  await client.query(
    `insert into vehicles (id, name, brand, model, color, plate, active, created_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8)
     on conflict (id) do update set name=excluded.name, brand=excluded.brand, model=excluded.model, color=excluded.color, plate=excluded.plate, active=excluded.active, created_at=excluded.created_at`,
    [row.id, row.name, textOrNull(row.brand), textOrNull(row.model), textOrNull(row.color), textOrNull(row.plate), row.active, stamp(row.createdAt)]
  );
}

async function upsertClient(client: PoolClient, row: BackupFile["clients"][number]) {
  await client.query(
    `insert into clients (id, name, phone, address, company_id, active, created_at)
     values ($1,$2,$3,$4,$5,$6,$7)
     on conflict (id) do update set name=excluded.name, phone=excluded.phone, address=excluded.address, company_id=excluded.company_id, active=excluded.active, created_at=excluded.created_at`,
    [row.id, row.name, textOrNull(row.phone), textOrNull(row.address), textOrNull(row.companyId), row.active, stamp(row.createdAt)]
  );
}

async function upsertUser(client: PoolClient, row: BackupFile["users"][number]) {
  await client.query(
    `insert into users (id, name, email, password_hash, role, driver_id, created_at)
     values ($1,$2,$3,$4,$5,$6,$7)
     on conflict (id) do update set name=excluded.name, email=excluded.email, password_hash=excluded.password_hash, role=excluded.role, driver_id=excluded.driver_id, created_at=excluded.created_at`,
    [row.id, row.name, row.email.toLowerCase(), row.passwordHash, row.role, textOrNull(row.driverId), stamp(row.createdAt)]
  );
}

async function upsertSettings(client: PoolClient, row: BackupFile["settings"]) {
  const createdAt = stamp(row.createdAt);
  await client.query(
    `insert into app_settings (
       id, owner_company_id, logo_data_url, use_vertical_logo, use_logo_color, enabled_modules,
       pdf_company, pdf_email, pdf_phone, created_at, updated_at
     ) values ('main',$1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     on conflict (id) do update set
       owner_company_id=excluded.owner_company_id,
       logo_data_url=excluded.logo_data_url,
       use_vertical_logo=excluded.use_vertical_logo,
       use_logo_color=excluded.use_logo_color,
       enabled_modules=excluded.enabled_modules,
       pdf_company=excluded.pdf_company,
       pdf_email=excluded.pdf_email,
       pdf_phone=excluded.pdf_phone,
       updated_at=excluded.updated_at`,
    [
      textOrNull(row.ownerCompanyId),
      row.logoDataUrl ?? null,
      row.useVerticalLogo,
      row.useLogoColor,
      row.enabledModules,
      textOrNull(row.pdfCompany),
      textOrNull(row.pdfEmail),
      textOrNull(row.pdfPhone),
      createdAt,
      nowIso(),
    ]
  );
}

async function upsertSubscription(client: PoolClient, row: BackupFile["subscription"]) {
  await client.query(
    `insert into subscription_settings (
       id, enabled, due_date, warning_days, grace_days, monthly_amount, support_message, created_at, updated_at
     ) values ('main',$1,$2,$3,$4,$5,$6,$7,$8)
     on conflict (id) do update set
       enabled=excluded.enabled,
       due_date=excluded.due_date,
       warning_days=excluded.warning_days,
       grace_days=excluded.grace_days,
       monthly_amount=excluded.monthly_amount,
       support_message=excluded.support_message,
       updated_at=excluded.updated_at`,
    [
      row.enabled,
      dateOnly(row.dueDate, "assinatura"),
      row.warningDays,
      row.graceDays,
      row.monthlyAmount ?? null,
      textOrNull(row.supportMessage),
      stamp(row.createdAt),
      nowIso(),
    ]
  );
}

async function upsertPayment(client: PoolClient, row: BackupFile["subscriptionPayments"][number]) {
  const newDueDate = dateOnly(row.newDueDate, "pagamento");
  if (!newDueDate) throw new BackupError("Pagamento sem nova data de vencimento.");
  await client.query(
    `insert into subscription_payments (
       id, paid_at, amount, previous_due_date, new_due_date, notes, recorded_by_user_id, created_at
     ) values ($1,$2,$3,$4,$5,$6,$7,$8)
     on conflict (id) do update set
       paid_at=excluded.paid_at,
       amount=excluded.amount,
       previous_due_date=excluded.previous_due_date,
       new_due_date=excluded.new_due_date,
       notes=excluded.notes,
       recorded_by_user_id=excluded.recorded_by_user_id`,
    [
      row.id,
      stamp(row.paidAt),
      row.amount ?? null,
      dateOnly(row.previousDueDate, "pagamento"),
      newDueDate,
      textOrNull(row.notes),
      row.recordedByUserId,
      stamp(row.createdAt),
    ]
  );
}

async function upsertTrip(client: PoolClient, row: BackupFile["trips"][number]) {
  await client.query(
    `insert into trips (
       id, created_by_user_id, driver_id, client_id, company_id, vehicle_id, trip_type,
       hourly_start_time, hourly_end_time, vehicle_type, cnf, flight_number, flight_details,
       meet_greet, client_phone, start_at, end_at, origin, destination, stop, miles,
       duration_minutes, price, driver_value, received, status, started_at, finished_at, notes, created_at
     ) values (
       $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30
     )
     on conflict (id) do update set
       created_by_user_id=excluded.created_by_user_id,
       driver_id=excluded.driver_id,
       client_id=excluded.client_id,
       company_id=excluded.company_id,
       vehicle_id=excluded.vehicle_id,
       trip_type=excluded.trip_type,
       hourly_start_time=excluded.hourly_start_time,
       hourly_end_time=excluded.hourly_end_time,
       vehicle_type=excluded.vehicle_type,
       cnf=excluded.cnf,
       flight_number=excluded.flight_number,
       flight_details=excluded.flight_details,
       meet_greet=excluded.meet_greet,
       client_phone=excluded.client_phone,
       start_at=excluded.start_at,
       end_at=excluded.end_at,
       origin=excluded.origin,
       destination=excluded.destination,
       stop=excluded.stop,
       miles=excluded.miles,
       duration_minutes=excluded.duration_minutes,
       price=excluded.price,
       driver_value=excluded.driver_value,
       received=excluded.received,
       status=excluded.status,
       started_at=excluded.started_at,
       finished_at=excluded.finished_at,
       notes=excluded.notes`,
    [
      row.id,
      row.createdByUserId,
      row.driverId,
      textOrNull(row.clientId),
      row.companyId,
      textOrNull(row.vehicleId),
      row.tripType,
      textOrNull(row.hourlyStartTime),
      textOrNull(row.hourlyEndTime),
      row.vehicleType ?? null,
      textOrNull(row.cnf),
      textOrNull(row.flightNumber),
      textOrNull(row.flightDetails),
      textOrNull(row.meetGreet) ?? "",
      textOrNull(row.clientPhone),
      stamp(row.startAt),
      stamp(row.endAt),
      row.origin,
      row.destination,
      textOrNull(row.stop),
      row.miles,
      row.durationMinutes,
      row.price,
      row.driverValue ?? null,
      row.received,
      row.status,
      row.startedAt ? stamp(row.startedAt) : null,
      row.finishedAt ? stamp(row.finishedAt) : null,
      textOrNull(row.notes),
      stamp(row.createdAt),
    ]
  );
}
