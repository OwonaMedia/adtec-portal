import test from "node:test";
import assert from "node:assert/strict";
import { parseCmd, isCustomerNo } from "../lib/assistant-core.ts";
import { acceptedCustomerPrefixes, customerNoFromSeq, isAcceptedCustomerNo } from "../lib/customer-no.ts";
import { loadTenant } from "../lib/tenant.ts";

test("neue Nummern nutzen das Mandantenpräfix, alte bleiben lesbar", () => {
  assert.equal(customerNoFromSeq("NHY", 1000), "NHY-001000");
  assert.equal(customerNoFromSeq("ADT", 42), "ADT-000042");
  const nhy = acceptedCustomerPrefixes("NHY", ["ADT"]);
  assert.equal(isAcceptedCustomerNo("NHY-001000", nhy), true);
  assert.equal(isAcceptedCustomerNo("ADT-000999", nhy), true);
  assert.equal(isAcceptedCustomerNo("XYZ-000001", nhy), false);
  const adtec = loadTenant("adtec");
  const nhyBrand = loadTenant("nhy");
  assert.equal(adtec.customerNoPrefix, "ADT");
  assert.deepEqual(adtec.legacyCustomerNoPrefixes, []);
  assert.equal(nhyBrand.customerNoPrefix, "NHY");
  assert.deepEqual(nhyBrand.legacyCustomerNoPrefixes, ["ADT"]);
  const current = loadTenant(process.env.TENANT_ID || "adtec");
  assert.equal(isCustomerNo(`${current.customerNoPrefix}-001234`), true);
  for (const old of current.legacyCustomerNoPrefixes) assert.equal(isCustomerNo(`${old}-001234`), true);
  const fresh = parseCmd(`LINK ${current.customerNoPrefix}-001234 12345678`);
  assert.equal(fresh.t, "link");
  assert.equal(fresh.customerNo, `${current.customerNoPrefix}-001234`);
  if (current.legacyCustomerNoPrefixes.includes("ADT")) {
    const old = parseCmd("LINK ADT-000321 12345678");
    assert.equal(old.t, "link");
    assert.equal(old.customerNo, "ADT-000321");
  }
});
