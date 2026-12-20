import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { transpileModule, ModuleKind } from "typescript";
import { assertUnallocatedEdit, transferExpected } from "./transferMutation";
import type { Transaction } from "./financialProjectionTypes";
import { parseForecastAccountRef } from "./accountForecasts";
function extract(file:string,start:string,end:string,name:string,bindings:Record<string,unknown>){
 if(file==="components/AddTransactionModal.tsx") {
  const forecastAccounts=[{ref:parseForecastAccountRef("manual:a"),name:"A",active:true},{ref:parseForecastAccountRef("manual:b"),name:"B",active:true}];
  bindings={formScopeRef:{current:"fictional-household:fictional-budget"},formAccessRef:{current:{scopeKey:"fictional-household:fictional-budget",canEdit:true,visible:true}},accountRef:forecastAccounts[0].ref,transferToAccountRef:forecastAccounts[1].ref,accountForecastReady:true,sourceAccountLocked:false,creationContext:undefined,forecastAccounts,activeForecastAccounts:forecastAccounts,...bindings};
 }
 const s=readFileSync(file,"utf8"),a=s.indexOf(start),b=s.indexOf(end,a);assert.ok(a>=0&&b>a);const js=transpileModule(s.slice(a,b),{compilerOptions:{module:ModuleKind.CommonJS}}).outputText;return new Function(...Object.keys(bindings),js+`;return ${name}`)(...Object.values(bindings));}
