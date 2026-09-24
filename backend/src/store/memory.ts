import bcrypt from "bcryptjs";
import {
  AppSettings,
  Client,
  Company,
  Driver,
  SubscriptionPayment,
  SubscriptionSettings,
  Trip,
  User,
  Vehicle,
} from "./types";

const now = () => new Date().toISOString();

function seedPassword(password: string) {
  return bcrypt.hashSync(password, 8);
}

export const users: User[] = [
  {
    id: "u_admin",
    name: "Admin",
    email: "admin@limo.local",
    passwordHash: seedPassword("admin"),
    role: "admin",
    createdAt: now(),
  },
];

export const drivers: Driver[] = [
  { id: "d_1", name: "João Silva", phone: "11999999999", license: "ABC1234", active: true, createdAt: now() },
];

export const clients: Client[] = [
  { id: "c_1", name: "Cliente Demo", phone: "11999990000", address: "Av. Paulista, 1000 - São Paulo/SP", active: true, createdAt: now() },
];

export const companies: Company[] = [
  { id: "co_1", name: "Empresa Parceira Demo", phone: "11988887777", active: true, createdAt: now() },
];

export const vehicles: Vehicle[] = [];

export const trips: Trip[] = [
  {
    id: "t_1",
    createdByUserId: "u_admin",
    driverId: "d_1",
    clientId: "c_1",
    companyId: "co_1",
    tripType: "transfer",
    vehicleType: "Sedan",
    cnf: "CNF-DEMO",
    flightNumber: "AA123",
    meetGreet: "",
    startAt: now(),
    endAt: now(),
    origin: "São Paulo",
    destination: "Campinas",
    miles: 60,
    durationMinutes: 80,
    price: 250,
    received: false,
    status: "pending",
    notes: "Viagem inicial demo",
    createdAt: now(),
  },
];

const defaultModules = ["dashboard", "trips", "drivers", "clients", "companies", "users", "driver-trips", "driver-payouts-dashboard", "driver-closing-report", "home"];

export const settings: AppSettings = {
  id: "main",
  ownerCompanyId: null,
  logoDataUrl: null,
  useVerticalLogo: false,
  useLogoColor: false,
  enabledModules: defaultModules,
  pdfCompany: null,
  pdfEmail: null,
  pdfPhone: null,
  createdAt: now(),
  updatedAt: now(),
};

export const subscriptionSettings: SubscriptionSettings = {
  id: "main",
  enabled: false,
  dueDate: null,
  warningDays: 5,
  graceDays: 3,
  monthlyAmount: null,
  supportMessage: null,
  createdAt: now(),
  updatedAt: now(),
};

export const subscriptionPayments: SubscriptionPayment[] = [];

export function generateId(prefix: string) {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36)}`;
}
