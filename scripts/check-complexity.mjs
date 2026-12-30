import {readdirSync,readFileSync} from "node:fs";
import * as ts from "typescript/ast";
import {API} from "typescript/async";

// Match the production roots and scoring rules in docs/Code-Health.md.
const roots=["core","features","session","scene","renderers","platform","app","obsidian-plugin/src"];
const logical=new Set([ts.SyntaxKind.AmpersandAmpersandToken,ts.SyntaxKind.BarBarToken,ts.SyntaxKind.QuestionQuestionToken]);
const threshold=30;
const hotspots=[];
let files=0,functions=0,total=0,maximum=0;

function decision(node){
  return ts.isIfStatement(node)||ts.isIterationStatement(node,false)||ts.isConditionalExpression(node)||
    ts.isCaseClause(node)||ts.isCatchClause(node)||ts.isBinaryExpression(node)&&logical.has(node.operatorToken.kind);
}

function inspect(file,source){
  // Inner functions have their own score. Never count their branches in the outer function.
  function visit(node,owner){
    if(ts.isFunctionLike(node)&&node.body){
      const fn={score:1};
      node.forEachChild(child=>visit(child,fn));
      functions++;
      total+=fn.score;
      maximum=Math.max(maximum,fn.score);
      if(fn.score>=threshold){
        const {line,character}=source.getLineAndCharacterOfPosition(node.getStart(source));
        const name=node.name?.getText(source)??node.parent.name?.getText(source)??"(anonymous)";
        hotspots.push({file,line:line+1,column:character+1,name,score:fn.score});
      }
      return;
    }
    if(owner&&decision(node))owner.score++;
    node.forEachChild(child=>visit(child,owner));
  }
  visit(source);
  files++;
}

const api=new API();
try{
  for(const root of roots){
    for(const name of readdirSync(root,{recursive:true}).sort()){
      if(!/\.tsx?$/.test(name)||name.endsWith(".d.ts"))continue;
      const file=root+"/"+name.replaceAll("\\","/");
      const parsed=await api.createSourceFile(file,readFileSync(file,"utf8"));
      try{inspect(file,parsed.sourceFile);}
      finally{await parsed.dispose();}
    }
  }
}finally{await api.close();}
hotspots.sort((a,b)=>b.score-a.score);
for(const item of hotspots)console.log(`${item.file}:${item.line}:${item.column} ${item.name} ${item.score}`);
console.log({files,functions,total,maximum,threshold,hotspots:hotspots.length});
if(hotspots.length)process.exitCode=1;