function deferred(){let resolve!:(value:any)=>void;const promise=new Promise<any>(r=>resolve=r);return {promise,resolve};}
function refreshHarness(){
 const userScopeIdRef={current:"actor"},householdScopeRef={current:{householdId:"A",budgetId:"budgetA"}},financialScopeGenerationRef={current:1},debtRefreshRequestRef={current:0};
 const requests:Array<{bill:ReturnType<typeof deferred>;tx:ReturnType<typeof deferred>}>=[];let state:any={bills:["B"],transactions:["B"],deleted:["B"]};let index=0;
 const refresh=extract("context/BudgetContext.tsx","  const refreshDebtRows =","  const undoRecentChange =","refreshDebtRows",{useCallback:(f:any)=>f,user:{id:"actor"},userScopeIdRef,householdScopeRef,financialScopeGenerationRef,debtRefreshRequestRef,supabase:{from:()=>({select:()=>{const req={bill:deferred(),tx:deferred()};requests.push(req);return req.bill.promise;}})},applyHouseholdSelect:(q:any)=>q,loadAllTransactions:()=>requests[index++].tx.promise,normalizeBillRow:(v:any)=>v,reorderDebtPriorities:(v:any)=>v,accountAwareTransactionCollections:(rows:any)=>({active:rows,deleted:[]}),transactionAccountIdentitiesRef:{current:[]},setBills:(v:any)=>state.bills=v,setTransactions:(v:any)=>state.transactions=v,setDeletedTransactions:(v:any)=>state.deleted=v});
 return {refresh,requests,state,userScopeIdRef,householdScopeRef,financialScopeGenerationRef};
}
function finish(req:ReturnType<typeof refreshHarness>["requests"][number],id:string){req.bill.resolve({data:[id]});req.tx.resolve({data:[id]});}
test("debt refresh discards A to B and A to B to A before any setter",async()=>{for(const back of [false,true]){const h=refreshHarness(),work=h.refresh();h.financialScopeGenerationRef.current++;h.householdScopeRef.current={householdId:"B",budgetId:"budgetB"};if(back){h.financialScopeGenerationRef.current++;h.householdScopeRef.current={householdId:"A",budgetId:"budgetA"};}finish(h.requests[0],"privateA");await work;assert.deepEqual(h.state,{bills:["B"],transactions:["B"],deleted:["B"]});}});
test("latest debt request wins when first finishes last",async()=>{const h=refreshHarness(),first=h.refresh(),second=h.refresh();finish(h.requests[1],"new");await second;finish(h.requests[0],"old");await first;assert.deepEqual(h.state.bills,["new"]);assert.deepEqual(h.state.transactions,["new"]);});
test("prior actor and stale query failures cannot clear current data",async()=>{const h=refreshHarness(),work=h.refresh();h.userScopeIdRef.current="next";h.requests[0].bill.resolve({error:{message:"stale failure"}});h.requests[0].tx.resolve({data:[]});await work;assert.deepEqual(h.state.bills,["B"]);});
test("transfer editor uses one atomic intent and stable ids across failed retry",async()=>{
 const calls:any[]=[],errors:any[]=[],transferIntentRef={current:null},savingRef={current:false};let closed=0;
 const editTx:Transaction={id:"from",amount:-100,date:"2026-10-26",category:"Transfer",note:"Old",account_id:"a",transfer_group_id:"group"},mate={...editTx,id:"to",amount:100,account_id:"b"};
 const save=extract("components/AddTransactionModal.tsx","  const handleSave =","  const handleDelete =","handleSave",{savingRef,saving:false,amount:"150",parseMoneyInput:()=>150,bucketPurchase:false,isTransfer:true,isExpense:true,accountId:"a",transferToAccountId:"b",accounts:[{id:"a",name:"A"},{id:"b",name:"B"}],Haptics:{impactAsync(){},ImpactFeedbackStyle:{}},editTx,transferMate:mate,note:"New",date:"2026-10-26",setSaving(){},setSaveError:(v:any)=>errors.push(v),transferIntentRef,transferExpected,saveTransfer:async(v:any)=>{calls.push(v);if(calls.length===1)throw Error("Connection lost");},onSave(){throw Error("Separate leg save forbidden");},onClose(){closed++;},Alert:{alert(){}},showFormError(){}});
 await save();assert.equal(closed,0);assert.equal(errors.at(-1),"Connection lost");await save();assert.deepEqual(calls[0],calls[1]);assert.equal(calls[0].expected[0].amount,-100);assert.equal(closed,1);
});
test("new transfer uses stable proposed group and both leg ids across a lost response",async()=>{
 const calls:any[]=[],errors:any[]=[],transferIntentRef={current:null},savingRef={current:false};let closed=0;
 const save=extract("components/AddTransactionModal.tsx","  const handleSave =","  const handleDelete =","handleSave",{savingRef,saving:false,amount:"150",parseMoneyInput:()=>150,bucketPurchase:false,isTransfer:true,isExpense:true,accountId:"a",transferToAccountId:"b",accounts:[{id:"a",name:"A"},{id:"b",name:"B"}],Haptics:{impactAsync(){},ImpactFeedbackStyle:{}},editTx:null,transferMate:undefined,note:"New",date:"2026-10-26",setSaving(){},setSaveError:(v:any)=>errors.push(v),transferIntentRef,transferExpected,saveTransfer:async(v:any)=>{calls.push(v);if(calls.length===1)throw Error("Connection lost");},onSave(){throw Error("Separate leg save forbidden");},onClose(){closed++;},Alert:{alert(){}},showFormError(){}});
 await save();assert.equal(closed,0);assert.equal(errors.at(-1),"Connection lost");await save();assert.deepEqual(calls[0],calls[1]);assert.equal(calls[0].expected,null);assert.ok(calls[0].fromId);assert.ok(calls[0].toId);assert.notEqual(calls[0].fromId,calls[0].toId);assert.equal(closed,1);
});
test("allocated amount or date changes require undo; note-only and categorized edits work",()=>{const base:Transaction={id:"matched",amount:-100,date:"2026-10-26",category:"Food",note:"Bill",review_resolution:"bill",linked_bill_id:"bill",review_allocations:[{type:"bill",targetId:"bill",amount:100}]};assert.throws(()=>assertUnallocatedEdit(base,{...base,amount:-150}),/Undo/);assert.throws(()=>assertUnallocatedEdit(base,{...base,date:"2026-10-27"}),/Undo/);assert.doesNotThrow(()=>assertUnallocatedEdit(base,{...base,note:"Renamed"}));const category={...base,linked_bill_id:undefined,review_resolution:"category"as const,review_allocations:[{type:"category"as const,amount:100}]};assert.doesNotThrow(()=>assertUnallocatedEdit(category,{...category,amount:-150}));});
test("actual household switch advances generation across A to B to A",()=>{const financialScopeGenerationRef={current:1},householdScopeRef={current:{householdId:"A",budgetId:"a"}};const replace=extract("context/BudgetContext.tsx","  const replaceActiveHouseholdScope =","  const hydrateBudgetPlanCache =","replaceActiveHouseholdScope",{useCallback:(f:any)=>f,financialScopeGenerationRef,householdScopeRef,resetSaveLifecycle(){},setActiveHouseholdId(){}});replace({householdId:"B",budgetId:"b"});replace({householdId:"A",budgetId:"a"});assert.equal(financialScopeGenerationRef.current,3);});
test("in-flight scheduled debt sync cannot schedule another timer after cleanup",async()=>{
 const source=readFileSync("context/BudgetContext.tsx","utf8"),start=source.indexOf('  useEffect(() => {\n    if (!user || demoMode) return;\n    let timer:',source.indexOf("  const syncDebtTransactionsAndRefresh =")),end=source.indexOf("  const addTransaction =",start);assert.ok(start>=0&&end>start);
 const gate=deferred();let scheduled=0,tick!:()=>void,cleanup!:()=>void;
 new Function("useEffect","user","demoMode","setTimeout","clearTimeout","syncDebtTransactionsAndRefresh",transpileModule(source.slice(start,end),{compilerOptions:{module:ModuleKind.CommonJS}}).outputText)((f:any)=>cleanup=f(),{id:"actor"},false,(f:any)=>{scheduled++;tick=f;return 1;},()=>{},()=>gate.promise);
 tick();cleanup();gate.resolve(undefined);await new Promise(resolve=>setImmediate(resolve));assert.equal(scheduled,1);
});
test("ordinary manual pending and applied debt edits keep sync and serialize No debt as null",async()=>{
 for(const applied of [false,true])for(const unlink of [false,true]){
  const original:Transaction={id:"manual-debt",amount:-50,date:"2026-10-26",category:"Debt",note:"Payment",source:"manual",review_status:"legacy_reviewed",review_allocations:[],linked_bill_id:"debt",...(applied?{debt_applied_bill_id:"debt",debt_applied_amount:50}:{})};let rows=[original],submitted:any,syncs=0;
  const update=extract("context/BudgetContext.tsx","  const updateTransaction =","  const refreshBillMatchData =","updateTransaction",{heldByBucket:new Map(),useCallback:(f:any)=>f,user:{id:"actor"},assertCanEditHousehold(){},transactions:rows,goals:[],demoMode:false,assertUnallocatedEdit,setTransactions:(fn:any)=>rows=fn(rows),genId:()=>"token",transactionEditTokensRef:{current:new Map()},transactionWriteQueuesRef:{current:new Map()},enqueueMutationByKey:(_q:any,_id:any,fn:any)=>fn(),runTrackedFinancialMutation:(fn:any)=>fn(),supabase:{from:()=>({update:(payload:any)=>{submitted=JSON.parse(JSON.stringify(payload));return {eq:()=>({select:()=>({single:async()=>({data:payload,error:null})})})};}})},normalizeTransactionRow:(v:any)=>v,syncDebtTransactionsAndRefresh:async()=>{syncs++;rows=[{...rows[0],debt_applied_amount:unlink?0:60,debt_applied_bill_id:unlink?undefined:"debt"}];}});
  await update({...original,amount:-60,date:"2026-10-27",linked_bill_id:unlink?undefined:"debt"});
  assert.equal(submitted.amount,-60);assert.equal(submitted.linked_bill_id,unlink?null:"debt");assert.equal(syncs,1);assert.equal(rows[0].amount,-60);assert.equal(rows[0].debt_applied_amount,unlink?0:60);assert.equal(rows[0].debt_applied_bill_id,unlink?undefined:"debt");
 }
});
test("note-only bank match edit preserves its confirmed bill link when editor omits debt choice",async()=>{
 const original:Transaction={id:"bank",amount:-100,date:"2026-10-26",category:"Utilities",note:"Bill",source:"plaid",review_status:"matched",review_resolution:"bill",linked_bill_id:"bill",review_allocations:[{type:"bill",targetId:"bill",amount:100}]};let submitted:any;
 const update=extract("context/BudgetContext.tsx","  const updateTransaction =","  const refreshBillMatchData =","updateTransaction",{heldByBucket:new Map(),useCallback:(f:any)=>f,user:{id:"actor"},assertCanEditHousehold(){},transactions:[original],goals:[],demoMode:false,assertUnallocatedEdit,setTransactions(){},genId:()=>"token",transactionEditTokensRef:{current:new Map()},transactionWriteQueuesRef:{current:new Map()},enqueueMutationByKey:(_q:any,_id:any,fn:any)=>fn(),runTrackedFinancialMutation:(fn:any)=>fn(),supabase:{from:()=>({update:(payload:any)=>{submitted=payload;return {eq:()=>({select:()=>({single:async()=>({data:payload,error:null})})})};}})},normalizeTransactionRow:(v:any)=>v,syncDebtTransactionsAndRefresh:async()=>{}});
 await update({...original,note:"Renamed",linked_bill_id:undefined});assert.equal(submitted.linked_bill_id,"bill");assert.equal(submitted.review_allocations[0].amount,100);assert.equal(submitted.amount,-100);
});

