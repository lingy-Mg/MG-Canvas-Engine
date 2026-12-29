import assert from "node:assert/strict";
import type {BoardObject} from "../../core/document.ts";

/** Assert the fixture has the expected object before reading kind-specific fields. */
export function expectObject<K extends BoardObject["kind"]>(object:BoardObject|undefined,kind:K):Extract<BoardObject,{kind:K}>;
export function expectObject(object:BoardObject|undefined,kind:BoardObject["kind"]){
  assert.equal(object?.kind,kind);
  return object;
}
