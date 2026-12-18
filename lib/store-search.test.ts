import assert from "node:assert/strict";
import test from "node:test";
import { foldSearch, termsFor, nearTerm } from "./store-search";
import { parseDraft, missingLines } from "./restore-shopping";

test("uses accents and locally meaningful names, without treating a typo as an exact model",()=>{
  assert.equal(foldSearch("Água Mícelar"),"agua micelar");
  assert.ok(termsFor("Rímel").includes("mascara de cilios"));
  assert.ok(termsFor("Beauty Blender").includes("esponja"));
  assert.deepEqual(termsFor("constructor"),["constructor"]);
  assert.ok(nearTerm("batmo","batom"));
  assert.ok(nearTerm("hbs30000","hbs3000"));
  assert.ok(!nearTerm("hbs3000","hbs3000"));
  assert.ok(!nearTerm("hbs30","hbs3000"));
});
test("restoration only reviews missing amounts, never duplicates or replaces a larger cart",()=>{
  const row={name:"Creme",slug:"creme",quantity:12,packagePieces:6,packagePriceCents:5000};
  assert.deepEqual(parseDraft(JSON.stringify([row,row])),[]);
  assert.deepEqual(parseDraft(JSON.stringify([{...row,quantity:7}])),[]);
  assert.deepEqual(parseDraft("null"),[]);
  assert.deepEqual(missingLines([row],[row]),[]);
  assert.deepEqual(missingLines([row],[{...row,quantity:18}]),[]);
  assert.deepEqual(missingLines([row],[{...row,quantity:6}]),[{...row,quantity:6}]);
});