import { bucketAvailability, bucketHolds, spendingBucketSummary } from "./spendingBuckets";
import { bucketPurchaseAllocation, bucketPurchaseTransaction, isBucketLinkedManualPurchase } from "./bucketPurchases";

// Exercise the actual context callbacks, including their state writes in demo mode.
function bucketMutationHarness(postedAmount = 50, activeAmount = 25) {
  const date = "2026-12-20";
  const bucket = { id: "trip", goal_type: "planned_expense", name: "Trip", target_amount: 100, current_amount: 20, target_date: date };
  const existing = bucketPurchaseTransaction({ id: "paid", category: "Trip", date, note: "", amount: -20, source: "manual" }, bucket);
  const bank = { id: "bank", category: "Meals", date, amount: -postedAmount, source: "plaid", plaid_transaction_id: "posted", review_status: "needs_review" };
  const pendingBankTransactions = [{ plaid_transaction_id: "hold", name: "Gas", amount: -activeAmount, transaction_date: date }];
  const pendingPlanMatches = [
    { target_type: "bucket", target_id: "trip", pending_plaid_transaction_id: "original", status: "ready_review", posted_transaction_id: bank.id, posted_plaid_transaction_id: bank.plaid_transaction_id },
    { target_type: "bucket", target_id: "trip", pending_plaid_transaction_id: "hold", status: "active" },
  ];
  let goals = [bucket];
  let transactions: any[] = [bank, existing];
  const bindings: Record<string, any> = {
    useCallback: (fn: unknown) => fn, user: { id: "actor" }, goals, transactions, pendingBankTransactions, pendingPlanMatches,
    settings: { debtPayoffEnabled: true }, incomes: [], bills: [], extraPayments: [], demoMode: true,
    heldByBucket: bucketHolds(pendingPlanMatches as any, pendingBankTransactions as any, transactions),
    bucketHolds, bucketAvailability, spendingBucketSummary, bucketPurchaseAllocation, bucketPurchaseTransaction,
    isBucketLinkedManualPurchase, roundMoney: (v: number) => Math.round(v * 100) / 100,
    demoBucketPurchaseRestores: { current: new Map() }, demoBucketReplacements: { current: new Map() },
    assertCanEditHousehold() {}, refreshBucketRoutingData() {}, deleteRowIdempotently() {}, markSaveStarted() {},
    markSaveFailed() {}, markSaveCompleted() {}, applyHouseholdSelect() {}, refreshBillMatchData() {}, refreshDebtRows() {},
    syncDebtTransactionsAndRefresh() {}, runTrackedFinancialMutation() { throw Error("Unexpected remote write"); },
    setGoals(fn: any) { goals = fn(goals); }, setTransactions(fn: any) { transactions = fn(transactions); },
  };
  const file = "context/BudgetContext.tsx";
  const src = readFileSync(file, "utf8");
  function callback(name: string) {
    const start = "  const " + name + " = useCallback";
    const end = src.indexOf("\n  }, [", src.indexOf(start));
    const body = src.slice(src.indexOf(start), src.indexOf("\n", end + 1));
    const js = transpileModule(body, {compilerOptions: {module: ModuleKind.CommonJS}}).outputText;
    return new Function(...Object.keys(bindings), js + ";return " + name)(...Object.values(bindings));
  }
  bindings.availableForBucketPurchase = callback("availableForBucketPurchase");
  return { callback, bucket, bank, existing, goals: () => goals, transactions: () => transactions };
}

