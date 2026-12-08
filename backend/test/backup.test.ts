import { parseBackupSection, parseBackupText, serializeBackup, BackupFile } from "../src/backup/format";

function sample(): BackupFile {
  return {
    version: 1,
    exportedAt: "2026-12-08T12:00:00.000Z",
    companies: [{ id: "co_1", name: "Parceira", phone: "11999999999", active: true, createdAt: "2026-01-01T00:00:00.000Z" }],
    drivers: [{ id: "d_1", name: "João", phone: null, license: null, active: true, createdAt: "2026-01-01T00:00:00.000Z" }],
    clients: [],
    vehicles: [],
    users: [{
      id: "u_1",
      name: "Admin",
      email: "admin@limo.local",
      passwordHash: "hash",
      role: "dev",
      driverId: null,
      createdAt: "2026-01-01T00:00:00.000Z",
    }],
    settings: {
      id: "main",
      ownerCompanyId: "co_1",
      logoDataUrl: null,
      useVerticalLogo: false,
      useLogoColor: false,
      enabledModules: ["home", "trips"],
      pdfCompany: null,
      pdfEmail: null,
      pdfPhone: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
    subscription: {
      id: "main",
      enabled: false,
      dueDate: null,
      warningDays: 5,
      graceDays: 3,
      monthlyAmount: null,
      supportMessage: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
    subscriptionPayments: [],
    trips: [],
  };
}

describe("backup text", () => {
  test("round-trips the same text file", () => {
    const text = serializeBackup(sample());
    expect(text.startsWith("LIMOCONTROL_BACKUP_V1\n")).toBe(true);
    const parsed = parseBackupText(text);
    expect(parsed.companies[0].name).toBe("Parceira");
    expect(parsed.users[0].email).toBe("admin@limo.local");
    expect(parsed.settings.enabledModules).toEqual(["home", "trips"]);
  });

  test("rejects an empty file", () => {
    expect(() => parseBackupText("   ")).toThrow(/vazio/);
  });

  test("parses one import section", () => {
    const rows = parseBackupSection("companies", [{ id: "co_1", name: "Parceira", active: true }]);
    expect(rows).toHaveLength(1);
  });

  test("rejects duplicate ids", () => {
    const data = sample();
    data.companies.push({ ...data.companies[0] });
    expect(() => parseBackupText(serializeBackup(data))).toThrow(/duplicado/);
  });
});
