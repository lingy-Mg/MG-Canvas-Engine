import assert from "node:assert/strict";
import test from "node:test";
import {chromeText} from "../app/chrome-text.ts";
import {migrationNotice,unavailableCopy} from "../app/local-copy-status.ts";

test("offline storage messages respect the original lineage and do not conflate ink with legacy documents",()=>{
  assert.equal(unavailableCopy(1),undefined);
  assert.equal(unavailableCopy(1,2),undefined);
  assert.equal(unavailableCopy(2),chromeText.noInk);
  assert.equal(unavailableCopy(6,8),chromeText.noGroups);
  assert.equal(unavailableCopy(12,7),chromeText.noInteractions);
  assert.equal(unavailableCopy(15,16),unavailableCopy(16));
  assert.notEqual(unavailableCopy(15),unavailableCopy(16));
});

test("a migration checks only the destination, keeping the active copy intact",()=>{
  assert.equal(migrationNotice("timer","timer",()=>assert.fail()),undefined);
  assert.equal(migrationNotice(undefined,"ink",()=>assert.fail()),undefined);
  assert.equal(migrationNotice("indexed","ink",slot=>slot==="ink"),chromeText.inkNew);
  assert.equal(migrationNotice("indexed","protected",()=>false),chromeText.legacy);
  assert.equal(migrationNotice("calendar","holidays",slot=>slot==="holidays"),chromeText.calendarNew);
  assert.equal(migrationNotice("calendar","holidays",()=>false),chromeText.calendarExists);
});
