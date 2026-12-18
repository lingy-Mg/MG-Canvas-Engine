import {test} from "node:test";
import assert from "node:assert/strict";
import {matchesSetting,settingsFor,type SettingsSurface} from "../app/settings-catalog.ts";

function results(surface:SettingsSurface,query=""){
  return settingsFor(surface).flatMap(page=>page.groups.flatMap(group=>group.items
    .filter(item=>matchesSetting(query,page.title,group.title,item)).map(item=>item.id)));
}

test("settings expose only the controls available on the current surface",()=>{
  for(const surface of ["windows","native","phone","web"] as const){
    const ids=results(surface);
    assert.equal(new Set(ids).size,ids.length);
    assert.equal(ids.includes("snap"),surface!=="web");
    assert.equal(ids.includes("navigation"),surface==="phone");
    for(const id of ["theme","wheel","placement","performance","pressure","shortcuts","latex","styles","doubleClick","keepEmpty"])
      assert.ok(ids.includes(id),surface+" "+id);
    for(const id of ["startup","openMode","icons","thumbnails","saveMode","drafts","name"])
      assert.equal(ids.includes(id),surface==="windows",surface+" "+id);
    if(surface!=="windows")assert.deepEqual(results(surface,"工程"),[]);
  }
});

test("search matches labels, aliases, option names and combined terms across categories",()=>{
  for(const [query,expected] of [
    ["默认",["styles","name"]],[" 共享  默认 ",["name"]],["触控板",["wheel"]],["笔压",["pressure"]],
    [" LaTeX  公式 ",["latex"]],["Ｆｐｓ",["performance"]],["跟随系统",["theme"]],["桌面 保存",["saveMode"]],
    ["橙色分支",["icons"]],["没有这个选项",[]],
  ] as const)assert.deepEqual(results("windows",query),expected,query);
  assert.deepEqual(results("phone","平移工具"),["navigation"]);
  assert.deepEqual(results("web","   "),results("web"));
});
