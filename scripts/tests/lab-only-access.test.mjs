import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const { HOME, EMPLOYEE_NOS, isLabOnly, isLabOnlyEmployeeNo, routeAllowed, moduleAllowed } = createRequire(import.meta.url)("../../modules/lab-only-access.js");

test("only an explicit true flag from the database marks a lab-only account", () => {
  assert.equal(isLabOnly({ labOnly: true }), true);
  for (const value of [undefined, null, false, "true", 1, {}]) assert.equal(isLabOnly({ labOnly: value }), false);
  assert.equal(isLabOnly(null), false);
  assert.equal(isLabOnly(undefined), false);
});

test("a lab-only account lands on MNP LAB", () => {
  assert.equal(HOME, "lab");
  assert.equal(routeAllowed(HOME), true);
});

test("a lab-only account may open only MNP LAB, its own profile and the work training", () => {
  assert.equal(routeAllowed("profile"), true);
  assert.equal(routeAllowed("training"), true, "อบรมการทำงาน is for every employee and calls no database");
  for (const path of ["dashboard", "requests", "request", "new", "repair/new", "approvals", "notifications", "admin",
    "ncr", "ncr-dashboard", "mt-dashboard", "factory", "factory-bom", "it", "mg", "", "lab/extra", "LAB", "unknown"]) {
    assert.equal(routeAllowed(path), false, `${path} must be redirected`);
  }
});

test("the sidebar keeps only the MNP LAB and work training modules", () => {
  assert.equal(moduleAllowed("MNP_LAB"), true);
  assert.equal(moduleAllowed("TRAINING"), true);
  for (const code of ["MT_REPAIR", "NCR_CAR", "IT_REPAIR", "MANAGEMENT", "FACTORY", undefined, null, ""]) {
    assert.equal(moduleAllowed(code), false, `${code} must be hidden`);
  }
});

test("the NCR page hides lab-only accounts by the same employee numbers the database uses", () => {
  // รายชื่อใน modules/lab-only-access.js ต้องตรงกับนิยามล่าสุดของ private.lab_only_employee_nos() ใน supabase/migrations
  const dir = new URL("../../supabase/migrations/", import.meta.url);
  const definitions = fs.readdirSync(dir).filter((name) => name.endsWith(".sql")).sort()
    .flatMap((name) => [...fs.readFileSync(new URL(name, dir), "utf8").matchAll(/create or replace function private\.lab_only_employee_nos\(\)[\s\S]*?array\[([^\]]*)\]/g)]
      .map((match) => [...match[1].matchAll(/'([^']+)'/g)].map((item) => item[1])));
  assert.ok(definitions.length > 0, "the migration defining the list is found");
  assert.deepEqual([...EMPLOYEE_NOS].sort(), [...definitions.at(-1)].sort());
});

test("an employee number is lab-only when it is in the list, ignoring case", () => {
  assert.equal(isLabOnlyEmployeeNo("MNPLAB001"), true);
  assert.equal(isLabOnlyEmployeeNo("mnplab002"), true);
  for (const value of ["MNPLAB003", "MNP001", "", null, undefined]) assert.equal(isLabOnlyEmployeeNo(value), false);
});
