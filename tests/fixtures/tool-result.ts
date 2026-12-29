import assert from "node:assert/strict";
import {isRecord} from "../../core/document-fields.ts";

/** Tool results contain unknown JSON. Check each level before asserting field values. */
export function record(value:unknown,...keys:string[]){
  assert.ok(isRecord(value),"expected a result object");
  let current=value;
  for(const key of keys){
    const next=current[key];
    assert.ok(isRecord(next),"expected a result object at "+key);
    current=next;
  }
  return current;
}

export function rows(value:unknown){
  assert.ok(Array.isArray(value),"expected a list of result objects");
  return value.map(item=>record(item));
}
