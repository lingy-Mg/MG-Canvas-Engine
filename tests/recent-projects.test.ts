import assert from "node:assert/strict";
import {test} from "node:test";
import {recentProjectRows} from "../app/recent-projects.ts";

test("recent namesakes show only as many parents as needed, preserving order and full paths",()=>{
  const paths=["C:/团队/甲组/交付/周报.mgcanvas","C:/Boards/预算.mgcanvas",
    "C:/团队/乙组/交付/周报.MGCANVAS","C:/团队/草稿/周报.mgcanvas"];
  const rows=recentProjectRows(paths);
  assert.deepEqual(rows.map(row=>row.path),paths);
  assert.deepEqual(rows.map(row=>row.distinct??row.folder),["甲组/交付","C:/Boards","乙组/交付","草稿"]);
  assert.deepEqual(rows[2],{path:paths[2],display:paths[2],name:"周报.MGCANVAS",title:"周报",folder:"C:/团队/乙组/交付",distinct:"乙组/交付"});
  assert.equal(recentProjectRows(paths.slice(0,1))[0].distinct,undefined);
  assert.deepEqual(recentProjectRows([]),[]);
});

test("drive and network labels drop Windows device prefixes without changing open targets",()=>{
  const paths=["\\\\?\\C:\\Docs\\plan.mgcanvas","D:\\Docs\\Plan.mgcanvas",
    "\\\\?\\UNC\\server-a\\Docs\\plan.mgcanvas","\\\\server-b\\Docs\\plan.mgcanvas"];
  const rows=recentProjectRows(paths);
  assert.deepEqual(rows.map(row=>row.path),paths);
  assert.deepEqual(rows.map(row=>row.distinct),["C:\\Docs","D:\\Docs","server-a\\Docs","server-b\\Docs"]);
  assert.equal(rows[0].display,"C:\\Docs\\plan.mgcanvas");
  assert.equal(rows[2].display,"\\\\server-a\\Docs\\plan.mgcanvas");
});

test("Mac directory suffixes retain the root and literal backslashes",()=>{
  const paths=["/交付/图.mgcanvas","/Users/甲/交付/图.mgcanvas","/Users/乙/交付/图.mgcanvas",
    "/图.mgcanvas","/Users/甲/图\\稿.mgcanvas"];
  const rows=recentProjectRows(paths);
  assert.deepEqual(rows.map(row=>row.distinct),["/交付","甲/交付","乙/交付","/",undefined]);
  assert.equal(rows[4].title,"图\\稿");
});
