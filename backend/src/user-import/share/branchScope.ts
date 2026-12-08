import type { ShareIntent } from './contracts';

export type BranchScope = {products:boolean;places:boolean};
export type ImportInterest = {interestKind?:ShareIntent['kind'];hiddenAt?:string|null};

export function requestedBranches(imports: readonly ImportInterest[]): BranchScope {
  const visible=imports.filter(i=>!i.hiddenAt);
  return {products:visible.some(i=>i.interestKind!=='place'), places:visible.some(i=>i.interestKind!=='product')};
}

export function needsCoverage(scope:BranchScope,previous:BranchScope|null):boolean {
  return !!previous && ((scope.products&&!previous.products)||(scope.places&&!previous.places));
}