test("existing pending assignments guard spending, budget cuts and bucket lifecycle without blocking a decrease", async () => {
  const h = bucketMutationHarness();
  const purchase = (amount: number) => ({ bucketId: "trip", transactionId: "new", transaction: { ...h.bank, id: "new", amount } });
  await assert.rejects(h.callback("addBucketPurchase")(purchase(-5.01)), /exceeds/);
  await assert.rejects(h.callback("updateTransaction")({ ...h.existing, amount: -25.01 }), /increasing/);
  await assert.rejects(h.callback("updateGoal")({ ...h.bucket, target_amount: 94.99 }), /pending/);
  await assert.rejects(h.callback("closeSpendingBucket")("trip"), /pending/);
  await assert.rejects(h.callback("closeSpendingBucketAndRouteRemainder")({ bucketId: "trip" }), /pending/);
  await assert.rejects(h.callback("deleteGoal")("trip"), /pending/);
  assert.equal(h.goals()[0].current_amount, 20);
  assert.equal(h.transactions().length, 2);
  await h.callback("updateTransaction")({ ...h.existing, amount: -15 });
  assert.equal(h.goals()[0].current_amount, 15);
  const exact = bucketMutationHarness();
  await exact.callback("addBucketPurchase")(purchase(-5));
  assert.equal(exact.goals()[0].current_amount, 25);
});

test("a linked posted purchase may consume its own hold exactly once while keeping other reserves intact", async () => {
  const input = {transactionId: "bank", resolution: "goal", targetId: "trip", settlement: "partial", plannedAmount: 80};
  const h = bucketMutationHarness();
  await h.callback("reconcileTransaction")(input);
  assert.equal(h.goals()[0].current_amount, 70);
  assert.equal(bucketPurchaseAllocation(h.transactions()[0], "trip"), 50);
  const over = bucketMutationHarness(55.01);
  await assert.rejects(over.callback("reconcileTransaction")(input), /pending/);
  assert.equal(over.goals()[0].current_amount, 20);
  const split = bucketMutationHarness(90, 0);
  await split.callback("reconcileTransaction")({ ...input, settlement: "split", extraCategory: "Meals" });
  assert.equal(split.goals()[0].current_amount, 100);
  assert.deepEqual(split.transactions()[0].review_allocations.map((a: any) => a.amount), [80, 10]);
});
